from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import delete, func, select

from app.db.session import criar_sessao
from app.models.operacoes import (
    Orcamento,
    OrcamentoHistorico,
    OrcamentoItem,
    OrcamentoVersao,
)
from app.models.produto import Produto
from app.repositories.orcamento_repository import (
    CAMPOS_ITEM,
    TRANSICOES_STATUS,
    FiltrosOrcamento,
    MotivoRevisaoObrigatorioError,
    OrcamentoImutavelError,
    OrcamentoJaCanceladoError,
    ProdutoInvalidoError,
    STATUS_FINAIS,
    StatusInvalidoError,
    TransicaoStatusInvalidaError,
    calcular_subtotal,
    calcular_total,
    garantir_transicao_permitida,
    montar_conteudo_versao,
    selecionar_item_historico,
)

CAMPOS_ORCAMENTO = (
    "id",
    "cliente_nome",
    "observacoes",
    "status",
    "versao",
    "usuario_id",
    "criado_em",
    "atualizado_em",
)

CAMPOS_HISTORICO = (
    "id",
    "orcamento_id",
    "acao",
    "versao",
    "usuario_id",
    "criado_em",
    "observacao",
)

CAMPOS_VERSAO = (
    "id",
    "orcamento_id",
    "versao",
    "status",
    "usuario_id",
    "criado_em",
    "motivo",
)


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _escapar_like(termo: str) -> str:
    return (
        termo.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )


class RepositorioOrcamentoSQL:
    def __init__(self, sessao=None):
        self._sessao = sessao if sessao is not None else criar_sessao()
        self._gerencia_sessao = sessao is None

    @staticmethod
    def _para_dicionario(orcamento: Orcamento) -> dict:
        return {
            campo: getattr(orcamento, campo) for campo in CAMPOS_ORCAMENTO
        }

    @staticmethod
    def _item_para_dicionario(item: OrcamentoItem) -> dict:
        return {campo: getattr(item, campo) for campo in CAMPOS_ITEM}

    def _itens_do_orcamento(self, orcamento_id: int) -> list[OrcamentoItem]:
        return list(
            self._sessao.scalars(
                select(OrcamentoItem)
                .where(OrcamentoItem.orcamento_id == orcamento_id)
                .order_by(OrcamentoItem.id.asc())
            ).all()
        )

    def _resposta(self, orcamento: Orcamento) -> dict:
        itens = [
            self._item_para_dicionario(item)
            for item in self._itens_do_orcamento(orcamento.id)
        ]
        resposta = self._para_dicionario(orcamento)
        resposta["itens"] = itens
        resposta["total"] = calcular_total(itens)
        return resposta

    def _resolver_item(
        self,
        dados: dict,
        indice: int,
        historico: Optional[dict] = None,
    ) -> dict:
        produto = self._sessao.get(Produto, dados["produto_id"])

        if produto is None or not produto.ativo:
            if historico is None:
                raise ProdutoInvalidoError(indice)
            produto_id = historico["produto_id"]
            produto_nome = historico["produto_nome"]
            produto_sku = historico["produto_sku"]
            descricao_base = historico["descricao"]
        else:
            produto_id = produto.id
            produto_nome = produto.nome
            produto_sku = produto.sku
            descricao_base = produto.descricao

        descricao = dados.get("descricao")
        if descricao is None:
            descricao = descricao_base

        preco_unitario = Decimal(dados["preco_unitario"])
        return {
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
        return [
            self._resolver_item(
                item,
                indice,
                selecionar_item_historico(
                    historicos, usados, indice, item["produto_id"]
                ),
            )
            for indice, item in enumerate(dados)
        ]

    def _registrar_historico(
        self,
        orcamento_id: int,
        acao: str,
        versao: int,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._sessao.add(OrcamentoHistorico(
            orcamento_id=orcamento_id,
            acao=acao,
            versao=versao,
            usuario_id=usuario_id,
            criado_em=_agora(),
            observacao=observacao,
        ))

    def criar(self, dados: dict, usuario_id: int) -> dict:
        status = dados.get("status", "rascunho")
        if status != "rascunho":
            raise StatusInvalidoError()

        itens = self._montar_itens(dados["itens"])
        instante = _agora()
        orcamento = Orcamento(
            cliente_nome=dados["cliente_nome"],
            observacoes=dados.get("observacoes"),
            status="rascunho",
            versao=1,
            usuario_id=usuario_id,
            criado_em=instante,
            atualizado_em=instante,
        )
        self._sessao.add(orcamento)
        self._sessao.flush()

        for item in itens:
            self._sessao.add(OrcamentoItem(
                orcamento_id=orcamento.id, **item
            ))
        self._registrar_historico(orcamento.id, "criado", 1, usuario_id)
        self._sessao.commit()
        self._sessao.refresh(orcamento)
        return self._resposta(orcamento)

    def buscar(self, orcamento_id: int) -> Optional[dict]:
        orcamento = self._sessao.get(Orcamento, orcamento_id)
        return self._resposta(orcamento) if orcamento is not None else None

    @staticmethod
    def _condicoes(filtros: FiltrosOrcamento) -> list:
        condicoes = []
        if filtros.status is not None:
            condicoes.append(Orcamento.status == filtros.status)
        if (filtros.cliente_nome or "").strip():
            condicoes.append(
                Orcamento.cliente_nome.ilike(
                    f"%{_escapar_like(filtros.cliente_nome.strip())}%",
                    escape="\\",
                )
            )
        return condicoes

    def listar(self, filtros: FiltrosOrcamento) -> list[dict]:
        consulta = (
            select(Orcamento)
            .where(*self._condicoes(filtros))
            .order_by(Orcamento.id.desc())
            .limit(filtros.limit)
            .offset(filtros.offset)
        )
        orcamentos = self._sessao.scalars(consulta).all()
        return [self._resposta(orcamento) for orcamento in orcamentos]

    def contar(self, filtros: FiltrosOrcamento) -> int:
        consulta = (
            select(func.count())
            .select_from(Orcamento)
            .where(*self._condicoes(filtros))
        )
        return self._sessao.scalar(consulta)

    def _salvar_versao(
        self,
        orcamento: Orcamento,
        motivo: str,
        usuario_id: int,
    ) -> None:
        itens = [
            self._item_para_dicionario(item)
            for item in self._itens_do_orcamento(orcamento.id)
        ]
        conteudo = montar_conteudo_versao(
            self._para_dicionario(orcamento), itens
        )
        self._sessao.add(OrcamentoVersao(
            orcamento_id=orcamento.id,
            versao=orcamento.versao,
            status=orcamento.status,
            usuario_id=usuario_id,
            criado_em=_agora(),
            motivo=motivo,
            conteudo=conteudo,
        ))

    def atualizar(
        self,
        orcamento_id: int,
        dados: dict,
        motivo_revisao: Optional[str],
        usuario_id: int,
    ) -> Optional[dict]:
        orcamento = self._sessao.scalar(
            select(Orcamento)
            .where(Orcamento.id == orcamento_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if orcamento is None:
            self._sessao.rollback()
            return None

        if orcamento.status in STATUS_FINAIS:
            self._sessao.rollback()
            raise OrcamentoImutavelError()

        novo_status = dados.get("status")
        if novo_status is not None and novo_status != orcamento.status:
            self._sessao.rollback()
            raise TransicaoStatusInvalidaError()

        if orcamento.status == "enviado" and not motivo_revisao:
            self._sessao.rollback()
            raise MotivoRevisaoObrigatorioError()

        historicos = [
            self._item_para_dicionario(item)
            for item in self._itens_do_orcamento(orcamento.id)
        ]
        itens = self._montar_itens(dados["itens"], historicos)

        if orcamento.status == "enviado":
            versao_anterior = orcamento.versao
            self._salvar_versao(orcamento, motivo_revisao, usuario_id)
            orcamento.versao = versao_anterior + 1
            self._registrar_historico(
                orcamento.id,
                "versao_gerada",
                versao_anterior,
                usuario_id,
                motivo_revisao,
            )
            self._registrar_historico(
                orcamento.id,
                "atualizado",
                orcamento.versao,
                usuario_id,
            )
        else:
            self._registrar_historico(
                orcamento.id,
                "atualizado",
                orcamento.versao,
                usuario_id,
            )

        self._sessao.execute(
            delete(OrcamentoItem).where(
                OrcamentoItem.orcamento_id == orcamento.id
            )
        )
        for item in itens:
            self._sessao.add(OrcamentoItem(
                orcamento_id=orcamento.id, **item
            ))

        orcamento.cliente_nome = dados["cliente_nome"]
        orcamento.observacoes = dados.get("observacoes")
        orcamento.atualizado_em = _agora()
        self._sessao.commit()
        self._sessao.refresh(orcamento)
        return self._resposta(orcamento)

    def alterar_status(
        self,
        orcamento_id: int,
        novo_status: str,
        motivo: Optional[str],
        usuario_id: int,
    ) -> Optional[dict]:
        orcamento = self._sessao.scalar(
            select(Orcamento)
            .where(Orcamento.id == orcamento_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if orcamento is None:
            self._sessao.rollback()
            return None

        try:
            garantir_transicao_permitida(
                orcamento.status, novo_status, motivo
            )
        except Exception:
            self._sessao.rollback()
            raise

        if novo_status == "rascunho":
            versao_anterior = orcamento.versao
            self._salvar_versao(orcamento, motivo, usuario_id)
            orcamento.versao = versao_anterior + 1
            self._registrar_historico(
                orcamento.id,
                "versao_gerada",
                versao_anterior,
                usuario_id,
                motivo,
            )

        orcamento.status = novo_status
        orcamento.atualizado_em = _agora()
        self._registrar_historico(
            orcamento.id,
            "status_alterado",
            orcamento.versao,
            usuario_id,
            motivo,
        )
        self._sessao.commit()
        self._sessao.refresh(orcamento)
        return self._resposta(orcamento)

    def cancelar(
        self, orcamento_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        orcamento = self._sessao.scalar(
            select(Orcamento)
            .where(Orcamento.id == orcamento_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if orcamento is None:
            self._sessao.rollback()
            return None
        if orcamento.status == "cancelado":
            self._sessao.rollback()
            raise OrcamentoJaCanceladoError()

        try:
            garantir_transicao_permitida(
                orcamento.status, "cancelado", motivo
            )
        except Exception:
            self._sessao.rollback()
            raise

        orcamento.status = "cancelado"
        orcamento.atualizado_em = _agora()
        self._registrar_historico(
            orcamento.id,
            "cancelado",
            orcamento.versao,
            usuario_id,
            motivo,
        )
        self._sessao.commit()
        self._sessao.refresh(orcamento)
        return self._resposta(orcamento)

    def historico(self, orcamento_id: int) -> list[dict]:
        eventos = self._sessao.scalars(
            select(OrcamentoHistorico)
            .where(OrcamentoHistorico.orcamento_id == orcamento_id)
            .order_by(OrcamentoHistorico.id.asc())
        ).all()
        return [
            {campo: getattr(evento, campo) for campo in CAMPOS_HISTORICO}
            for evento in eventos
        ]

    def versoes(self, orcamento_id: int) -> list[dict]:
        registros = self._sessao.scalars(
            select(OrcamentoVersao)
            .where(OrcamentoVersao.orcamento_id == orcamento_id)
            .order_by(OrcamentoVersao.versao.asc())
        ).all()
        return [
            {campo: getattr(registro, campo) for campo in CAMPOS_VERSAO}
            for registro in registros
        ]

    def buscar_versao(
        self, orcamento_id: int, versao: int
    ) -> Optional[dict]:
        registro = self._sessao.scalar(
            select(OrcamentoVersao).where(
                OrcamentoVersao.orcamento_id == orcamento_id,
                OrcamentoVersao.versao == versao,
            )
        )
        if registro is None:
            return None
        resultado = {
            campo: getattr(registro, campo) for campo in CAMPOS_VERSAO
        }
        resultado["conteudo"] = registro.conteudo
        return resultado

    def fechar(self) -> None:
        if self._gerencia_sessao:
            self._sessao.close()
