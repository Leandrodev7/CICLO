from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.db.session import criar_sessao
from app.models.operacoes import (
    Compatibilidade,
    CompatibilidadeHistorico,
    Estoque,
    ProdutoHistorico,
)
from app.models.produto import Categoria, Fabricante, Marca, Produto
from app.repositories.produto_repository import (
    FiltrosProduto,
    ProdutoCodigoBarrasDuplicadoError,
    ProdutoComSaldoError,
    ProdutoDuplicadoError,
    ProdutoJaAtivoError,
    ProdutoJaInativoError,
    ProdutoReferenciaInativaError,
    ProdutoReferenciaInvalidaError,
    classificar_integridade,
)

REFERENCIAS_PRODUTO = (
    ("categoria_id", Categoria),
    ("marca_id", Marca),
    ("fabricante_id", Fabricante),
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
    "ativo",
    "desativado_por_usuario_id",
    "desativado_em",
    "motivo_desativacao",
    "criado_em",
    "atualizado_em",
)

COLUNAS_ORDENACAO = {
    "id": Produto.id,
    "sku": Produto.sku,
    "nome": Produto.nome,
    "criado_em": Produto.criado_em,
    "atualizado_em": Produto.atualizado_em,
}
DIRECOES_ORDENACAO = frozenset({"asc", "desc"})

CAMPOS_HISTORICO = (
    "id",
    "produto_id",
    "acao",
    "usuario_id",
    "criado_em",
    "observacao",
)


def _escapar_like(termo: str) -> str:
    return (
        termo.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )


def _nome_constraint(erro: IntegrityError) -> str:
    diag = getattr(getattr(erro, "orig", None), "diag", None)
    return getattr(diag, "constraint_name", "") or ""


def _agora() -> datetime:
    return datetime.now(timezone.utc)


class RepositorioProdutoSQL:
    def __init__(self, sessao=None):
        self._sessao = sessao if sessao is not None else criar_sessao()
        self._gerencia_sessao = sessao is None

    def _registrar_historico(
        self,
        produto_id: int,
        acao: str,
        usuario_id: Optional[int],
        observacao: Optional[str] = None,
    ) -> None:
        if usuario_id is None:
            return
        self._sessao.add(ProdutoHistorico(
            produto_id=produto_id,
            acao=acao,
            usuario_id=usuario_id,
            criado_em=_agora(),
            observacao=observacao,
        ))

    def _bloquear_produto(self, produto_id: int) -> Optional[Produto]:
        return self._sessao.scalar(
            select(Produto)
            .where(Produto.id == produto_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    def _bloquear_referencias(
        self, dados: dict, campos: Optional[set[str]] = None
    ) -> None:
        for campo, modelo in REFERENCIAS_PRODUTO:
            valor = dados.get(campo)
            if valor is None:
                continue
            if campos is not None and campo not in campos:
                continue
            registro = self._sessao.scalar(
                select(modelo)
                .where(modelo.id == valor)
                .with_for_update(key_share=True)
                .execution_options(populate_existing=True)
            )
            if registro is None:
                raise ProdutoReferenciaInvalidaError(campo)
            if not registro.ativo:
                raise ProdutoReferenciaInativaError(campo)

    def _desativar_compatibilidades_ativas(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> None:
        compatibilidades = self._sessao.scalars(
            select(Compatibilidade)
            .where(
                Compatibilidade.produto_id == produto_id,
                Compatibilidade.ativo.is_(True),
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        ).all()
        for item in compatibilidades:
            item.ativo = False
            item.desativado_por_usuario_id = usuario_id
            item.desativado_em = _agora()
            item.motivo_desativacao = motivo
            self._sessao.add(CompatibilidadeHistorico(
                compatibilidade_id=item.id,
                acao="desativada",
                usuario_id=usuario_id,
                criado_em=_agora(),
                observacao=motivo,
            ))

    def criar(self, dados: dict, usuario_id: Optional[int] = None) -> dict:
        try:
            self._bloquear_referencias(dados)
            produto = Produto(**dados)
            self._sessao.add(produto)
            self._sessao.flush()
            self._registrar_historico(produto.id, "criado", usuario_id)
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            erro_dominio = classificar_integridade(
                _nome_constraint(erro),
                dados["sku"],
                dados.get("codigo_barras"),
            )
            if erro_dominio is not None:
                raise erro_dominio from erro
            raise
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(produto)
        return self._para_dicionario(produto)

    def buscar_por_sku(
        self, sku: str, incluir_inativos: bool = False
    ) -> Optional[dict]:
        consulta = select(Produto).where(Produto.sku == sku)
        if not incluir_inativos:
            consulta = consulta.where(Produto.ativo.is_(True))
        produto = self._sessao.scalar(consulta)
        return self._para_dicionario(produto) if produto is not None else None

    def buscar_por_id(
        self, produto_id: int, incluir_inativos: bool = True
    ) -> Optional[dict]:
        consulta = select(Produto).where(Produto.id == produto_id)
        if not incluir_inativos:
            consulta = consulta.where(Produto.ativo.is_(True))
        produto = self._sessao.scalar(consulta)
        return self._para_dicionario(produto) if produto is not None else None

    def buscar_por_codigo_barras(
        self, codigo_barras: str, incluir_inativos: bool = False
    ) -> Optional[dict]:
        codigo = (codigo_barras or "").strip()
        if not codigo:
            return None
        consulta = select(Produto).where(Produto.codigo_barras == codigo)
        if not incluir_inativos:
            consulta = consulta.where(Produto.ativo.is_(True))
        produto = self._sessao.scalar(consulta.order_by(Produto.id.asc()))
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

        if not filtros.incluir_inativos:
            condicoes.append(Produto.ativo.is_(True))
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

    def atualizar(
        self, produto_id: int, dados: dict, usuario_id: int
    ) -> Optional[dict]:
        try:
            produto = self._bloquear_produto(produto_id)
            if produto is None:
                self._sessao.rollback()
                return None

            referencias_atuais = {
                campo: getattr(produto, campo)
                for campo, _ in REFERENCIAS_PRODUTO
            }
            campos_alterados = {
                campo
                for campo, _ in REFERENCIAS_PRODUTO
                if dados.get(campo) != referencias_atuais[campo]
            }
            self._bloquear_referencias(dados, campos_alterados)

            for campo, valor in dados.items():
                setattr(produto, campo, valor)
            produto.atualizado_em = _agora()

            self._registrar_historico(produto_id, "atualizado", usuario_id)
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            erro_dominio = classificar_integridade(
                _nome_constraint(erro),
                dados.get("sku", ""),
                dados.get("codigo_barras"),
            )
            if erro_dominio is not None:
                raise erro_dominio from erro
            raise
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(produto)
        return self._para_dicionario(produto)

    def desativar(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        try:
            produto = self._bloquear_produto(produto_id)
            if produto is None:
                self._sessao.rollback()
                return None
            if not produto.ativo:
                raise ProdutoJaInativoError()

            estoque = self._sessao.scalar(
                select(Estoque)
                .where(Estoque.produto_id == produto_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if estoque is not None and estoque.saldo > 0:
                raise ProdutoComSaldoError()

            produto.ativo = False
            produto.desativado_por_usuario_id = usuario_id
            produto.desativado_em = _agora()
            produto.motivo_desativacao = motivo
            produto.atualizado_em = _agora()
            self._registrar_historico(
                produto_id, "desativado", usuario_id, motivo
            )
            self._desativar_compatibilidades_ativas(
                produto_id, "produto desativado", usuario_id
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(produto)
        return self._para_dicionario(produto)

    def reativar(
        self, produto_id: int, usuario_id: int
    ) -> Optional[dict]:
        try:
            produto = self._bloquear_produto(produto_id)
            if produto is None:
                self._sessao.rollback()
                return None
            if produto.ativo:
                raise ProdutoJaAtivoError()

            produto.ativo = True
            produto.desativado_por_usuario_id = None
            produto.desativado_em = None
            produto.motivo_desativacao = None
            produto.atualizado_em = _agora()
            self._registrar_historico(produto_id, "reativado", usuario_id)
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(produto)
        return self._para_dicionario(produto)

    def historico(self, produto_id: int) -> list[dict]:
        eventos = self._sessao.scalars(
            select(ProdutoHistorico)
            .where(ProdutoHistorico.produto_id == produto_id)
            .order_by(ProdutoHistorico.id.asc())
        ).all()
        return [
            {campo: getattr(evento, campo) for campo in CAMPOS_HISTORICO}
            for evento in eventos
        ]

    def fechar(self) -> None:
        if self._gerencia_sessao:
            self._sessao.close()

    @staticmethod
    def _para_dicionario(produto: Produto) -> dict:
        return {campo: getattr(produto, campo) for campo in CAMPOS_PRODUTO}
