from app.repositories.identidade_repository import (
    RepositorioIdentidade,
    UltimoAdministradorAtivoError,
    UsuarioDuplicadoError,
)
from app.schemas.identidade import AtualizarUsuarioRequest, CriarUsuarioRequest
from app.services.autorizacao import (
    PERMISSAO_USUARIO_GERENCIAR,
)


class UsuarioNaoEncontradoError(Exception):
    pass


class UltimoAdministradorError(Exception):
    pass


class OperacaoNaoAutorizadaError(Exception):
    pass


def _exigir_autoridade(usuario_atual: dict) -> None:
    if PERMISSAO_USUARIO_GERENCIAR not in usuario_atual.get("permissoes", set()):
        raise OperacaoNaoAutorizadaError()


def criar_usuario(
    repositorio: RepositorioIdentidade,
    dados: CriarUsuarioRequest,
    usuario_atual: dict,
) -> dict:
    _exigir_autoridade(usuario_atual)
    return repositorio.criar_usuario(
        dados.login,
        dados.senha_hash(),
        dados.papel,
        deve_trocar_senha=True,
    )


def alterar_usuario(
    repositorio: RepositorioIdentidade,
    usuario_id: int,
    dados: AtualizarUsuarioRequest,
    usuario_atual: dict,
) -> dict:
    _exigir_autoridade(usuario_atual)

    alvo = repositorio.buscar_usuario_por_id(usuario_id)
    if alvo is None:
        raise UsuarioNaoEncontradoError()

    if (
        usuario_id == usuario_atual["id"]
        and dados.papel is not None
        and dados.papel != alvo["papel"]
    ):
        raise OperacaoNaoAutorizadaError()

    try:
        atualizado = repositorio.atualizar_usuario(
            usuario_id, ativo=dados.ativo, papel=dados.papel
        )
    except UltimoAdministradorAtivoError:
        raise UltimoAdministradorError()

    if atualizado is None:
        raise UsuarioNaoEncontradoError()
    return atualizado


__all__ = [
    "OperacaoNaoAutorizadaError",
    "UltimoAdministradorError",
    "UsuarioDuplicadoError",
    "UsuarioNaoEncontradoError",
    "alterar_usuario",
    "criar_usuario",
]
