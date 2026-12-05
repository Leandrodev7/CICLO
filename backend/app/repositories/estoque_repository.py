from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Optional, Protocol

from app.repositories.memoria import LOCK_MEMORIA
from app.services.estoque_service import (
    SALDO_MAXIMO,
    calcular_dados_hash,
    calcular_saldo_posterior,
    normalizar_motivo,
)


class ProdutoNaoEncontradoError(Exception):
    pass


class ProdutoInativoError(Exception):
    pass


class ChaveOperacaoReutilizadaError(Exception):
    pass


class SaldoInsuficienteError(Exception):
    pass


class SaldoExcedidoError(Exception):
    pass


class InventarioNaoInicialError(Exception):
    pass


class MovimentacaoOrigemInvalidaError(Exception):
    pass


@dataclass(frozen=True)
class FiltrosMovimentacao:
    produto_id: Optional[int] = None
    tipo: Optional[str] = None
    usuario_id: Optional[int] = None
    criado_de: Optional[datetime] = None
    criado_ate: Optional[datetime] = None
    limit: int = 20
    offset: int = 0


class RepositorioEstoque(Protocol):
    def obter_saldo(self, produto_id: int) -> Optional[dict]:
        ...

    def registrar_movimentacao(self, dados: dict) -> tuple[dict, bool]:
        ...

    def listar_movimentacoes(
        self, filtros: FiltrosMovimentacao
    ) -> list[dict]:
        ...

    def contar_movimentacoes(self, filtros: FiltrosMovimentacao) -> int:
        ...

    def resumo(self) -> dict:
        ...

    def conferencia(self, produto_id: int) -> Optional[dict]:
        ...


CAMPOS_MOVIMENTACAO = (
    "id",
    "produto_id",
    "tipo",
    "quantidade",
    "saldo_anterior",
    "saldo_posterior",
    "motivo",
    "usuario_id",
    "criado_em",
    "chave_operacao",
    "movimentacao_origem_id",
)


def _sob_lock(metodo):
    @wraps(metodo)
    def envolvido(self, *args, **kwargs):
        with self._lock:
            return metodo(self, *args, **kwargs)

    return envolvido


class RepositorioEstoqueEmMemoria:
    def __init__(self, produtos=None, lock=None):
        self._lock = lock or LOCK_MEMORIA
        self._produtos = produtos
        if produtos is not None and hasattr(produtos, "vincular_estoque"):
            produtos.vincular_estoque(self)
        self._movimentacoes: list[dict] = []
        self._saldos: dict[int, dict] = {}
        self._por_chave: dict[str, dict] = {}
        self._proximo_id = 1
        self._instante_base = datetime(2026, 1, 1, tzinfo=timezone.utc)

    def _agora(self) -> datetime:
        return self._instante_base + timedelta(minutes=self._proximo_id)

    def _produto(self, produto_id: int) -> dict:
        if self._produtos is None:
            raise ProdutoNaoEncontradoError()
        produto = self._produtos.buscar_por_id(produto_id)
        if produto is None:
            raise ProdutoNaoEncontradoError()
        return produto

    @_sob_lock
    def obter_saldo(self, produto_id: int) -> Optional[dict]:
        try:
            self._produto(produto_id)
        except ProdutoNaoEncontradoError:
            return None

        registro = self._saldos.get(produto_id)
        if registro is None:
            return {
                "produto_id": produto_id,
                "saldo": 0,
                "atualizado_em": None,
            }
        return deepcopy(registro)

    @_sob_lock
    def registrar_movimentacao(self, dados: dict) -> tuple[dict, bool]:
        chave = dados["chave_operacao"]
        motivo = normalizar_motivo(dados["motivo"])
        dados_hash = calcular_dados_hash(
            dados["produto_id"],
            dados["tipo"],
            dados["quantidade"],
            motivo,
            dados.get("movimentacao_origem_id"),
            dados["usuario_id"],
        )

        existente = self._por_chave.get(chave)
        if existente is not None:
            if (
                existente["produto_id"] == dados["produto_id"]
                and existente["dados_hash"] == dados_hash
            ):
                resposta = {
                    campo: existente[campo] for campo in CAMPOS_MOVIMENTACAO
                }
                return resposta, True
            raise ChaveOperacaoReutilizadaError()

        produto = self._produto(dados["produto_id"])
        if not produto["ativo"]:
            raise ProdutoInativoError()

        if dados["tipo"] == "inventario" and self.contar_movimentacoes(
            FiltrosMovimentacao(produto_id=dados["produto_id"])
        ):
            raise InventarioNaoInicialError()

        origem_id = dados.get("movimentacao_origem_id")
        if origem_id is not None:
            origem = next(
                (
                    item for item in self._movimentacoes
                    if item["id"] == origem_id
                ),
                None,
            )
            if origem is None or origem["produto_id"] != dados["produto_id"]:
                raise MovimentacaoOrigemInvalidaError()

        saldo_anterior = self._saldos.get(
            dados["produto_id"], {"saldo": 0}
        )["saldo"]
        saldo_posterior = calcular_saldo_posterior(
            dados["tipo"], dados["quantidade"], saldo_anterior
        )
        if saldo_posterior < 0:
            raise SaldoInsuficienteError()
        if saldo_posterior > SALDO_MAXIMO:
            raise SaldoExcedidoError()

        movimentacao = {
            "id": self._proximo_id,
            "produto_id": dados["produto_id"],
            "tipo": dados["tipo"],
            "quantidade": dados["quantidade"],
            "saldo_anterior": saldo_anterior,
            "saldo_posterior": saldo_posterior,
            "motivo": motivo,
            "usuario_id": dados["usuario_id"],
            "criado_em": self._agora(),
            "chave_operacao": chave,
            "dados_hash": dados_hash,
            "movimentacao_origem_id": origem_id,
        }
        self._proximo_id += 1
        self._movimentacoes.append(movimentacao)
        self._por_chave[chave] = movimentacao
        self._saldos[dados["produto_id"]] = {
            "produto_id": dados["produto_id"],
            "saldo": saldo_posterior,
            "atualizado_em": movimentacao["criado_em"],
        }

        resposta = {
            campo: movimentacao[campo] for campo in CAMPOS_MOVIMENTACAO
        }
        return resposta, False

    @_sob_lock
    def listar_movimentacoes(
        self, filtros: FiltrosMovimentacao
    ) -> list[dict]:
        registros = self._filtrar(filtros)
        registros.sort(key=lambda item: item["id"])
        return [
            {campo: deepcopy(item[campo]) for campo in CAMPOS_MOVIMENTACAO}
            for item in registros[filtros.offset : filtros.offset + filtros.limit]
        ]

    @_sob_lock
    def contar_movimentacoes(self, filtros: FiltrosMovimentacao) -> int:
        return len(self._filtrar(filtros))

    def _filtrar(self, filtros: FiltrosMovimentacao) -> list[dict]:
        resultados = []
        for item in self._movimentacoes:
            if (
                filtros.produto_id is not None
                and item["produto_id"] != filtros.produto_id
            ):
                continue
            if filtros.tipo is not None and item["tipo"] != filtros.tipo:
                continue
            if (
                filtros.usuario_id is not None
                and item["usuario_id"] != filtros.usuario_id
            ):
                continue
            if (
                filtros.criado_de is not None
                and item["criado_em"] < filtros.criado_de
            ):
                continue
            if (
                filtros.criado_ate is not None
                and item["criado_em"] > filtros.criado_ate
            ):
                continue
            resultados.append(item)
        return resultados

    @_sob_lock
    def resumo(self) -> dict:
        produtos_ativos = 0
        if self._produtos is not None:
            from app.repositories.produto_repository import FiltrosProduto

            produtos_ativos = self._produtos.contar(
                FiltrosProduto(limit=1, offset=0)
            )

        recentes = sorted(
            self._movimentacoes, key=lambda item: item["id"], reverse=True
        )[:5]
        return {
            "produtos_ativos": produtos_ativos,
            "produtos_com_saldo": sum(
                1 for item in self._saldos.values() if item["saldo"] > 0
            ),
            "saldo_total": sum(item["saldo"] for item in self._saldos.values()),
            "movimentacoes_recentes": [
                {
                    campo: deepcopy(item[campo])
                    for campo in CAMPOS_MOVIMENTACAO
                }
                for item in recentes
            ],
        }

    @_sob_lock
    def conferencia(self, produto_id: int) -> Optional[dict]:
        try:
            self._produto(produto_id)
        except ProdutoNaoEncontradoError:
            return None

        movimentacoes = sorted(
            (
                item
                for item in self._movimentacoes
                if item["produto_id"] == produto_id
            ),
            key=lambda item: item["id"],
        )
        reconstruido = 0
        for item in movimentacoes:
            if item["tipo"] == "entrada":
                reconstruido += item["quantidade"]
            elif item["tipo"] == "saida":
                reconstruido -= item["quantidade"]
            else:
                reconstruido += item["saldo_posterior"] - item["saldo_anterior"]

        divergencias = []
        anterior = 0
        for item in movimentacoes:
            if item["saldo_anterior"] != anterior:
                divergencias.append(
                    f"Movimentação {item['id']} inicia com saldo "
                    f"{item['saldo_anterior']}, esperado {anterior}."
                )
            anterior = item["saldo_posterior"]

        saldo_atual = self._saldos.get(produto_id, {"saldo": 0})["saldo"]
        if saldo_atual != reconstruido:
            divergencias.append(
                f"Saldo atual {saldo_atual} difere do reconstruído "
                f"{reconstruido}."
            )

        return {
            "produto_id": produto_id,
            "saldo_atual": saldo_atual,
            "saldo_reconstruido": reconstruido,
            "cadeia_consistente": not any(
                item.startswith("Movimentação") for item in divergencias
            ),
            "consistente": not divergencias,
            "total_movimentacoes": len(movimentacoes),
            "divergencias": divergencias,
        }
