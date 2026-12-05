from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional, Protocol

STATUS_EDITAVEIS = frozenset({"rascunho", "enviado"})
STATUS_FINAIS = frozenset({"aprovado", "cancelado"})

TRANSICOES_STATUS = {
    "rascunho": frozenset({"enviado", "cancelado"}),
    "enviado": frozenset({"aprovado", "rascunho", "cancelado"}),
    "aprovado": frozenset(),
    "cancelado": frozenset(),
}

CAMPOS_ITEM = (
    "id",
    "produto_id",
    "produto_nome",
    "produto_sku",
    "descricao",
    "quantidade",
    "preco_unitario",
    "subtotal",
)


class OrcamentoNaoEncontradoError(Exception):
    pass


class ProdutoInvalidoError(Exception):
    def __init__(self, indice: int = 0):
        self.indice = indice
        super().__init__("Produto inexistente ou inativo.")


class StatusInvalidoError(Exception):
    pass


class TransicaoStatusInvalidaError(Exception):
    pass


class MotivoRevisaoObrigatorioError(Exception):
    pass


class OrcamentoImutavelError(Exception):
    pass


class OrcamentoJaCanceladoError(Exception):
    pass


def garantir_transicao_permitida(
    atual: str, novo: str, motivo: Optional[str]
) -> None:
    if atual in STATUS_FINAIS:
        raise OrcamentoImutavelError()
    if novo not in TRANSICOES_STATUS.get(atual, frozenset()):
        raise TransicaoStatusInvalidaError()
    if novo in {"rascunho", "cancelado"} and not motivo:
        raise MotivoRevisaoObrigatorioError()


def selecionar_item_historico(
    historicos: list[dict],
    usados: set[int],
    indice: int,
    produto_id: int,
) -> Optional[dict]:
    candidato = None
    if 0 <= indice < len(historicos) and indice not in usados:
        item = historicos[indice]
        if item["produto_id"] == produto_id:
            candidato = indice

    if candidato is None:
        for posicao, item in enumerate(historicos):
            if posicao not in usados and item["produto_id"] == produto_id:
                candidato = posicao
                break

    if candidato is None:
        return None

    usados.add(candidato)
    return historicos[candidato]


@dataclass(frozen=True)
class FiltrosOrcamento:
    status: Optional[str] = None
    cliente_nome: Optional[str] = None
    limit: int = 20
    offset: int = 0


def texto_decimal(valor) -> str:
    return format(Decimal(valor).quantize(Decimal("0.01")), "f")


def calcular_subtotal(quantidade: int, preco_unitario) -> Decimal:
    return Decimal(quantidade) * Decimal(preco_unitario)


def calcular_total(itens: list[dict]) -> Decimal:
    return sum(
        (Decimal(item["subtotal"]) for item in itens), Decimal("0")
    )


def montar_conteudo_versao(orcamento: dict, itens: list[dict]) -> dict:
    return {
        "cliente_nome": orcamento["cliente_nome"],
        "observacoes": orcamento["observacoes"],
        "status": orcamento["status"],
        "versao": orcamento["versao"],
        "itens": [
            {
                "produto_id": item["produto_id"],
                "produto_nome": item["produto_nome"],
                "produto_sku": item["produto_sku"],
                "descricao": item["descricao"],
                "quantidade": item["quantidade"],
                "preco_unitario": texto_decimal(item["preco_unitario"]),
                "subtotal": texto_decimal(item["subtotal"]),
            }
            for item in itens
        ],
        "total": texto_decimal(calcular_total(itens)),
    }


class RepositorioOrcamento(Protocol):
    def criar(self, dados: dict, usuario_id: int) -> dict:
        ...

    def buscar(self, orcamento_id: int) -> Optional[dict]:
        ...

    def listar(self, filtros: FiltrosOrcamento) -> list[dict]:
        ...

    def contar(self, filtros: FiltrosOrcamento) -> int:
        ...

    def atualizar(
        self,
        orcamento_id: int,
        dados: dict,
        motivo_revisao: Optional[str],
        usuario_id: int,
    ) -> Optional[dict]:
        ...

    def alterar_status(
        self,
        orcamento_id: int,
        novo_status: str,
        motivo: Optional[str],
        usuario_id: int,
    ) -> Optional[dict]:
        ...

    def cancelar(
        self, orcamento_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        ...

    def historico(self, orcamento_id: int) -> list[dict]:
        ...

    def versoes(self, orcamento_id: int) -> list[dict]:
        ...

    def buscar_versao(
        self, orcamento_id: int, versao: int
    ) -> Optional[dict]:
        ...


class RepositorioOrcamentoEmMemoria:
    def __init__(self, produtos=None):
        self._produtos = produtos
        self._orcamentos: dict[int, dict] = {}
        self._itens: dict[int, list[dict]] = {}
        self._historico: list[dict] = []
        self._versoes: dict[tuple[int, int], dict] = {}
        self._proximo_orcamento_id = 1
        self._proximo_item_id = 1
        self._proximo_historico_id = 1
        self._proximo_versao_id = 1
        self._instante_base = datetime(2026, 1, 1, tzinfo=timezone.utc)

    def _agora(self) -> datetime:
        return self._instante_base + timedelta(
            minutes=self._proximo_historico_id + self._proximo_versao_id
        )

    def _registrar_historico(
        self,
        orcamento_id: int,
        acao: str,
        versao: int,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._historico.append({
            "id": self._proximo_historico_id,
            "orcamento_id": orcamento_id,
            "acao": acao,
            "versao": versao,
            "usuario_id": usuario_id,
            "criado_em": self._agora(),
            "observacao": observacao,
        })
        self._proximo_historico_id += 1

    def _resolver_item(
        self,
        dados: dict,
        indice: int,
        historico: Optional[dict] = None,
    ) -> dict:
        if self._produtos is None and historico is None:
            raise ProdutoInvalidoError(indice)

        produto = None
        if self._produtos is not None:
            produto = self._produtos.buscar_por_id(
                dados["produto_id"], incluir_inativos=False
            )
        if produto is None and historico is None:
            raise ProdutoInvalidoError(indice)

        if produto is not None:
            produto_id = produto["id"]
            produto_nome = produto["nome"]
            produto_sku = produto["sku"]
            descricao_base = produto.get("descricao")
        else:
            produto_id = historico["produto_id"]
            produto_nome = historico["produto_nome"]
            produto_sku = historico["produto_sku"]
            descricao_base = historico["descricao"]

        descricao = dados.get("descricao")
        if descricao is None:
            descricao = descricao_base

        preco_unitario = Decimal(dados["preco_unitario"])
        return {
            "id": self._proximo_item_id,
            "produto_id": produto_id,
            "produto_nome": produto_nome,
            "produto_sku": produto_sku,
            "descricao": descricao,
            "quantidade": dados["quantidade"],
            "preco_unitario": preco_unitario,
            "subtotal": calcular_subtotal(
                dados["quantidade"], preco_unitario
            ),
        }

    def _montar_itens(
        self, dados: list[dict], historicos: Optional[list[dict]] = None
    ) -> list[dict]:
        historicos = historicos or []
        usados: set[int] = set()
        itens = []
        for indice, item in enumerate(dados):
            historico = selecionar_item_historico(
                historicos, usados, indice, item["produto_id"]
            )
            itens.append(self._resolver_item(item, indice, historico))
            self._proximo_item_id += 1
        return itens

    def _para_resposta(self, orcamento: dict, itens: list[dict]) -> dict:
        resposta = deepcopy(orcamento)
        resposta["itens"] = deepcopy(itens)
        resposta["total"] = calcular_total(itens)
        return resposta

    def criar(self, dados: dict, usuario_id: int) -> dict:
        status = dados.get("status", "rascunho")
        if status != "rascunho":
            raise StatusInvalidoError()

        itens = self._montar_itens(dados["itens"])
        instante = self._agora()
        orcamento = {
            "id": self._proximo_orcamento_id,
            "cliente_nome": dados["cliente_nome"],
            "observacoes": dados.get("observacoes"),
            "status": "rascunho",
            "versao": 1,
            "usuario_id": usuario_id,
            "criado_em": instante,
            "atualizado_em": instante,
        }
        self._proximo_orcamento_id += 1
        self._orcamentos[orcamento["id"]] = orcamento
        self._itens[orcamento["id"]] = itens
        self._registrar_historico(orcamento["id"], "criado", 1, usuario_id)
        return self._para_resposta(orcamento, itens)

    def buscar(self, orcamento_id: int) -> Optional[dict]:
        orcamento = self._orcamentos.get(orcamento_id)
        if orcamento is None:
            return None
        return self._para_resposta(orcamento, self._itens[orcamento_id])

    def _filtrar(self, filtros: FiltrosOrcamento) -> list[dict]:
        cliente = (filtros.cliente_nome or "").strip().casefold()
        resultados = []
        for orcamento in self._orcamentos.values():
            if filtros.status is not None and orcamento["status"] != filtros.status:
                continue
            if cliente and cliente not in orcamento["cliente_nome"].casefold():
                continue
            resultados.append(orcamento)
        return resultados

    def listar(self, filtros: FiltrosOrcamento) -> list[dict]:
        registros = sorted(
            self._filtrar(filtros),
            key=lambda item: item["id"],
            reverse=True,
        )
        return [
            self.buscar(item["id"])
            for item in registros[filtros.offset : filtros.offset + filtros.limit]
        ]

    def contar(self, filtros: FiltrosOrcamento) -> int:
        return len(self._filtrar(filtros))

    def _salvar_versao(
        self,
        orcamento: dict,
        itens: list[dict],
        motivo: str,
        usuario_id: int,
    ) -> None:
        chave = (orcamento["id"], orcamento["versao"])
        self._versoes[chave] = {
            "id": self._proximo_versao_id,
            "orcamento_id": orcamento["id"],
            "versao": orcamento["versao"],
            "status": orcamento["status"],
            "usuario_id": usuario_id,
            "criado_em": self._agora(),
            "motivo": motivo,
            "conteudo": montar_conteudo_versao(orcamento, itens),
        }
        self._proximo_versao_id += 1

    def atualizar(
        self,
        orcamento_id: int,
        dados: dict,
        motivo_revisao: Optional[str],
        usuario_id: int,
    ) -> Optional[dict]:
        orcamento = self._orcamentos.get(orcamento_id)
        if orcamento is None:
            return None

        if orcamento["status"] in STATUS_FINAIS:
            raise OrcamentoImutavelError()

        novo_status = dados.get("status")
        if novo_status is not None and novo_status != orcamento["status"]:
            raise TransicaoStatusInvalidaError()

        if orcamento["status"] == "enviado" and not motivo_revisao:
            raise MotivoRevisaoObrigatorioError()

        itens = self._montar_itens(
            dados["itens"], self._itens[orcamento_id]
        )

        if orcamento["status"] == "enviado":
            versao_anterior = orcamento["versao"]
            self._salvar_versao(
                orcamento,
                self._itens[orcamento_id],
                motivo_revisao,
                usuario_id,
            )
            orcamento["versao"] = versao_anterior + 1
            self._registrar_historico(
                orcamento_id,
                "versao_gerada",
                versao_anterior,
                usuario_id,
                motivo_revisao,
            )
            self._registrar_historico(
                orcamento_id,
                "atualizado",
                orcamento["versao"],
                usuario_id,
            )
        else:
            self._registrar_historico(
                orcamento_id,
                "atualizado",
                orcamento["versao"],
                usuario_id,
            )

        orcamento["cliente_nome"] = dados["cliente_nome"]
        orcamento["observacoes"] = dados.get("observacoes")
        orcamento["atualizado_em"] = self._agora()
        self._itens[orcamento_id] = itens
        return self._para_resposta(orcamento, itens)

    def alterar_status(
        self,
        orcamento_id: int,
        novo_status: str,
        motivo: Optional[str],
        usuario_id: int,
    ) -> Optional[dict]:
        orcamento = self._orcamentos.get(orcamento_id)
        if orcamento is None:
            return None

        garantir_transicao_permitida(
            orcamento["status"], novo_status, motivo
        )

        if novo_status == "rascunho":
            versao_anterior = orcamento["versao"]
            self._salvar_versao(
                orcamento,
                self._itens[orcamento_id],
                motivo,
                usuario_id,
            )
            orcamento["versao"] = versao_anterior + 1
            self._registrar_historico(
                orcamento_id,
                "versao_gerada",
                versao_anterior,
                usuario_id,
                motivo,
            )

        orcamento["status"] = novo_status
        orcamento["atualizado_em"] = self._agora()
        self._registrar_historico(
            orcamento_id,
            "status_alterado",
            orcamento["versao"],
            usuario_id,
            motivo,
        )
        return self._para_resposta(
            orcamento, self._itens[orcamento_id]
        )

    def cancelar(
        self, orcamento_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        orcamento = self._orcamentos.get(orcamento_id)
        if orcamento is None:
            return None
        if orcamento["status"] == "cancelado":
            raise OrcamentoJaCanceladoError()
        garantir_transicao_permitida(
            orcamento["status"], "cancelado", motivo
        )

        orcamento["status"] = "cancelado"
        orcamento["atualizado_em"] = self._agora()
        self._registrar_historico(
            orcamento_id,
            "cancelado",
            orcamento["versao"],
            usuario_id,
            motivo,
        )
        return self._para_resposta(orcamento, self._itens[orcamento_id])

    def historico(self, orcamento_id: int) -> list[dict]:
        return [
            deepcopy(evento)
            for evento in sorted(
                self._historico, key=lambda item: item["id"]
            )
            if evento["orcamento_id"] == orcamento_id
        ]

    def versoes(self, orcamento_id: int) -> list[dict]:
        registros = sorted(
            (
                versao
                for chave, versao in self._versoes.items()
                if chave[0] == orcamento_id
            ),
            key=lambda item: item["versao"],
        )
        return [
            {
                campo: deepcopy(versao[campo])
                for campo in (
                    "id",
                    "orcamento_id",
                    "versao",
                    "status",
                    "usuario_id",
                    "criado_em",
                    "motivo",
                )
            }
            for versao in registros
        ]

    def buscar_versao(
        self, orcamento_id: int, versao: int
    ) -> Optional[dict]:
        registro = self._versoes.get((orcamento_id, versao))
        return deepcopy(registro) if registro is not None else None
