from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response

from app.api.deps import (
    exigir_orcamento_gerenciar,
    exigir_orcamento_ler,
    garantir_permissao,
    obter_repositorio_orcamento,
)
from app.repositories.orcamento_repository import (
    FiltrosOrcamento,
    MotivoRevisaoObrigatorioError,
    OrcamentoImutavelError,
    OrcamentoJaCanceladoError,
    ProdutoInvalidoError,
    RepositorioOrcamento,
    StatusInvalidoError,
    TransicaoStatusInvalidaError,
)
from app.schemas.orcamento import (
    HistoricoOrcamentoResposta,
    ListaOrcamentosResponse,
    OrcamentoAtualizacao,
    OrcamentoCriacao,
    OrcamentoResposta,
    OrcamentoStatusAtualizacao,
    StatusOrcamento,
    VersaoOrcamentoDetalheResposta,
    VersaoOrcamentoResposta,
)
from app.schemas.referencia import MotivoRequest
from app.services.autorizacao import (
    PERMISSAO_ORCAMENTO_GERENCIAR,
    PERMISSAO_ORCAMENTO_LER,
)

router = APIRouter(prefix="/orcamentos", tags=["Orçamentos"])


def _erro(status: int, tipo: str, local: list, msg: str) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail=[{"type": tipo, "loc": local, "msg": msg}],
    )


def _erro_404() -> HTTPException:
    return _erro(
        404, "not_found", ["path", "orcamento_id"], "Orçamento não encontrado."
    )


def _erro_produto(erro: ProdutoInvalidoError) -> HTTPException:
    return _erro(
        422,
        "value_error",
        ["body", "itens", erro.indice, "produto_id"],
        "Produto inexistente ou inativo.",
    )


@router.get("/", response_model=ListaOrcamentosResponse)
def listar_orcamentos(
    status: Optional[StatusOrcamento] = None,
    cliente_nome: Optional[str] = None,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_LER)

    filtros = FiltrosOrcamento(
        status=status,
        cliente_nome=cliente_nome,
        limit=limit,
        offset=offset,
    )
    return {
        "itens": repositorio.listar(filtros),
        "total": repositorio.contar(filtros),
        "limit": limit,
        "offset": offset,
    }


@router.post("/", status_code=201, response_model=OrcamentoResposta)
def criar_orcamento(
    dados: OrcamentoCriacao,
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_GERENCIAR)

    try:
        return repositorio.criar(
            dados.model_dump(), usuario_atual["id"]
        )
    except StatusInvalidoError:
        raise _erro(
            422,
            "value_error",
            ["body", "status"],
            "Na criação, o status permitido é apenas 'rascunho'.",
        )
    except ProdutoInvalidoError as erro:
        raise _erro_produto(erro)


@router.get("/{orcamento_id}", response_model=OrcamentoResposta)
def buscar_orcamento(
    orcamento_id: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_LER)

    registro = repositorio.buscar(orcamento_id)
    if registro is None:
        raise _erro_404()
    return registro


@router.put("/{orcamento_id}", response_model=OrcamentoResposta)
def atualizar_orcamento(
    dados: OrcamentoAtualizacao,
    orcamento_id: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_GERENCIAR)

    try:
        registro = repositorio.atualizar(
            orcamento_id,
            dados.model_dump(),
            dados.motivo_revisao,
            usuario_atual["id"],
        )
    except OrcamentoImutavelError:
        raise _erro(
            409,
            "conflict",
            ["path", "orcamento_id"],
            "Orçamento aprovado ou cancelado não pode ser editado.",
        )
    except TransicaoStatusInvalidaError:
        raise _erro(
            422,
            "value_error",
            ["body", "status"],
            "Alteração direta de status não é permitida; use a transição de status.",
        )
    except MotivoRevisaoObrigatorioError:
        raise _erro(
            422,
            "value_error",
            ["body", "motivo_revisao"],
            "Orçamento enviado exige motivo de revisão.",
        )
    except ProdutoInvalidoError as erro:
        raise _erro_produto(erro)

    if registro is None:
        raise _erro_404()
    return registro


@router.patch("/{orcamento_id}/status", response_model=OrcamentoResposta)
def alterar_status_orcamento(
    dados: OrcamentoStatusAtualizacao,
    orcamento_id: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_gerenciar),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_GERENCIAR)

    try:
        registro = repositorio.alterar_status(
            orcamento_id,
            dados.status,
            dados.motivo,
            usuario_atual["id"],
        )
    except OrcamentoImutavelError:
        raise _erro(
            409,
            "conflict",
            ["path", "orcamento_id"],
            "Orçamento aprovado ou cancelado não pode ser alterado.",
        )
    except OrcamentoJaCanceladoError:
        raise _erro(
            409,
            "conflict",
            ["path", "orcamento_id"],
            "Orçamento já está cancelado.",
        )
    except TransicaoStatusInvalidaError:
        raise _erro(
            409,
            "conflict",
            ["body", "status"],
            "Transição de status inválida.",
        )
    except MotivoRevisaoObrigatorioError:
        raise _erro(
            422,
            "value_error",
            ["body", "motivo"],
            "A devolução para rascunho exige justificativa.",
        )

    if registro is None:
        raise _erro_404()
    return registro


@router.delete("/{orcamento_id}", status_code=204)
def cancelar_orcamento(
    dados: MotivoRequest,
    orcamento_id: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_gerenciar),
) -> Response:
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_GERENCIAR)

    try:
        registro = repositorio.cancelar(
            orcamento_id, dados.motivo, usuario_atual["id"]
        )
    except OrcamentoImutavelError:
        raise _erro(
            409,
            "conflict",
            ["path", "orcamento_id"],
            "Orçamento aprovado ou cancelado não pode ser alterado.",
        )
    except OrcamentoJaCanceladoError:
        raise _erro(
            409,
            "conflict",
            ["path", "orcamento_id"],
            "Orçamento já está cancelado.",
        )

    if registro is None:
        raise _erro_404()
    return Response(status_code=204)


@router.get(
    "/{orcamento_id}/historico",
    response_model=list[HistoricoOrcamentoResposta],
)
def historico_orcamento(
    orcamento_id: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_LER)

    if repositorio.buscar(orcamento_id) is None:
        raise _erro_404()
    return repositorio.historico(orcamento_id)


@router.get(
    "/{orcamento_id}/versoes",
    response_model=list[VersaoOrcamentoResposta],
)
def listar_versoes_orcamento(
    orcamento_id: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_LER)

    if repositorio.buscar(orcamento_id) is None:
        raise _erro_404()
    return repositorio.versoes(orcamento_id)


@router.get(
    "/{orcamento_id}/versoes/{versao}",
    response_model=VersaoOrcamentoDetalheResposta,
)
def buscar_versao_orcamento(
    orcamento_id: int = Path(..., gt=0),
    versao: int = Path(..., gt=0),
    repositorio: RepositorioOrcamento = Depends(obter_repositorio_orcamento),
    usuario_atual: dict = Depends(exigir_orcamento_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ORCAMENTO_LER)

    if repositorio.buscar(orcamento_id) is None:
        raise _erro_404()
    registro = repositorio.buscar_versao(orcamento_id, versao)
    if registro is None:
        raise _erro(
            404,
            "not_found",
            ["path", "versao"],
            "Versão de orçamento não encontrada.",
        )
    return registro
