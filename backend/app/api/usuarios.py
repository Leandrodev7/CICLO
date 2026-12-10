from fastapi import APIRouter, Depends, HTTPException, Path

from app.api.deps import (
    exigir_usuario_gerenciar,
    garantir_permissao,
    obter_repositorio_identidade,
)
from app.repositories.identidade_repository import UsuarioDuplicadoError
from app.schemas.identidade import (
    AtualizarUsuarioRequest,
    CriarUsuarioRequest,
    UsuarioResposta,
)
from app.services.autorizacao import PERMISSAO_USUARIO_GERENCIAR
from app.services.identidade_service import (
    OperacaoNaoAutorizadaError,
    UltimoAdministradorError,
    UsuarioNaoEncontradoError,
    alterar_usuario,
    criar_usuario,
)

router = APIRouter(prefix="/usuarios", tags=["Usuários"])


def _resposta(usuario: dict) -> dict:
    return {
        "id": usuario["id"],
        "login": usuario["login"],
        "ativo": usuario["ativo"],
        "papel": usuario["papel"],
        "permissoes": sorted(usuario["permissoes"]),
        "deve_trocar_senha": bool(
            usuario.get("deve_trocar_senha", False)
        ),
    }


def _erro(status: int, tipo: str, local: list[str], msg: str) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail=[{"type": tipo, "loc": local, "msg": msg}],
    )


@router.post("/", response_model=UsuarioResposta, status_code=201)
def cadastrar_usuario(
    dados: CriarUsuarioRequest,
    usuario_atual: dict = Depends(exigir_usuario_gerenciar),
    repositorio=Depends(obter_repositorio_identidade),
) -> dict:
    garantir_permissao(usuario_atual, PERMISSAO_USUARIO_GERENCIAR)

    try:
        criado = criar_usuario(repositorio, dados, usuario_atual)
    except UsuarioDuplicadoError:
        raise _erro(409, "conflict", ["body", "login"], "Usuário já existe.")
    except OperacaoNaoAutorizadaError:
        raise _erro(403, "authorization_error", ["body"], "Acesso negado.")

    return _resposta(criado)


@router.get("/", response_model=list[UsuarioResposta])
def listar_usuarios(
    usuario_atual: dict = Depends(exigir_usuario_gerenciar),
    repositorio=Depends(obter_repositorio_identidade),
) -> list[dict]:
    garantir_permissao(usuario_atual, PERMISSAO_USUARIO_GERENCIAR)
    return [_resposta(item) for item in repositorio.listar_usuarios()]


@router.get("/{usuario_id}", response_model=UsuarioResposta)
def buscar_usuario(
    usuario_id: int = Path(..., gt=0),
    usuario_atual: dict = Depends(exigir_usuario_gerenciar),
    repositorio=Depends(obter_repositorio_identidade),
) -> dict:
    garantir_permissao(usuario_atual, PERMISSAO_USUARIO_GERENCIAR)
    usuario = repositorio.buscar_usuario_por_id(usuario_id)
    if usuario is None:
        raise _erro(404, "not_found", ["path", "usuario_id"], "Usuário não encontrado.")
    return _resposta(usuario)


@router.patch("/{usuario_id}", response_model=UsuarioResposta)
def atualizar_usuario(
    dados: AtualizarUsuarioRequest,
    usuario_id: int = Path(..., gt=0),
    usuario_atual: dict = Depends(exigir_usuario_gerenciar),
    repositorio=Depends(obter_repositorio_identidade),
) -> dict:
    garantir_permissao(usuario_atual, PERMISSAO_USUARIO_GERENCIAR)

    try:
        atualizado = alterar_usuario(
            repositorio, usuario_id, dados, usuario_atual
        )
    except UsuarioNaoEncontradoError:
        raise _erro(404, "not_found", ["path", "usuario_id"], "Usuário não encontrado.")
    except OperacaoNaoAutorizadaError:
        raise _erro(403, "authorization_error", ["body"], "Acesso negado.")
    except UltimoAdministradorError:
        raise _erro(
            409,
            "conflict",
            ["body"],
            "Não é possível remover o último administrador ativo.",
        )

    return _resposta(atualizado)
