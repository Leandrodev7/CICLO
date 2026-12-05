from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response

from app.api.deps import (
    exigir_referencia_gerenciar,
    exigir_referencia_ler,
    obter_repositorio_referencia,
)
from app.repositories.referencia_repository import (
    ReferenciaDuplicadaError,
    ReferenciaEmUsoError,
    ReferenciaJaAtivaError,
    ReferenciaJaInativaError,
    RepositorioReferencia,
)
from app.schemas.referencia import (
    EntidadeReferencia,
    HistoricoReferenciaResposta,
    ListaReferenciasResponse,
    MotivoRequest,
    ReferenciaAtualizacao,
    ReferenciaCriacao,
    ReferenciaResposta,
)
from app.services.autorizacao import (
    PERMISSAO_REFERENCIA_GERENCIAR,
    PERMISSAO_REFERENCIA_LER,
)
from app.api.deps import garantir_permissao

router = APIRouter(tags=["Referências"])

CAMPOS_RESPOSTA = tuple(ReferenciaResposta.model_fields)


def _erro(status: int, tipo: str, local: list[str], msg: str) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail=[{"type": tipo, "loc": local, "msg": msg}],
    )


def _erro_404(entidade: str, registro_id: int) -> HTTPException:
    return _erro(
        404,
        "not_found",
        ["path", "registro_id"],
        f"Registro de {entidade} não encontrado.",
    )


def _resposta(registro: dict) -> dict:
    return {campo: registro[campo] for campo in CAMPOS_RESPOSTA}


def _buscar_ou_404(
    repositorio: RepositorioReferencia, entidade: str, registro_id: int
) -> dict:
    registro = repositorio.buscar(entidade, registro_id)
    if registro is None:
        raise _erro_404(entidade, registro_id)
    return registro


@router.get("/{entidade}", response_model=ListaReferenciasResponse)
def listar_referencias(
    entidade: EntidadeReferencia = Path(...),
    nome: Optional[str] = None,
    incluir_inativos: bool = False,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_LER)

    return {
        "itens": [
            _resposta(item)
            for item in repositorio.listar(
                entidade, nome, incluir_inativos, limit, offset
            )
        ],
        "total": repositorio.contar(entidade, nome, incluir_inativos),
        "limit": limit,
        "offset": offset,
    }


@router.post("/{entidade}", status_code=201, response_model=ReferenciaResposta)
def criar_referencia(
    dados: ReferenciaCriacao,
    entidade: EntidadeReferencia = Path(...),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_GERENCIAR)

    try:
        registro = repositorio.criar(entidade, dados.nome, usuario_atual["id"])
    except ReferenciaDuplicadaError:
        raise _erro(
            409,
            "value_error",
            ["body", "nome"],
            "Já existe um registro com este nome.",
        )
    return _resposta(registro)


@router.get("/{entidade}/{registro_id}", response_model=ReferenciaResposta)
def buscar_referencia(
    entidade: EntidadeReferencia = Path(...),
    registro_id: int = Path(..., gt=0),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_LER)
    return _resposta(_buscar_ou_404(repositorio, entidade, registro_id))


@router.put("/{entidade}/{registro_id}", response_model=ReferenciaResposta)
def atualizar_referencia(
    dados: ReferenciaAtualizacao,
    entidade: EntidadeReferencia = Path(...),
    registro_id: int = Path(..., gt=0),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_GERENCIAR)
    _buscar_ou_404(repositorio, entidade, registro_id)

    try:
        registro = repositorio.atualizar(
            entidade, registro_id, dados.nome, usuario_atual["id"]
        )
    except ReferenciaDuplicadaError:
        raise _erro(
            409,
            "value_error",
            ["body", "nome"],
            "Já existe um registro com este nome.",
        )
    if registro is None:
        raise _erro_404(entidade, registro_id)
    return _resposta(registro)


@router.delete("/{entidade}/{registro_id}", status_code=204)
def desativar_referencia(
    dados: MotivoRequest,
    entidade: EntidadeReferencia = Path(...),
    registro_id: int = Path(..., gt=0),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_gerenciar),
) -> Response:
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_GERENCIAR)
    try:
        desativado = repositorio.desativar(
            entidade, registro_id, dados.motivo, usuario_atual["id"]
        )
    except ReferenciaJaInativaError:
        raise _erro(
            409,
            "conflict",
            ["path", "registro_id"],
            "Registro já está inativo.",
        )
    except ReferenciaEmUsoError:
        raise _erro(
            409,
            "conflict",
            ["path", "registro_id"],
            "Existem produtos ativos vinculados a este registro.",
        )

    if desativado is None:
        raise _erro_404(entidade, registro_id)
    return Response(status_code=204)


@router.post(
    "/{entidade}/{registro_id}/reativar", response_model=ReferenciaResposta
)
def reativar_referencia(
    entidade: EntidadeReferencia = Path(...),
    registro_id: int = Path(..., gt=0),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_GERENCIAR)
    try:
        registro = repositorio.reativar(
            entidade, registro_id, usuario_atual["id"]
        )
    except ReferenciaJaAtivaError:
        raise _erro(
            409,
            "conflict",
            ["path", "registro_id"],
            "Registro já está ativo.",
        )
    except ReferenciaDuplicadaError:
        raise _erro(
            409,
            "value_error",
            ["body", "nome"],
            "Já existe outro registro ativo com este nome.",
        )
    if registro is None:
        raise _erro_404(entidade, registro_id)
    return _resposta(registro)


@router.get(
    "/{entidade}/{registro_id}/historico",
    response_model=list[HistoricoReferenciaResposta],
)
def historico_referencia(
    entidade: EntidadeReferencia = Path(...),
    registro_id: int = Path(..., gt=0),
    repositorio: RepositorioReferencia = Depends(obter_repositorio_referencia),
    usuario_atual: dict = Depends(exigir_referencia_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_REFERENCIA_LER)
    _buscar_ou_404(repositorio, entidade, registro_id)
    return repositorio.historico(entidade, registro_id)
