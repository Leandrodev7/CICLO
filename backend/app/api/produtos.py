from fastapi import APIRouter, HTTPException
from app.schemas.produto import ProdutoCriacao
from app.services.produto_service import normalizar_sku

router = APIRouter(
    prefix="/produtos",
    tags=["Produtos"]
)


@router.post("/")
def cadastrar_produto(produto: ProdutoCriacao):
    try:
        sku_normalizado = normalizar_sku(produto.sku)
    except ValueError as erro:
        raise HTTPException(
            status_code=422,
            detail=str(erro)
        )

    dados = produto.model_dump()
    dados["sku"] = sku_normalizado

    return {
        "mensagem": "Produto validado com sucesso",
        "produto": dados
    }