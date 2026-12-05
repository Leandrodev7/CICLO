import hashlib
import secrets
import threading
import time

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from argon2.low_level import Type


_HASHEDOR = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)
_HASH_FALSO = None
_HASH_FALSO_LOCK = threading.Lock()

TEMPO_EXPIRACAO_SEGUNDOS = 1800
LIMITE_TENTATIVAS = 5
JANELA_TENTATIVAS_SEGUNDOS = 900
LIMITE_CHAVES_TENTATIVAS = 10_000


def hash_senha(senha: str) -> str:
    if not senha:
        raise ValueError("Senha não pode ser vazia.")
    return _HASHEDOR.hash(senha)


def verificar_senha(hash_armazenado: str, senha: str) -> bool:
    try:
        return _HASHEDOR.verify(hash_armazenado, senha)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def hash_senha_falsa() -> str:
    global _HASH_FALSO

    if _HASH_FALSO is None:
        with _HASH_FALSO_LOCK:
            if _HASH_FALSO is None:
                _HASH_FALSO = hash_senha(secrets.token_urlsafe(32))
    return _HASH_FALSO


def gerar_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class LimitadorTentativas:
    def __init__(
        self,
        limite: int = LIMITE_TENTATIVAS,
        janela_segundos: int = JANELA_TENTATIVAS_SEGUNDOS,
        limite_chaves: int = LIMITE_CHAVES_TENTATIVAS,
    ) -> None:
        self.limite = limite
        self.janela_segundos = janela_segundos
        self.limite_chaves = max(1, int(limite_chaves))
        self._tentativas: dict[str, list[float]] = {}
        self._trava = threading.Lock()

    def _podar(self, agora: float) -> None:
        if len(self._tentativas) < self.limite_chaves:
            return

        comeco = agora - self.janela_segundos
        expiradas = [
            chave
            for chave, instantes in self._tentativas.items()
            if not any(instante > comeco for instante in instantes)
        ]
        for chave in expiradas:
            self._tentativas.pop(chave, None)

        excedente = len(self._tentativas) - (self.limite_chaves * 3 // 4)
        if excedente > 0:
            for chave in list(self._tentativas)[:excedente]:
                self._tentativas.pop(chave, None)

    def pode_tentar(self, chave: str) -> bool:
        agora = time.monotonic()
        comeco = agora - self.janela_segundos

        with self._trava:
            self._podar(agora)
            recentes = [
                instante
                for instante in self._tentativas.get(chave, [])
                if instante > comeco
            ]
            if recentes:
                self._tentativas[chave] = recentes
            else:
                self._tentativas.pop(chave, None)
            return len(recentes) < self.limite

    def registrar_falha(self, chave: str) -> None:
        agora = time.monotonic()
        comeco = agora - self.janela_segundos

        with self._trava:
            self._podar(agora)
            recentes = [
                instante
                for instante in self._tentativas.get(chave, [])
                if instante > comeco
            ]
            recentes.append(agora)
            self._tentativas[chave] = recentes

    def reiniciar(self, chave: str | None = None) -> None:
        with self._trava:
            if chave is None:
                self._tentativas.clear()
            else:
                self._tentativas.pop(chave, None)
