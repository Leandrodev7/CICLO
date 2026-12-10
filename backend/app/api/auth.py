from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.api.deps import (
    obter_repositorio_identidade,
    obter_sessao_atual,
    obter_usuario_atual,
)
from app.schemas.identidade import (
    LoginRequest,
    TokenResponse,
    TrocarSenhaRequest,
    UsuarioResposta,
)
from app.services import seguranca

router = APIRouter(prefix="/auth", tags=["Autenticação"])

_MENSAGEM_CREDENCIAIS = "Credenciais inválidas."
_MENSAGEM_LIMITE = "Muitas tentativas. Tente novamente mais tarde."


def _erro_401() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail=[{
            "type": "authentication_error",
            "loc": ["body"],
            "msg": _MENSAGEM_CREDENCIAIS,
        }],
        headers={"WWW-Authenticate": "Bearer"},
    )


def _erro_429() -> HTTPException:
    return HTTPException(
        status_code=429,
        detail=[{
            "type": "rate_limit_error",
            "loc": ["body"],
            "msg": _MENSAGEM_LIMITE,
        }],
    )


def _erro_400(tipo: str, msg: str) -> HTTPException:
    return HTTPException(
        status_code=400,
        detail=[{"type": tipo, "loc": ["body"], "msg": msg}],
    )


@router.post("/login", response_model=TokenResponse)
def entrar(
    dados: LoginRequest,
    request: Request,
    repositorio=Depends(obter_repositorio_identidade),
):
    origem = request.client.host if request.client else "local"
    chave = f"{dados.login}|{origem}"
    repositorio.bloquear_tentativas_login(chave)
    try:
        if not repositorio.pode_tentar_login(chave):
            raise _erro_429()

        usuario = repositorio.buscar_usuario_por_login(dados.login)
        hash_verificado = (
            usuario["senha_hash"] if usuario else seguranca.hash_senha_falsa()
        )
        senha_valida = seguranca.verificar_senha(hash_verificado, dados.senha)

        if usuario is None or not usuario["ativo"] or not senha_valida:
            repositorio.registrar_falha_login(chave)
            raise _erro_401()

        repositorio.limpar_falhas_login(chave)

        token = seguranca.gerar_token()
        expira_em = datetime.now(timezone.utc) + timedelta(
            seconds=seguranca.TEMPO_EXPIRACAO_SEGUNDOS
        )
        repositorio.criar_sessao(
            usuario["id"], seguranca.hash_token(token), expira_em
        )

        return {
            "token": token,
            "tipo": "Bearer",
            "expira_em": expira_em.isoformat(),
            "deve_trocar_senha": bool(
                usuario.get("deve_trocar_senha", False)
            ),
        }
    finally:
        repositorio.desbloquear_tentativas_login(chave)


@router.post("/trocar-senha", response_model=TokenResponse)
def trocar_senha(
    dados: TrocarSenhaRequest,
    sessao: dict = Depends(obter_sessao_atual),
    repositorio=Depends(obter_repositorio_identidade),
):
    usuario = sessao["usuario"]
    if not seguranca.verificar_senha(usuario["senha_hash"], dados.senha_atual):
        raise _erro_400("invalid_password", "Senha atual inválida.")

    if seguranca.verificar_senha(usuario["senha_hash"], dados.nova_senha):
        raise _erro_400(
            "same_password",
            "A nova senha deve ser diferente da atual.",
        )

    repositorio.definir_senha(usuario["id"], dados.senha_hash())

    token = seguranca.gerar_token()
    expira_em = datetime.now(timezone.utc) + timedelta(
        seconds=seguranca.TEMPO_EXPIRACAO_SEGUNDOS
    )
    repositorio.criar_sessao(
        usuario["id"], seguranca.hash_token(token), expira_em
    )

    return {
        "token": token,
        "tipo": "Bearer",
        "expira_em": expira_em.isoformat(),
        "deve_trocar_senha": False,
    }


@router.post("/logout", status_code=204)
def sair(
    sessao: dict = Depends(obter_sessao_atual),
    repositorio=Depends(obter_repositorio_identidade),
) -> Response:
    repositorio.revogar_sessao(sessao["token_hash"])
    return Response(status_code=204)


@router.get("/me", response_model=UsuarioResposta)
def usuario_atual(usuario: dict = Depends(obter_usuario_atual)) -> dict:
    return {
        "id": usuario["id"],
        "login": usuario["login"],
        "ativo": usuario["ativo"],
        "papel": usuario["papel"],
        "permissoes": sorted(usuario["permissoes"]),
        "deve_trocar_senha": bool(usuario.get("deve_trocar_senha", False)),
    }
