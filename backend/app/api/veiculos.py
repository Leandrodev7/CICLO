from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response

from app.api.deps import (
    exigir_compatibilidade_confirmar,
    exigir_compatibilidade_ler,
    exigir_compatibilidade_revogar,
    exigir_veiculo_gerenciar,
    exigir_veiculo_ler,
    garantir_permissao,
    obter_repositorio_veiculo,
)
from app.repositories.veiculo_repository import (
    CompatibilidadeDuplicadaError,
    CompatibilidadeJaInativaError,
    ProdutoInativoError,
    ProdutoNaoEncontradoError,
    RepositorioVeiculo,
    VeiculoDuplicadoError,
    VeiculoInativoError,
    VeiculoJaAtivoError,
    VeiculoJaInativoError,
    VeiculoNaoEncontradoError,
)
from app.schemas.referencia import MotivoRequest
from app.schemas.veiculo import (
    CompatibilidadeCriacao,
    CompatibilidadeResposta,
    HistoricoCompatibilidadeResposta,
    HistoricoVeiculoResposta,
    ListaCompatibilidadesResponse,
    ListaVeiculosResponse,
    VeiculoAtualizacao,
    VeiculoCriacao,
    VeiculoResposta,
)
from app.services.autorizacao import (
    PERMISSAO_COMPATIBILIDADE_CONFIRMAR,
    PERMISSAO_COMPATIBILIDADE_LER,
    PERMISSAO_COMPATIBILIDADE_REVOGAR,
    PERMISSAO_VEICULO_GERENCIAR,
    PERMISSAO_VEICULO_LER,
)

router = APIRouter(prefix="/veiculos", tags=["Veículos"])
compat_router = APIRouter(prefix="/compatibilidade", tags=["Compatibilidade"])

CAMPOS_VEICULO = tuple(VeiculoResposta.model_fields)
CAMPOS_COMPAT = tuple(CompatibilidadeResposta.model_fields)


def _erro(status: int, tipo: str, local: list[str], msg: str) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail=[{"type": tipo, "loc": local, "msg": msg}],
    )


def _veiculo_404() -> HTTPException:
    return _erro(
        404, "not_found", ["path", "veiculo_id"], "Veículo não encontrado."
    )


def _resposta_veiculo(registro: dict) -> dict:
    return {campo: registro[campo] for campo in CAMPOS_VEICULO}


def _resposta_compat(registro: dict) -> dict:
    return {campo: registro[campo] for campo in CAMPOS_COMPAT}


@router.get("/", response_model=ListaVeiculosResponse)
def listar_veiculos(
    marca: Optional[str] = None,
    modelo: Optional[str] = None,
    incluir_inativos: bool = False,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_LER)
    return {
        "itens": [
            _resposta_veiculo(item)
            for item in repositorio.listar_veiculos(
                marca, modelo, incluir_inativos, limit, offset
            )
        ],
        "total": repositorio.contar_veiculos(
            marca, modelo, incluir_inativos
        ),
        "limit": limit,
        "offset": offset,
    }


@router.post("/", status_code=201, response_model=VeiculoResposta)
def criar_veiculo(
    dados: VeiculoCriacao,
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_GERENCIAR)
    try:
        registro = repositorio.criar_veiculo(
            dados.model_dump(), usuario_atual["id"]
        )
    except VeiculoDuplicadoError:
        raise _erro(
            409,
            "value_error",
            ["body"],
            "Já existe um veículo com esta identificação e faixa de anos.",
        )
    return _resposta_veiculo(registro)


@router.get("/{veiculo_id}", response_model=VeiculoResposta)
def buscar_veiculo(
    veiculo_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_LER)
    registro = repositorio.buscar_veiculo(veiculo_id)
    if registro is None:
        raise _veiculo_404()
    return _resposta_veiculo(registro)


@router.put("/{veiculo_id}", response_model=VeiculoResposta)
def atualizar_veiculo(
    dados: VeiculoAtualizacao,
    veiculo_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_GERENCIAR)
    if repositorio.buscar_veiculo(veiculo_id) is None:
        raise _veiculo_404()

    try:
        registro = repositorio.atualizar_veiculo(
            veiculo_id, dados.model_dump(), usuario_atual["id"]
        )
    except VeiculoDuplicadoError:
        raise _erro(
            409,
            "value_error",
            ["body"],
            "Já existe um veículo com esta identificação e faixa de anos.",
        )
    if registro is None:
        raise _veiculo_404()
    return _resposta_veiculo(registro)


@router.delete("/{veiculo_id}", status_code=204)
def desativar_veiculo(
    dados: MotivoRequest,
    veiculo_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_gerenciar),
) -> Response:
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_GERENCIAR)
    try:
        desativado = repositorio.desativar_veiculo(
            veiculo_id, dados.motivo, usuario_atual["id"]
        )
    except VeiculoJaInativoError:
        raise _erro(
            409, "conflict", ["path", "veiculo_id"], "Veículo já está inativo."
        )
    if desativado is None:
        raise _veiculo_404()
    return Response(status_code=204)


@router.post("/{veiculo_id}/reativar", response_model=VeiculoResposta)
def reativar_veiculo(
    veiculo_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_GERENCIAR)
    try:
        reativado = repositorio.reativar_veiculo(
            veiculo_id, usuario_atual["id"]
        )
    except VeiculoJaAtivoError:
        raise _erro(
            409, "conflict", ["path", "veiculo_id"], "Veículo já está ativo."
        )
    if reativado is None:
        raise _veiculo_404()
    return _resposta_veiculo(reativado)


@router.get(
    "/{veiculo_id}/historico",
    response_model=list[HistoricoVeiculoResposta],
)
def historico_veiculo(
    veiculo_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_veiculo_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_VEICULO_LER)
    if repositorio.buscar_veiculo(veiculo_id) is None:
        raise _veiculo_404()
    return repositorio.historico_veiculo(veiculo_id)


@compat_router.get(
    "/produtos/{produto_id}", response_model=ListaCompatibilidadesResponse
)
def listar_compatibilidades_produto(
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_compatibilidade_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_COMPATIBILIDADE_LER)
    itens = repositorio.listar_compatibilidades_produto(produto_id)
    if itens is None:
        raise _erro(
            404,
            "not_found",
            ["path", "produto_id"],
            "Produto não encontrado.",
        )
    return {"itens": [_resposta_compat(item) for item in itens]}


@compat_router.post(
    "/produtos/{produto_id}/veiculos/{veiculo_id}",
    status_code=201,
    response_model=CompatibilidadeResposta,
)
def confirmar_compatibilidade(
    dados: CompatibilidadeCriacao,
    produto_id: int = Path(..., gt=0),
    veiculo_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_compatibilidade_confirmar),
):
    garantir_permissao(usuario_atual, PERMISSAO_COMPATIBILIDADE_CONFIRMAR)
    try:
        registro = repositorio.confirmar_compatibilidade(
            produto_id, veiculo_id, dados.model_dump(), usuario_atual["id"]
        )
    except ProdutoNaoEncontradoError:
        raise _erro(
            404, "not_found", ["path", "produto_id"], "Produto não encontrado."
        )
    except ProdutoInativoError:
        raise _erro(
            422,
            "value_error",
            ["path", "produto_id"],
            "Produto inativo não aceita nova compatibilidade.",
        )
    except VeiculoNaoEncontradoError:
        raise _veiculo_404()
    except VeiculoInativoError:
        raise _erro(
            422,
            "value_error",
            ["path", "veiculo_id"],
            "Veículo inativo não aceita nova compatibilidade.",
        )
    except CompatibilidadeDuplicadaError:
        raise _erro(
            409,
            "conflict",
            ["path"],
            "Já existe vínculo ativo entre este produto e este veículo.",
        )
    return _resposta_compat(registro)


@compat_router.post(
    "/{compatibilidade_id}/desativar",
    response_model=CompatibilidadeResposta,
)
def desativar_compatibilidade(
    dados: MotivoRequest,
    compatibilidade_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_compatibilidade_revogar),
):
    garantir_permissao(usuario_atual, PERMISSAO_COMPATIBILIDADE_REVOGAR)
    try:
        desativada = repositorio.desativar_compatibilidade(
            compatibilidade_id, dados.motivo, usuario_atual["id"]
        )
    except CompatibilidadeJaInativaError:
        raise _erro(
            409,
            "conflict",
            ["path", "compatibilidade_id"],
            "Compatibilidade já está inativa.",
        )
    if desativada is None:
        raise _erro(
            404,
            "not_found",
            ["path", "compatibilidade_id"],
            "Compatibilidade não encontrada.",
        )
    return _resposta_compat(desativada)


@compat_router.get(
    "/{compatibilidade_id}/historico",
    response_model=list[HistoricoCompatibilidadeResposta],
)
def historico_compatibilidade(
    compatibilidade_id: int = Path(..., gt=0),
    repositorio: RepositorioVeiculo = Depends(obter_repositorio_veiculo),
    usuario_atual: dict = Depends(exigir_compatibilidade_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_COMPATIBILIDADE_LER)
    if repositorio.buscar_compatibilidade(compatibilidade_id) is None:
        raise _erro(
            404,
            "not_found",
            ["path", "compatibilidade_id"],
            "Compatibilidade não encontrada.",
        )
    return repositorio.historico_compatibilidade(compatibilidade_id)
