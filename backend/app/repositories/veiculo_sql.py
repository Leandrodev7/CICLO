from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.db.session import criar_sessao
from app.models.operacoes import (
    Compatibilidade,
    CompatibilidadeHistorico,
    Veiculo,
    VeiculoHistorico,
)
from app.models.produto import Produto
from app.repositories.veiculo_repository import (
    CAMPOS_COMPATIBILIDADE,
    CAMPOS_VEICULO,
    CompatibilidadeDuplicadaError,
    CompatibilidadeJaInativaError,
    ProdutoInativoError,
    ProdutoNaoEncontradoError,
    VeiculoDuplicadoError,
    VeiculoInativoError,
    VeiculoJaAtivoError,
    VeiculoJaInativoError,
    VeiculoNaoEncontradoError,
)

CAMPOS_HISTORICO = ("id", "acao", "usuario_id", "criado_em", "observacao")


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _escapar_like(termo: str) -> str:
    return (
        termo.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )


class RepositorioVeiculoSQL:
    def __init__(self, sessao=None):
        self._sessao = sessao if sessao is not None else criar_sessao()
        self._gerencia_sessao = sessao is None

    @staticmethod
    def _para_dicionario(veiculo: Veiculo) -> dict:
        return {campo: getattr(veiculo, campo) for campo in CAMPOS_VEICULO}

    @staticmethod
    def _compat_para_dicionario(item: Compatibilidade) -> dict:
        return {campo: getattr(item, campo) for campo in CAMPOS_COMPATIBILIDADE}

    def _registrar_historico_veiculo(
        self,
        veiculo_id: int,
        acao: str,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._sessao.add(VeiculoHistorico(
            veiculo_id=veiculo_id,
            acao=acao,
            usuario_id=usuario_id,
            criado_em=_agora(),
            observacao=observacao,
        ))

    def _registrar_historico_compatibilidade(
        self,
        compatibilidade_id: int,
        acao: str,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._sessao.add(CompatibilidadeHistorico(
            compatibilidade_id=compatibilidade_id,
            acao=acao,
            usuario_id=usuario_id,
            criado_em=_agora(),
            observacao=observacao,
        ))

    def _bloquear_veiculo(self, veiculo_id: int) -> Optional[Veiculo]:
        return self._sessao.scalar(
            select(Veiculo)
            .where(Veiculo.id == veiculo_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    def _bloquear_compatibilidade(
        self, compatibilidade_id: int
    ) -> Optional[Compatibilidade]:
        return self._sessao.scalar(
            select(Compatibilidade)
            .where(Compatibilidade.id == compatibilidade_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    def criar_veiculo(self, dados: dict, usuario_id: int) -> dict:
        veiculo = Veiculo(
            **dados,
            ativo=True,
            criado_em=_agora(),
            atualizado_em=_agora(),
        )
        self._sessao.add(veiculo)
        try:
            self._sessao.flush()
            self._registrar_historico_veiculo(
                veiculo.id, "criado", usuario_id
            )
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            raise VeiculoDuplicadoError() from erro

        self._sessao.refresh(veiculo)
        return self._para_dicionario(veiculo)

    def buscar_veiculo(self, veiculo_id: int) -> Optional[dict]:
        veiculo = self._sessao.get(Veiculo, veiculo_id)
        return self._para_dicionario(veiculo) if veiculo is not None else None

    def listar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
        limit: int,
        offset: int,
    ) -> list[dict]:
        consulta = (
            select(Veiculo)
            .where(*self._condicoes(marca, modelo, incluir_inativos))
            .order_by(Veiculo.id.asc())
            .limit(limit)
            .offset(offset)
        )
        veiculos = self._sessao.scalars(consulta).all()
        return [self._para_dicionario(item) for item in veiculos]

    def contar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
    ) -> int:
        consulta = (
            select(func.count())
            .select_from(Veiculo)
            .where(*self._condicoes(marca, modelo, incluir_inativos))
        )
        return self._sessao.scalar(consulta)

    @staticmethod
    def _condicoes(
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
    ) -> list:
        condicoes = []
        if not incluir_inativos:
            condicoes.append(Veiculo.ativo.is_(True))
        if (marca or "").strip():
            condicoes.append(
                Veiculo.marca.ilike(
                    f"%{_escapar_like(marca.strip())}%", escape="\\"
                )
            )
        if (modelo or "").strip():
            condicoes.append(
                Veiculo.modelo.ilike(
                    f"%{_escapar_like(modelo.strip())}%", escape="\\"
                )
            )
        return condicoes

    def atualizar_veiculo(
        self, veiculo_id: int, dados: dict, usuario_id: int
    ) -> Optional[dict]:
        try:
            veiculo = self._bloquear_veiculo(veiculo_id)
            if veiculo is None:
                self._sessao.rollback()
                return None

            for campo, valor in dados.items():
                setattr(veiculo, campo, valor)
            veiculo.atualizado_em = _agora()
            self._registrar_historico_veiculo(
                veiculo_id, "atualizado", usuario_id
            )
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            raise VeiculoDuplicadoError() from erro
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(veiculo)
        return self._para_dicionario(veiculo)

    def _desativar_compatibilidades_ativas(
        self,
        motivo: str,
        usuario_id: int,
        produto_id: Optional[int] = None,
        veiculo_id: Optional[int] = None,
    ) -> None:
        consulta = select(Compatibilidade).where(
            Compatibilidade.ativo.is_(True)
        )
        if produto_id is not None:
            consulta = consulta.where(
                Compatibilidade.produto_id == produto_id
            )
        if veiculo_id is not None:
            consulta = consulta.where(
                Compatibilidade.veiculo_id == veiculo_id
            )
        consulta = (
            consulta.with_for_update().execution_options(
                populate_existing=True
            )
        )
        for item in self._sessao.scalars(consulta).all():
            item.ativo = False
            item.desativado_por_usuario_id = usuario_id
            item.desativado_em = _agora()
            item.motivo_desativacao = motivo
            self._registrar_historico_compatibilidade(
                item.id, "desativada", usuario_id, motivo
            )

    def desativar_veiculo(
        self, veiculo_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        try:
            veiculo = self._bloquear_veiculo(veiculo_id)
            if veiculo is None:
                self._sessao.rollback()
                return None
            if not veiculo.ativo:
                raise VeiculoJaInativoError()

            veiculo.ativo = False
            veiculo.desativado_por_usuario_id = usuario_id
            veiculo.desativado_em = _agora()
            veiculo.motivo_desativacao = motivo
            veiculo.atualizado_em = _agora()
            self._registrar_historico_veiculo(
                veiculo_id, "desativado", usuario_id, motivo
            )
            self._desativar_compatibilidades_ativas(
                "veículo desativado", usuario_id, veiculo_id=veiculo_id
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(veiculo)
        return self._para_dicionario(veiculo)

    def desativar_por_produto(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> None:
        try:
            self._desativar_compatibilidades_ativas(
                motivo, usuario_id, produto_id=produto_id
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

    def reativar_veiculo(
        self, veiculo_id: int, usuario_id: int
    ) -> Optional[dict]:
        try:
            veiculo = self._bloquear_veiculo(veiculo_id)
            if veiculo is None:
                self._sessao.rollback()
                return None
            if veiculo.ativo:
                raise VeiculoJaAtivoError()

            veiculo.ativo = True
            veiculo.desativado_por_usuario_id = None
            veiculo.desativado_em = None
            veiculo.motivo_desativacao = None
            veiculo.atualizado_em = _agora()
            self._registrar_historico_veiculo(
                veiculo_id, "reativado", usuario_id
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(veiculo)
        return self._para_dicionario(veiculo)

    def historico_veiculo(self, veiculo_id: int) -> list[dict]:
        eventos = self._sessao.scalars(
            select(VeiculoHistorico)
            .where(VeiculoHistorico.veiculo_id == veiculo_id)
            .order_by(VeiculoHistorico.id.asc())
        ).all()
        return [
            {"veiculo_id": evento.veiculo_id, **{
                campo: getattr(evento, campo) for campo in CAMPOS_HISTORICO
            }}
            for evento in eventos
        ]

    def _produto(self, produto_id: int) -> Produto:
        produto = self._sessao.scalar(
            select(Produto)
            .where(Produto.id == produto_id)
            .with_for_update(key_share=True)
            .execution_options(populate_existing=True)
        )
        if produto is None:
            raise ProdutoNaoEncontradoError()
        return produto

    def confirmar_compatibilidade(
        self,
        produto_id: int,
        veiculo_id: int,
        dados: dict,
        usuario_id: int,
    ) -> dict:
        try:
            produto = self._produto(produto_id)
            if not produto.ativo:
                raise ProdutoInativoError()

            veiculo = self._sessao.scalar(
                select(Veiculo)
                .where(Veiculo.id == veiculo_id)
                .with_for_update(key_share=True)
                .execution_options(populate_existing=True)
            )
            if veiculo is None:
                raise VeiculoNaoEncontradoError()
            if not veiculo.ativo:
                raise VeiculoInativoError()

            existente = self._sessao.scalar(
                select(Compatibilidade).where(
                    Compatibilidade.produto_id == produto_id,
                    Compatibilidade.veiculo_id == veiculo_id,
                    Compatibilidade.ativo.is_(True),
                )
            )
            if existente is not None:
                raise CompatibilidadeDuplicadaError()

            item = Compatibilidade(
                produto_id=produto_id,
                veiculo_id=veiculo_id,
                fonte=dados["fonte"],
                confirmado_por_usuario_id=usuario_id,
                confirmado_em=_agora(),
                observacao=dados.get("observacao"),
                ativo=True,
                criado_em=_agora(),
            )
            self._sessao.add(item)
            self._sessao.flush()
            self._registrar_historico_compatibilidade(
                item.id, "confirmada", usuario_id
            )
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            raise CompatibilidadeDuplicadaError() from erro
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(item)
        return self._compat_para_dicionario(item)

    def buscar_compatibilidade(
        self, compatibilidade_id: int
    ) -> Optional[dict]:
        item = self._sessao.get(Compatibilidade, compatibilidade_id)
        return self._compat_para_dicionario(item) if item is not None else None

    def listar_compatibilidades_produto(
        self, produto_id: int
    ) -> Optional[list[dict]]:
        produto = self._sessao.get(Produto, produto_id)
        if produto is None:
            return None
        if not produto.ativo:
            return []

        items = self._sessao.scalars(
            select(Compatibilidade)
            .join(Veiculo, Veiculo.id == Compatibilidade.veiculo_id)
            .where(
                Compatibilidade.produto_id == produto_id,
                Compatibilidade.ativo.is_(True),
                Veiculo.ativo.is_(True),
            )
            .order_by(Compatibilidade.id.asc())
        ).all()
        return [self._compat_para_dicionario(item) for item in items]

    def desativar_compatibilidade(
        self, compatibilidade_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        try:
            item = self._bloquear_compatibilidade(compatibilidade_id)
            if item is None:
                self._sessao.rollback()
                return None
            if not item.ativo:
                raise CompatibilidadeJaInativaError()

            item.ativo = False
            item.desativado_por_usuario_id = usuario_id
            item.desativado_em = _agora()
            item.motivo_desativacao = motivo
            self._registrar_historico_compatibilidade(
                compatibilidade_id, "desativada", usuario_id, motivo
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

        self._sessao.refresh(item)
        return self._compat_para_dicionario(item)

    def historico_compatibilidade(
        self, compatibilidade_id: int
    ) -> list[dict]:
        eventos = self._sessao.scalars(
            select(CompatibilidadeHistorico)
            .where(
                CompatibilidadeHistorico.compatibilidade_id
                == compatibilidade_id
            )
            .order_by(CompatibilidadeHistorico.id.asc())
        ).all()
        return [
            {
                "compatibilidade_id": evento.compatibilidade_id,
                **{
                    campo: getattr(evento, campo)
                    for campo in CAMPOS_HISTORICO
                },
            }
            for evento in eventos
        ]

    def fechar(self) -> None:
        if self._gerencia_sessao:
            self._sessao.close()
