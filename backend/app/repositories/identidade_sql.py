import hashlib
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError

from app.models.identidade import Papel, Sessao, TentativaLogin, Usuario
from app.repositories.identidade_repository import (
    UltimoAdministradorAtivoError,
    UsuarioDuplicadoError,
)
from app.services.seguranca import (
    JANELA_TENTATIVAS_SEGUNDOS,
    LIMITE_TENTATIVAS,
)

_CHAVE_LOCK_IDENTIDADE = 1296127043


def _nome_constraint(erro: IntegrityError) -> str:
    diag = getattr(getattr(erro, "orig", None), "diag", None)
    return getattr(diag, "constraint_name", "") or ""


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _hash_chave(chave: str) -> str:
    return hashlib.sha256(chave.encode("utf-8")).hexdigest()


def _id_lock_tentativas(chave: str) -> int:
    digest = hashlib.sha256(chave.encode("utf-8")).digest()
    return int.from_bytes(digest[:8], byteorder="big", signed=True)


class RepositorioIdentidadeSQL:
    def __init__(self, sessao):
        self._sessao = sessao

    def criar_usuario(
        self,
        login: str,
        senha_hash: str,
        papel: str,
        deve_trocar_senha: bool = False,
    ) -> dict:
        papel_registro = self._papel(papel)
        usuario = Usuario(
            login=login.strip().casefold(),
            senha_hash=senha_hash,
            deve_trocar_senha=deve_trocar_senha,
            papel_id=papel_registro.id,
        )
        self._sessao.add(usuario)

        try:
            self._sessao.commit()
        except IntegrityError as erro:
            self._sessao.rollback()
            if _nome_constraint(erro) == "uq_usuarios_login":
                raise UsuarioDuplicadoError(login) from erro
            raise

        self._sessao.refresh(usuario)
        return self._para_dicionario(usuario)

    def buscar_usuario_por_login(self, login: str) -> Optional[dict]:
        usuario = self._sessao.scalar(
            select(Usuario).where(
                Usuario.login == login.strip().casefold()
            )
        )
        return self._para_dicionario(usuario) if usuario else None

    def buscar_usuario_por_id(self, usuario_id: int) -> Optional[dict]:
        usuario = self._sessao.get(Usuario, usuario_id)
        return self._para_dicionario(usuario) if usuario else None

    def listar_usuarios(self) -> list[dict]:
        usuarios = self._sessao.scalars(
            select(Usuario).order_by(Usuario.id.asc())
        ).all()
        return [self._para_dicionario(usuario) for usuario in usuarios]

    def contar_administradores_ativos(self) -> int:
        return self._sessao.scalar(
            select(func.count())
            .select_from(Usuario)
            .join(Papel, Usuario.papel_id == Papel.id)
            .where(
                Usuario.ativo.is_(True),
                Papel.codigo == "administrador",
            )
        )

    def definir_ativo(self, usuario_id: int, ativo: bool) -> Optional[dict]:
        return self.atualizar_usuario(usuario_id, ativo=ativo)

    def alterar_papel(self, usuario_id: int, papel: str) -> Optional[dict]:
        return self.atualizar_usuario(usuario_id, papel=papel)

    def atualizar_usuario(
        self,
        usuario_id: int,
        ativo: Optional[bool] = None,
        papel: Optional[str] = None,
    ) -> Optional[dict]:
        try:
            self._sessao.execute(
                text("SELECT pg_advisory_xact_lock(CAST(:chave AS bigint))"),
                {"chave": _CHAVE_LOCK_IDENTIDADE},
            )
            usuario = self._sessao.get(
                Usuario, usuario_id, populate_existing=True
            )
            if usuario is None:
                self._sessao.rollback()
                return None

            papel_registro = (
                self._papel(papel) if papel is not None else None
            )
            muda_papel = (
                papel_registro is not None
                and usuario.papel_id != papel_registro.id
            )
            perde_admin = (
                usuario.papel.codigo == "administrador"
                and usuario.ativo
                and (
                    ativo is False
                    or (
                        papel_registro is not None
                        and papel_registro.codigo != "administrador"
                    )
                )
            )
            if perde_admin and self.contar_administradores_ativos() <= 1:
                self._sessao.rollback()
                raise UltimoAdministradorAtivoError()

            if ativo is not None:
                usuario.ativo = ativo
            if papel_registro is not None:
                usuario.papel = papel_registro
                usuario.papel_id = papel_registro.id
            if ativo is False or muda_papel:
                self._revogar_sessoes(usuario_id)

            self._sessao.commit()
            self._sessao.refresh(usuario)
            return self._para_dicionario(usuario)
        except Exception:
            self._sessao.rollback()
            raise

    def definir_senha(self, usuario_id: int, senha_hash: str) -> Optional[dict]:
        usuario = self._sessao.get(Usuario, usuario_id)
        if usuario is None:
            return None
        usuario.senha_hash = senha_hash
        usuario.deve_trocar_senha = False
        self._revogar_sessoes(usuario_id)
        self._sessao.commit()
        self._sessao.refresh(usuario)
        return self._para_dicionario(usuario)

    def criar_sessao(self, usuario_id: int, token_hash: str, expira_em) -> dict:
        sessao = Sessao(
            usuario_id=usuario_id,
            token_hash=token_hash,
            expira_em=expira_em,
        )
        self._sessao.add(sessao)
        self._sessao.commit()
        self._sessao.refresh(sessao)
        return {
            "id": sessao.id,
            "token_hash": sessao.token_hash,
            "expira_em": sessao.expira_em,
        }

    def buscar_sessao_valida(self, token_hash: str) -> Optional[dict]:
        sessao = self._sessao.scalar(
            select(Sessao)
            .join(Usuario, Sessao.usuario_id == Usuario.id)
            .where(
                Sessao.token_hash == token_hash,
                Sessao.revogada_em.is_(None),
                Sessao.expira_em > _agora(),
                Usuario.ativo.is_(True),
            )
        )
        if sessao is None:
            return None
        return {
            "id": sessao.id,
            "token_hash": sessao.token_hash,
            "expira_em": sessao.expira_em,
            "usuario": self._para_dicionario(sessao.usuario),
        }

    def revogar_sessao(self, token_hash: str) -> bool:
        sessao = self._sessao.scalar(
            select(Sessao).where(Sessao.token_hash == token_hash)
        )
        if sessao is None or sessao.revogada_em is not None:
            return False
        sessao.revogada_em = _agora()
        self._sessao.commit()
        return True

    def revogar_sessoes_usuario(self, usuario_id: int) -> None:
        self._revogar_sessoes(usuario_id)
        self._sessao.commit()

    def pode_tentar_login(self, chave: str) -> bool:
        comeco = _agora() - timedelta(seconds=JANELA_TENTATIVAS_SEGUNDOS)
        total = self._sessao.scalar(
            select(func.count())
            .select_from(TentativaLogin)
            .where(
                TentativaLogin.chave_hash == _hash_chave(chave),
                TentativaLogin.instante > comeco,
            )
        )
        return total < LIMITE_TENTATIVAS

    def bloquear_tentativas_login(self, chave: str) -> None:
        """Serializa a decisão e o registro de falhas entre processos."""
        self._sessao.execute(
            text("SELECT pg_advisory_xact_lock(CAST(:chave AS bigint))"),
            {"chave": _id_lock_tentativas(chave)},
        )

    def desbloquear_tentativas_login(self, chave: str) -> None:
        # O lock é transacional: liberar a transação também o libera. Métodos
        # de registro/limpeza já fazem commit; caminhos bloqueados ou com erro
        # precisam de rollback para não manter o lock até o fechamento tardio.
        if self._sessao.in_transaction():
            self._sessao.rollback()

    def registrar_falha_login(self, chave: str) -> None:
        agora = _agora()
        try:
            self._sessao.execute(
                delete(TentativaLogin).where(
                    TentativaLogin.instante
                    <= agora - timedelta(seconds=JANELA_TENTATIVAS_SEGUNDOS)
                )
            )
            self._sessao.add(
                TentativaLogin(
                    chave_hash=_hash_chave(chave),
                    instante=agora,
                )
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

    def limpar_falhas_login(self, chave: str) -> None:
        try:
            self._sessao.execute(
                delete(TentativaLogin).where(
                    TentativaLogin.chave_hash == _hash_chave(chave)
                )
            )
            self._sessao.commit()
        except Exception:
            self._sessao.rollback()
            raise

    def fechar(self) -> None:
        self._sessao.close()

    def _papel(self, codigo: str) -> Papel:
        papel = self._sessao.scalar(select(Papel).where(Papel.codigo == codigo))
        if papel is None:
            raise ValueError("Papel não encontrado.")
        return papel

    def _revogar_sessoes(self, usuario_id: int) -> None:
        sessoes = self._sessao.scalars(
            select(Sessao).where(
                Sessao.usuario_id == usuario_id,
                Sessao.revogada_em.is_(None),
            )
        ).all()
        for sessao in sessoes:
            sessao.revogada_em = _agora()

    @staticmethod
    def _para_dicionario(usuario: Usuario) -> dict:
        return {
            "id": usuario.id,
            "login": usuario.login,
            "senha_hash": usuario.senha_hash,
            "ativo": usuario.ativo,
            "deve_trocar_senha": bool(usuario.deve_trocar_senha),
            "papel": usuario.papel.codigo,
            "permissoes": {
                permissao.codigo for permissao in usuario.papel.permissoes
            },
        }
