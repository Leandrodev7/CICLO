from copy import deepcopy
from datetime import datetime, timezone
from threading import RLock
from typing import Optional, Protocol

from app.services.autorizacao import permissoes_do_papel
from app.services.seguranca import LimitadorTentativas


class UsuarioDuplicadoError(Exception):
    pass


class UltimoAdministradorAtivoError(Exception):
    pass


class RepositorioIdentidade(Protocol):
    def criar_usuario(
        self,
        login: str,
        senha_hash: str,
        papel: str,
        deve_trocar_senha: bool = False,
    ) -> dict:
        ...

    def buscar_usuario_por_login(self, login: str) -> Optional[dict]:
        ...

    def buscar_usuario_por_id(self, usuario_id: int) -> Optional[dict]:
        ...

    def listar_usuarios(self) -> list[dict]:
        ...

    def contar_administradores_ativos(self) -> int:
        ...

    def definir_ativo(self, usuario_id: int, ativo: bool) -> Optional[dict]:
        ...

    def alterar_papel(self, usuario_id: int, papel: str) -> Optional[dict]:
        ...

    def atualizar_usuario(
        self,
        usuario_id: int,
        ativo: Optional[bool] = None,
        papel: Optional[str] = None,
    ) -> Optional[dict]:
        ...

    def definir_senha(self, usuario_id: int, senha_hash: str) -> Optional[dict]:
        ...

    def criar_sessao(
        self, usuario_id: int, token_hash: str, expira_em
    ) -> dict:
        ...

    def buscar_sessao_valida(self, token_hash: str) -> Optional[dict]:
        ...

    def revogar_sessao(self, token_hash: str) -> bool:
        ...

    def revogar_sessoes_usuario(self, usuario_id: int) -> None:
        ...

    def pode_tentar_login(self, chave: str) -> bool:
        ...

    def bloquear_tentativas_login(self, chave: str) -> None:
        ...

    def desbloquear_tentativas_login(self, chave: str) -> None:
        ...

    def registrar_falha_login(self, chave: str) -> None:
        ...

    def limpar_falhas_login(self, chave: str) -> None:
        ...


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _como_datetime(valor) -> datetime:
    if isinstance(valor, datetime):
        return valor if valor.tzinfo else valor.replace(tzinfo=timezone.utc)
    return datetime.fromisoformat(str(valor).replace("Z", "+00:00"))


def _sessao_expirada(expira_em) -> bool:
    try:
        return _como_datetime(expira_em) <= _agora()
    except (TypeError, ValueError):
        return True


class RepositorioIdentidadeEmMemoria:
    def __init__(self):
        self._usuarios: dict[int, dict] = {}
        self._por_login: dict[str, dict] = {}
        self._sessoes: dict[str, dict] = {}
        self._proximo_id = 1
        self._trava = RLock()
        self._limitador = LimitadorTentativas()

    def criar_usuario(
        self,
        login: str,
        senha_hash: str,
        papel: str,
        deve_trocar_senha: bool = False,
    ) -> dict:
        with self._trava:
            login_normalizado = login.strip().casefold()
            if login_normalizado in self._por_login:
                raise UsuarioDuplicadoError(login_normalizado)

            registro = {
                "id": self._proximo_id,
                "login": login_normalizado,
                "senha_hash": senha_hash,
                "ativo": True,
                "deve_trocar_senha": deve_trocar_senha,
                "papel": papel,
                "permissoes": permissoes_do_papel(papel),
            }
            self._usuarios[self._proximo_id] = registro
            self._por_login[login_normalizado] = registro
            self._proximo_id += 1
            return deepcopy(registro)

    def buscar_usuario_por_login(self, login: str) -> Optional[dict]:
        registro = self._por_login.get(login.strip().casefold())
        return deepcopy(registro) if registro else None

    def buscar_usuario_por_id(self, usuario_id: int) -> Optional[dict]:
        registro = self._usuarios.get(usuario_id)
        return deepcopy(registro) if registro else None

    def listar_usuarios(self) -> list[dict]:
        return [
            deepcopy(registro)
            for registro in sorted(
                self._usuarios.values(), key=lambda item: item["id"]
            )
        ]

    def contar_administradores_ativos(self) -> int:
        return sum(
            1
            for registro in self._usuarios.values()
            if registro["ativo"] and registro["papel"] == "administrador"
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
        with self._trava:
            registro = self._usuarios.get(usuario_id)
            if registro is None:
                return None

            muda_papel = papel is not None and papel != registro["papel"]
            perde_admin = (
                registro["papel"] == "administrador"
                and registro["ativo"]
                and (
                    ativo is False
                    or (papel is not None and papel != "administrador")
                )
            )
            if perde_admin and self.contar_administradores_ativos() <= 1:
                raise UltimoAdministradorAtivoError()

            if ativo is not None:
                registro["ativo"] = ativo
            if papel is not None:
                registro["papel"] = papel
                registro["permissoes"] = permissoes_do_papel(papel)
            if ativo is False or muda_papel:
                self.revogar_sessoes_usuario(usuario_id)

            return deepcopy(registro)

    def definir_senha(self, usuario_id: int, senha_hash: str) -> Optional[dict]:
        with self._trava:
            registro = self._usuarios.get(usuario_id)
            if registro is None:
                return None
            registro["senha_hash"] = senha_hash
            registro["deve_trocar_senha"] = False
            self.revogar_sessoes_usuario(usuario_id)
            return deepcopy(registro)

    def criar_sessao(self, usuario_id: int, token_hash: str, expira_em) -> dict:
        with self._trava:
            sessao = {
                "id": len(self._sessoes) + 1,
                "usuario_id": usuario_id,
                "token_hash": token_hash,
                "expira_em": expira_em,
                "revogada_em": None,
            }
            self._sessoes[token_hash] = sessao
            return deepcopy(sessao)

    def buscar_sessao_valida(self, token_hash: str) -> Optional[dict]:
        sessao = self._sessoes.get(token_hash)
        if sessao is None or sessao["revogada_em"] is not None:
            return None
        if _sessao_expirada(sessao["expira_em"]):
            return None

        usuario = self._usuarios.get(sessao["usuario_id"])
        if usuario is None or not usuario["ativo"]:
            return None

        return {
            "id": sessao["id"],
            "token_hash": sessao["token_hash"],
            "expira_em": sessao["expira_em"],
            "usuario": deepcopy(usuario),
        }

    def revogar_sessao(self, token_hash: str) -> bool:
        with self._trava:
            sessao = self._sessoes.get(token_hash)
            if sessao is None or sessao["revogada_em"] is not None:
                return False
            sessao["revogada_em"] = _agora()
            return True

    def revogar_sessoes_usuario(self, usuario_id: int) -> None:
        with self._trava:
            for sessao in self._sessoes.values():
                if (
                    sessao["usuario_id"] == usuario_id
                    and sessao["revogada_em"] is None
                ):
                    sessao["revogada_em"] = _agora()

    def pode_tentar_login(self, chave: str) -> bool:
        return self._limitador.pode_tentar(chave)

    def bloquear_tentativas_login(self, chave: str) -> None:
        self._trava.acquire()

    def desbloquear_tentativas_login(self, chave: str) -> None:
        self._trava.release()

    def registrar_falha_login(self, chave: str) -> None:
        self._limitador.registrar_falha(chave)

    def limpar_falhas_login(self, chave: str) -> None:
        self._limitador.reiniciar(chave)
