from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.db.session import criar_sessao
from app.models.operacoes import Fornecedor, ReferenciaHistorico
from app.models.produto import Categoria, Fabricante, Marca, Produto
from app.repositories.referencia_repository import (
    ReferenciaDuplicadaError,
    ReferenciaEmUsoError,
    ReferenciaJaAtivaError,
    ReferenciaJaInativaError,
)

MODELOS = {
    "categorias": Categoria,
    "marcas": Marca,
    "fabricantes": Fabricante,
    "fornecedores": Fornecedor,
}

COLUNAS_PRODUTO = {
    "categorias": Produto.categoria_id,
    "marcas": Produto.marca_id,
    "fabricantes": Produto.fabricante_id,
}

CAMPOS = (
    "id",
    "nome",
    "ativo",
    "desativado_por_usuario_id",
    "desativado_em",
    "motivo_desativacao",
    "criado_em",
    "atualizado_em",
)

CAMPOS_HISTORICO = (
    "id",
    "entidade",
    "registro_id",
    "acao",
    "usuario_id",
    "criado_em",
    "observacao",
)

CAMPOS_TIMESTAMP = ("criado_em", "atualizado_em")


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _escapar_like(termo: str) -> str:
    return (
        termo.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )


class RepositorioReferenciaSQL:
    def __init__(self, sessao=None):
        self._sessao = sessao if sessao is not None else criar_sessao()
        self._gerencia_sessao = sessao is None

    @staticmethod
    def _modelo(entidade: str):
        return MODELOS[entidade]

    @staticmethod
    def _colunas(entidade: str) -> set[str]:
        return set(MODELOS[entidade].__table__.columns.keys())

    @classmethod
    def _campos(cls, entidade: str) -> tuple[str, ...]:
        colunas = cls._colunas(entidade)
        return tuple(campo for campo in CAMPOS if campo in colunas)

    @classmethod
    def _tem_timestamps(cls, entidade: str) -> bool:
        colunas = cls._colunas(entidade)
        return all(campo in colunas for campo in CAMPOS_TIMESTAMP)

    @classmethod
    def _para_dicionario(cls, entidade: str, registro) -> dict:
        return {
            campo: getattr(registro, campo)
            for campo in cls._campos(entidade)
        }

    def _registrar_historico(
        self,
        entidade: str,
        registro_id: int,
        acao: str,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._sessao.add(ReferenciaHistorico(
            entidade=entidade,
            registro_id=registro_id,
            acao=acao,
            usuario_id=usuario_id,
            criado_em=_agora(),
            observacao=observacao,
        ))

    def _bloquear(self, entidade: str, registro_id: int):
        modelo = self._modelo(entidade)
        return self._sessao.scalar(
            select(modelo)
            .where(modelo.id == registro_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    def criar(self, entidade: str, nome: str, usuario_id: int) -> dict:
        registro = self._modelo(entidade)(nome=nome, ativo=True)
        if self._tem_timestamps(entidade):
            instante = _agora()
            registro.criado_em = instante
            registro.atualizado_em = instante
        self._sessao.add(registro)
        try:
            self._sessao.flush()
            self._registrar_historico(
                entidade, registro.id, "criado", usuario_id
            )
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            raise ReferenciaDuplicadaError() from erro

        self._sessao.refresh(registro)
        return self._para_dicionario(entidade, registro)

    def buscar(self, entidade: str, registro_id: int) -> Optional[dict]:
        registro = self._sessao.scalar(
            select(self._modelo(entidade)).where(
                self._modelo(entidade).id == registro_id
            )
        )
        return self._para_dicionario(entidade, registro) if registro is not None else None

    def listar(
        self,
        entidade: str,
        nome: Optional[str],
        incluir_inativos: bool,
        limit: int,
        offset: int,
    ) -> list[dict]:
        modelo = self._modelo(entidade)
        consulta = select(modelo).where(*self._condicoes(modelo, nome, incluir_inativos))
        registros = self._sessao.scalars(
            consulta.order_by(modelo.id.asc()).limit(limit).offset(offset)
        ).all()
        return [self._para_dicionario(entidade, registro) for registro in registros]

    def contar(
        self, entidade: str, nome: Optional[str], incluir_inativos: bool
    ) -> int:
        modelo = self._modelo(entidade)
        consulta = (
            select(func.count())
            .select_from(modelo)
            .where(*self._condicoes(modelo, nome, incluir_inativos))
        )
        return self._sessao.scalar(consulta)

    @staticmethod
    def _condicoes(modelo, nome: Optional[str], incluir_inativos: bool) -> list:
        condicoes = []
        if not incluir_inativos:
            condicoes.append(modelo.ativo.is_(True))
        termo = (nome or "").strip()
        if termo:
            condicoes.append(
                modelo.nome.ilike(f"%{_escapar_like(termo)}%", escape="\\")
            )
        return condicoes

    def atualizar(
        self, entidade: str, registro_id: int, nome: str, usuario_id: int
    ) -> Optional[dict]:
        try:
            registro = self._bloquear(entidade, registro_id)
            if registro is None:
                self._sessao.rollback()
                return None

            registro.nome = nome
            if self._tem_timestamps(entidade):
                registro.atualizado_em = _agora()
            self._registrar_historico(
                entidade, registro_id, "atualizado", usuario_id
            )
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            raise ReferenciaDuplicadaError() from erro
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(registro)
        return self._para_dicionario(entidade, registro)

    def desativar(
        self,
        entidade: str,
        registro_id: int,
        motivo: str,
        usuario_id: int,
    ) -> Optional[dict]:
        try:
            registro = self._bloquear(entidade, registro_id)
            if registro is None:
                self._sessao.rollback()
                return None
            if not registro.ativo:
                raise ReferenciaJaInativaError()
            if (
                entidade != "fornecedores"
                and self.contar_produtos_ativos(entidade, registro_id) > 0
            ):
                raise ReferenciaEmUsoError()

            registro.ativo = False
            registro.desativado_por_usuario_id = usuario_id
            registro.desativado_em = _agora()
            registro.motivo_desativacao = motivo
            if self._tem_timestamps(entidade):
                registro.atualizado_em = _agora()
            self._registrar_historico(
                entidade, registro_id, "desativado", usuario_id, motivo
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(registro)
        return self._para_dicionario(entidade, registro)

    def reativar(
        self, entidade: str, registro_id: int, usuario_id: int
    ) -> Optional[dict]:
        try:
            registro = self._bloquear(entidade, registro_id)
            if registro is None:
                self._sessao.rollback()
                return None
            if registro.ativo:
                raise ReferenciaJaAtivaError()

            registro.ativo = True
            registro.desativado_por_usuario_id = None
            registro.desativado_em = None
            registro.motivo_desativacao = None
            if self._tem_timestamps(entidade):
                registro.atualizado_em = _agora()
            self._registrar_historico(
                entidade, registro_id, "reativado", usuario_id
            )
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            raise ReferenciaDuplicadaError() from erro
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(registro)
        return self._para_dicionario(entidade, registro)

    def historico(self, entidade: str, registro_id: int) -> list[dict]:
        eventos = self._sessao.scalars(
            select(ReferenciaHistorico)
            .where(
                ReferenciaHistorico.entidade == entidade,
                ReferenciaHistorico.registro_id == registro_id,
            )
            .order_by(ReferenciaHistorico.id.asc())
        ).all()
        return [
            {campo: getattr(evento, campo) for campo in CAMPOS_HISTORICO}
            for evento in eventos
        ]

    def contar_produtos_ativos(self, entidade: str, registro_id: int) -> int:
        coluna = COLUNAS_PRODUTO.get(entidade)
        if coluna is None:
            return 0
        consulta = (
            select(func.count())
            .select_from(Produto)
            .where(coluna == registro_id, Produto.ativo.is_(True))
        )
        return self._sessao.scalar(consulta)

    def fechar(self) -> None:
        if self._gerencia_sessao:
            self._sessao.close()
