from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from app.api.deps import obter_repositorio
from app.repositories.produto_repository import (
    FiltrosProduto,
    ProdutoDuplicadoError,
    ProdutoReferenciaInvalidaError,
    RepositorioProduto,
)
from app.schemas.produto import (
    CadastroValidadoResponse,
    ListaProdutosResponse,
    ProdutoCriacao,
    ProdutoResposta,
    ProdutoValidado,
)
from app.services.produto_service import normalizar_sku

router = APIRouter(
    prefix="/produtos",
    tags=["Produtos"]
)

CAMPOS_RESPOSTA = tuple(ProdutoValidado.model_fields)


def _erro_404(local: list[str]) -> HTTPException:
    return HTTPException(
        status_code=404,
        detail=[{
            "type": "not_found",
            "loc": local,
            "msg": "Produto não encontrado."
        }]
    )


def _sku_normalizado(sku: str, local: list[str]) -> str:
    try:
        return normalizar_sku(sku)
    except ValueError as erro:
        raise HTTPException(
            status_code=422,
            detail=[{
                "type": "value_error",
                "loc": local,
                "msg": str(erro)
            }]
        )


@router.post("/", response_model=CadastroValidadoResponse, status_code=201)
def cadastrar_produto(
    produto: ProdutoCriacao,
    repositorio: RepositorioProduto = Depends(obter_repositorio),
):
    try:
        sku_normalizado = normalizar_sku(produto.sku)
    except ValueError as erro:
        raise HTTPException(
            status_code=422,
            detail=[{
                "type": "value_error",
                "loc": ["body", "sku"],
                "msg": str(erro)
            }]
        )

    dados = produto.model_dump()
    dados["sku"] = sku_normalizado

    try:
        registro = repositorio.criar(dados)
    except ProdutoDuplicadoError:
        raise HTTPException(
            status_code=409,
            detail=[{
                "type": "value_error",
                "loc": ["body", "sku"],
                "msg": "SKU já cadastrado."
            }]
        )
    except ProdutoReferenciaInvalidaError as erro:
        raise HTTPException(
            status_code=422,
            detail=[{
                "type": "value_error",
                "loc": ["body", erro.campo],
                "msg": "Referência inválida."
            }]
        )

    return {
        "mensagem": "Produto validado com sucesso",
        "produto": {campo: registro[campo] for campo in CAMPOS_RESPOSTA}
    }


CAMPOS_CONSULTA = tuple(ProdutoResposta.model_fields)


def _resposta(registro: dict) -> dict:
    return {campo: registro[campo] for campo in CAMPOS_CONSULTA}


@router.get("/", response_model=ListaProdutosResponse)
def listar_produtos(
    sku: Optional[str] = None,
    codigo_barras: Optional[str] = None,
    nome: Optional[str] = None,
    categoria_id: Optional[int] = Query(default=None, gt=0),
    marca_id: Optional[int] = Query(default=None, gt=0),
    fabricante_id: Optional[int] = Query(default=None, gt=0),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    ordenar_por: Literal[
        "id", "sku", "nome", "criado_em", "atualizado_em"
    ] = "id",
    direcao: Literal["asc", "desc"] = "asc",
    repositorio: RepositorioProduto = Depends(obter_repositorio),
):
    filtros = FiltrosProduto(
        sku=_sku_normalizado(sku, ["query", "sku"]) if sku else None,
        codigo_barras=codigo_barras,
        nome=nome,
        categoria_id=categoria_id,
        marca_id=marca_id,
        fabricante_id=fabricante_id,
        limit=limit,
        offset=offset,
        ordenar_por=ordenar_por,
        direcao=direcao,
    )

    return {
        "itens": [_resposta(item) for item in repositorio.listar(filtros)],
        "total": repositorio.contar(filtros),
        "limit": limit,
        "offset": offset,
    }


@router.get("/sku/{sku}", response_model=ProdutoResposta)
def buscar_produto_por_sku(
    sku: str = Path(..., min_length=1),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
):
    registro = repositorio.buscar_por_sku(
        _sku_normalizado(sku, ["path", "sku"])
    )
    if registro is None:
        raise _erro_404(["path", "sku"])
    return _resposta(registro)


@router.get("/codigo-barras/{codigo_barras}", response_model=ProdutoResposta)
def buscar_produto_por_codigo_barras(
    codigo_barras: str = Path(..., min_length=1),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
):
    codigo = codigo_barras.strip()
    if not codigo:
        raise HTTPException(
            status_code=422,
            detail=[{
                "type": "value_error",
                "loc": ["path", "codigo_barras"],
                "msg": "O código de barras é obrigatório."
            }]
        )

    registro = repositorio.buscar_por_codigo_barras(codigo)
    if registro is None:
        raise _erro_404(["path", "codigo_barras"])
    return _resposta(registro)


@router.get("/{produto_id}", response_model=ProdutoResposta)
def buscar_produto_por_id(
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
):
    registro = repositorio.buscar_por_id(produto_id)
    if registro is None:
        raise _erro_404(["path", "produto_id"])
    return _resposta(registro)
