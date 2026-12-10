import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.seguranca import hash_senha


def normalizar_login(valor: str) -> str:
    permitido = set("abcdefghijklmnopqrstuvwxyz0123456789_.-")
    normalizado = valor.strip().casefold()
    if not normalizado or not set(normalizado) <= permitido:
        raise ValueError("Login deve conter apenas letras, números, _, . ou -.")
    return normalizado


def normalizar_identificador_login(valor: str) -> str:
    normalizado = valor.strip().casefold()
    try:
        return normalizar_login(normalizado)
    except ValueError:
        pass

    partes = normalizado.split("@")
    if len(partes) == 2:
        local, dominio = partes
        rotulos = dominio.split(".")
        local_valido = (
            1 <= len(local) <= 64
            and not local.startswith(".")
            and not local.endswith(".")
            and ".." not in local
            and re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+", local)
        )
        dominio_valido = (
            len(dominio) <= 253
            and len(rotulos) >= 2
            and all(
                1 <= len(rotulo) <= 63
                and re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", rotulo)
                for rotulo in rotulos
            )
        )
        if len(normalizado) <= 254 and local_valido and dominio_valido:
            return normalizado

    raise ValueError(
        "Informe um e-mail válido ou um nome de usuário válido."
    )


def validar_senha_forte(valor: str) -> str:
    if not any(caracter.isalpha() for caracter in valor):
        raise ValueError("Senha deve conter letras.")
    if not any(caracter.isdigit() for caracter in valor):
        raise ValueError("Senha deve conter números.")
    if not any(not caracter.isalnum() for caracter in valor):
        raise ValueError("Senha deve conter caractere especial.")
    return valor


class LoginRequest(BaseModel):
    login: str = Field(min_length=3, max_length=254)
    senha: str = Field(min_length=1, max_length=128)

    model_config = ConfigDict(extra="forbid")

    @field_validator("login")
    @classmethod
    def validar_login(cls, valor: str) -> str:
        return normalizar_identificador_login(valor)


class CriarUsuarioRequest(BaseModel):
    login: str = Field(min_length=3, max_length=80)
    senha: str = Field(min_length=8, max_length=128)
    papel: Literal["administrador", "operador"]

    model_config = ConfigDict(extra="forbid")

    @field_validator("login")
    @classmethod
    def validar_login(cls, valor: str) -> str:
        return normalizar_login(valor)

    @field_validator("senha")
    @classmethod
    def validar_senha(cls, valor: str) -> str:
        return validar_senha_forte(valor)

    def senha_hash(self) -> str:
        return hash_senha(self.senha)


class CriarAdministradorRequest(BaseModel):
    """Validação exclusiva do bootstrap local do primeiro administrador."""

    login: str = Field(min_length=3, max_length=80)
    senha: str = Field(min_length=8, max_length=128)

    model_config = ConfigDict(extra="forbid")

    @field_validator("login")
    @classmethod
    def validar_login(cls, valor: str) -> str:
        return normalizar_identificador_login(valor)

    @field_validator("senha")
    @classmethod
    def validar_senha(cls, valor: str) -> str:
        return validar_senha_forte(valor)


class AtualizarUsuarioRequest(BaseModel):
    ativo: Optional[bool] = None
    papel: Optional[Literal["administrador", "operador"]] = None

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def exige_ao_menos_um_campo(self):
        if self.ativo is None and self.papel is None:
            raise ValueError("Informe ativo ou papel.")
        return self


class TrocarSenhaRequest(BaseModel):
    senha_atual: str = Field(min_length=1, max_length=128)
    nova_senha: str = Field(min_length=8, max_length=128)

    model_config = ConfigDict(extra="forbid")

    @field_validator("nova_senha")
    @classmethod
    def validar_nova_senha(cls, valor: str) -> str:
        return validar_senha_forte(valor)

    def senha_hash(self) -> str:
        return hash_senha(self.nova_senha)


class TokenResponse(BaseModel):
    token: str
    tipo: str
    expira_em: str
    deve_trocar_senha: bool = False


class UsuarioResposta(BaseModel):
    id: int
    login: str
    ativo: bool
    papel: str
    permissoes: list[str]
    deve_trocar_senha: bool = False
