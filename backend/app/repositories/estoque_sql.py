from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError

from app.db.session import criar_sessao
from app.models.operacoes import Estoque, MovimentacaoEstoque
from app.models.produto import Produto
from app.repositories.estoque_repository import (
    CAMPOS_MOVIMENTACAO,
    ChaveOperacaoReutilizadaError,
    FiltrosMovimentacao,
    InventarioNaoInicialError,
    MovimentacaoOrigemInvalidaError,
    ProdutoInativoError,
    ProdutoNaoEncontradoError,
    SaldoExcedidoError,
    SaldoInsuficienteError,
)
from app.services.estoque_service import (
    SALDO_MAXIMO,
    calcular_dados_hash,
    calcular_saldo_posterior,
    normalizar_motivo,
)


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _nome_constraint(erro: IntegrityError) -> str:
    diag = getattr(getattr(erro, "orig", None), "diag", None)
    return getattr(diag, "constraint_name", "") or ""


class RepositorioEstoqueSQL:
    def __init__(self, sessao=None):
        self._sessao = sessao if sessao is not None else criar_sessao()
        self._gerencia_sessao = sessao is None

    @staticmethod
    def _para_dicionario(movimentacao: MovimentacaoEstoque) -> dict:
        return {
            campo: getattr(movimentacao, campo)
            for campo in CAMPOS_MOVIMENTACAO
        }

    def obter_saldo(self, produto_id: int) -> Optional[dict]:
        produto = self._sessao.get(Produto, produto_id)
        if produto is None:
            return None
        estoque = self._sessao.get(Estoque, produto_id)
        if estoque is None:
            return {
                "produto_id": produto_id,
                "saldo": 0,
                "atualizado_em": None,
            }
        return {
            "produto_id": estoque.produto_id,
            "saldo": estoque.saldo,
            "atualizado_em": estoque.atualizado_em,
        }

    def _movimentacao_por_chave(self, chave: str):
        return self._sessao.scalar(
            select(MovimentacaoEstoque).where(
                MovimentacaoEstoque.chave_operacao == chave
            )
        )

    def registrar_movimentacao(self, dados: dict) -> tuple[dict, bool]:
        motivo = normalizar_motivo(dados["motivo"])
        dados_hash = calcular_dados_hash(
            dados["produto_id"],
            dados["tipo"],
            dados["quantidade"],
            motivo,
            dados.get("movimentacao_origem_id"),
            dados["usuario_id"],
        )
        chave = dados["chave_operacao"]

        produto = self._sessao.scalar(
            select(Produto)
            .where(Produto.id == dados["produto_id"])
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if produto is None:
            self._sessao.rollback()
            raise ProdutoNaoEncontradoError()

        existente = self._movimentacao_por_chave(chave)
        if existente is not None:
            self._sessao.rollback()
            if (
                existente.produto_id == dados["produto_id"]
                and existente.dados_hash == dados_hash
            ):
                return self._para_dicionario(existente), True
            raise ChaveOperacaoReutilizadaError()

        if not produto.ativo:
            self._sessao.rollback()
            raise ProdutoInativoError()

        if dados["tipo"] == "inventario":
            total = self._sessao.scalar(
                select(func.count())
                .select_from(MovimentacaoEstoque)
                .where(
                    MovimentacaoEstoque.produto_id == dados["produto_id"]
                )
            )
            if total:
                self._sessao.rollback()
                raise InventarioNaoInicialError()

        origem_id = dados.get("movimentacao_origem_id")
        if origem_id is not None:
            origem = self._sessao.get(MovimentacaoEstoque, origem_id)
            if origem is None or origem.produto_id != dados["produto_id"]:
                self._sessao.rollback()
                raise MovimentacaoOrigemInvalidaError()

        self._sessao.execute(
            pg_insert(Estoque.__table__)
            .values(produto_id=dados["produto_id"], saldo=0)
            .on_conflict_do_nothing(index_elements=["produto_id"])
        )
        estoque = self._sessao.scalar(
            select(Estoque)
            .where(Estoque.produto_id == dados["produto_id"])
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        saldo_anterior = estoque.saldo
        saldo_posterior = calcular_saldo_posterior(
            dados["tipo"], dados["quantidade"], saldo_anterior
        )
        if saldo_posterior < 0:
            self._sessao.rollback()
            raise SaldoInsuficienteError()
        if saldo_posterior > SALDO_MAXIMO:
            self._sessao.rollback()
            raise SaldoExcedidoError()

        movimentacao = MovimentacaoEstoque(
            produto_id=dados["produto_id"],
            tipo=dados["tipo"],
            quantidade=dados["quantidade"],
            saldo_anterior=saldo_anterior,
            saldo_posterior=saldo_posterior,
            motivo=motivo,
            usuario_id=dados["usuario_id"],
            criado_em=_agora(),
            chave_operacao=chave,
            dados_hash=dados_hash,
            movimentacao_origem_id=origem_id,
        )

        try:
            with self._sessao.begin_nested():
                self._sessao.add(movimentacao)
                self._sessao.flush()
        except IntegrityError as erro:
            if (
                _nome_constraint(erro)
                != "uq_movimentacoes_chave_operacao"
            ):
                self._sessao.rollback()
                raise
            existente = self._movimentacao_por_chave(chave)
            self._sessao.rollback()
            if (
                existente is not None
                and existente.produto_id == dados["produto_id"]
                and existente.dados_hash == dados_hash
            ):
                return self._para_dicionario(existente), True
            raise ChaveOperacaoReutilizadaError() from None

        estoque.saldo = saldo_posterior
        estoque.atualizado_em = _agora()
        self._sessao.commit()
        self._sessao.refresh(movimentacao)
        return self._para_dicionario(movimentacao), False

    def listar_movimentacoes(
        self, filtros: FiltrosMovimentacao
    ) -> list[dict]:
        consulta = (
            select(MovimentacaoEstoque)
            .where(*self._condicoes(filtros))
            .order_by(MovimentacaoEstoque.id.asc())
            .limit(filtros.limit)
            .offset(filtros.offset)
        )
        movimentacoes = self._sessao.scalars(consulta).all()
        return [self._para_dicionario(item) for item in movimentacoes]

    def contar_movimentacoes(self, filtros: FiltrosMovimentacao) -> int:
        consulta = (
            select(func.count())
            .select_from(MovimentacaoEstoque)
            .where(*self._condicoes(filtros))
        )
        return self._sessao.scalar(consulta)

    @staticmethod
    def _condicoes(filtros: FiltrosMovimentacao) -> list:
        condicoes = []
        if filtros.produto_id is not None:
            condicoes.append(
                MovimentacaoEstoque.produto_id == filtros.produto_id
            )
        if filtros.tipo is not None:
            condicoes.append(MovimentacaoEstoque.tipo == filtros.tipo)
        if filtros.usuario_id is not None:
            condicoes.append(
                MovimentacaoEstoque.usuario_id == filtros.usuario_id
            )
        if filtros.criado_de is not None:
            condicoes.append(
                MovimentacaoEstoque.criado_em >= filtros.criado_de
            )
        if filtros.criado_ate is not None:
            condicoes.append(
                MovimentacaoEstoque.criado_em <= filtros.criado_ate
            )
        return condicoes

    def resumo(self) -> dict:
        produtos_ativos = self._sessao.scalar(
            select(func.count())
            .select_from(Produto)
            .where(Produto.ativo.is_(True))
        )
        produtos_com_saldo = self._sessao.scalar(
            select(func.count())
            .select_from(Estoque)
            .where(Estoque.saldo > 0)
        )
        saldo_total = self._sessao.scalar(
            select(func.coalesce(func.sum(Estoque.saldo), 0))
        )
        recentes = self._sessao.scalars(
            select(MovimentacaoEstoque)
            .order_by(MovimentacaoEstoque.id.desc())
            .limit(5)
        ).all()
        return {
            "produtos_ativos": produtos_ativos,
            "produtos_com_saldo": produtos_com_saldo,
            "saldo_total": saldo_total,
            "movimentacoes_recentes": [
                self._para_dicionario(item) for item in recentes
            ],
        }

    def conferencia(self, produto_id: int) -> Optional[dict]:
        if self._sessao.get(Produto, produto_id) is None:
            return None

        movimentacoes = self._sessao.scalars(
            select(MovimentacaoEstoque)
            .where(MovimentacaoEstoque.produto_id == produto_id)
            .order_by(MovimentacaoEstoque.id.asc())
        ).all()
        reconstruido = 0
        for item in movimentacoes:
            if item.tipo == "entrada":
                reconstruido += item.quantidade
            elif item.tipo == "saida":
                reconstruido -= item.quantidade
            else:
                reconstruido += item.saldo_posterior - item.saldo_anterior

        divergencias = []
        anterior = 0
        for item in movimentacoes:
            if item.saldo_anterior != anterior:
                divergencias.append(
                    f"Movimentação {item.id} inicia com saldo "
                    f"{item.saldo_anterior}, esperado {anterior}."
                )
            anterior = item.saldo_posterior

        estoque = self._sessao.get(Estoque, produto_id)
        saldo_atual = estoque.saldo if estoque is not None else 0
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

    def fechar(self) -> None:
        if self._gerencia_sessao:
            self._sessao.close()
