from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.db.session import criar_sessao
from app.models.produto import Produto
from app.repositories.produto_repository import (
    FiltrosProduto,
    classificar_integridade,
)

CAMPOS_PRODUTO = (
    "id",
    "nome",
    "sku",
    "codigo_barras",
    "descricao",
    "categoria_id",
    "marca_id",
    "fabricante_id",
)

COLUNAS_ORDENACAO = {
    "id": Produto.id,
    "sku": Produto.sku,
    "nome": Produto.nome,
    "criado_em": Produto.criado_em,
    "atualizado_em": Produto.atualizado_em,
}
DIRECOES_ORDENACAO = frozenset({"asc", "desc"})


def _escapar_like(termo: str) -> str:
    return (
        termo.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )


def _nome_constraint(erro: IntegrityError) -> str:
    diag = getattr(getattr(erro, "orig", None), "diag", None)
    return getattr(diag, "constraint_name", "") or ""


class RepositorioProdutoSQL:
    def __init__(self, sessao=None):
        self._sessao = sessao if sessao is not None else criar_sessao()
        self._gerencia_sessao = sessao is None

    def criar(self, dados: dict) -> dict:
        produto = Produto(**dados)
        self._sessao.add(produto)

        try:
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            erro_dominio = classificar_integridade(
                _nome_constraint(erro), dados["sku"]
            )
            if erro_dominio is not None:
                raise erro_dominio from erro
            raise

        self._sessao.refresh(produto)
        return self._para_dicionario(produto)

    def buscar_por_sku(self, sku: str) -> Optional[dict]:
        produto = self._sessao.scalar(select(Produto).where(Produto.sku == sku))
        return self._para_dicionario(produto) if produto is not None else None

    def buscar_por_id(self, produto_id: int) -> Optional[dict]:
        produto = self._sessao.scalar(
            select(Produto).where(Produto.id == produto_id)
        )
        return self._para_dicionario(produto) if produto is not None else None

    def buscar_por_codigo_barras(
        self, codigo_barras: str
    ) -> Optional[dict]:
        codigo = (codigo_barras or "").strip()
        if not codigo:
            return None
        produto = self._sessao.scalar(
            select(Produto)
            .where(Produto.codigo_barras == codigo)
            .order_by(Produto.id.asc())
        )
        return self._para_dicionario(produto) if produto is not None else None

    def listar(self, filtros: FiltrosProduto) -> list[dict]:
        consulta = select(Produto).where(*self._condicoes(filtros))
        coluna = COLUNAS_ORDENACAO.get(filtros.ordenar_por, Produto.id)
        direcao = (
            filtros.direcao
            if filtros.direcao in DIRECOES_ORDENACAO
            else "asc"
        )
        criterio = coluna.asc() if direcao == "asc" else coluna.desc()

        if coluna is Produto.id:
            consulta = consulta.order_by(criterio)
        else:
            consulta = consulta.order_by(criterio, Produto.id.asc())

        produtos = self._sessao.scalars(
            consulta.limit(filtros.limit).offset(filtros.offset)
        ).all()
        return [self._para_dicionario(produto) for produto in produtos]

    def contar(self, filtros: FiltrosProduto) -> int:
        consulta = (
            select(func.count())
            .select_from(Produto)
            .where(*self._condicoes(filtros))
        )
        return self._sessao.scalar(consulta)

    def _condicoes(self, filtros: FiltrosProduto) -> list:
        condicoes = []
        sku = (filtros.sku or "").strip()
        codigo = (filtros.codigo_barras or "").strip()
        nome = (filtros.nome or "").strip()

        if sku:
            condicoes.append(Produto.sku == sku)
        if codigo:
            condicoes.append(Produto.codigo_barras == codigo)
        if nome:
            condicoes.append(
                Produto.nome.ilike(
                    f"%{_escapar_like(nome)}%", escape="\\"
                )
            )
        if filtros.categoria_id is not None:
            condicoes.append(Produto.categoria_id == filtros.categoria_id)
        if filtros.marca_id is not None:
            condicoes.append(Produto.marca_id == filtros.marca_id)
        if filtros.fabricante_id is not None:
            condicoes.append(Produto.fabricante_id == filtros.fabricante_id)

        return condicoes

    def fechar(self) -> None:
        if self._gerencia_sessao:
            self._sessao.close()

    @staticmethod
    def _para_dicionario(produto: Produto) -> dict:
        return {campo: getattr(produto, campo) for campo in CAMPOS_PRODUTO}
