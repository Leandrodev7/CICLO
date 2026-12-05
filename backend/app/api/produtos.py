from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response

from app.api.deps import (
    exigir_produto_atualizar,
    exigir_produto_criar,
    exigir_produto_excluir,
    exigir_produto_ler,
    garantir_permissao,
    obter_repositorio,
)
from app.repositories.produto_repository import (
    FiltrosProduto,
    ProdutoCodigoBarrasDuplicadoError,
    ProdutoComSaldoError,
    ProdutoDuplicadoError,
    ProdutoJaAtivoError,
    ProdutoJaInativoError,
    ProdutoReferenciaInativaError,
    ProdutoReferenciaInvalidaError,
    RepositorioProduto,
)
from app.schemas.produto import (
    CadastroValidadoResponse,
    HistoricoProdutoResposta,
    ListaProdutosResponse,
    ProdutoAtualizacao,
    ProdutoCriacao,
    ProdutoResposta,
    ProdutoValidado,
)
from app.schemas.referencia import MotivoRequest
from app.services.autorizacao import (
    PERMISSAO_PRODUTO_ATUALIZAR,
    PERMISSAO_PRODUTO_CRIAR,
    PERMISSAO_PRODUTO_EXCLUIR,
    PERMISSAO_PRODUTO_LER,
)
from app.services.produto_service import normalizar_sku

router = APIRouter(
    prefix="/produtos",
    tags=["Produtos"]
)

CAMPOS_RESPOSTA = tuple(ProdutoValidado.model_fields)


def _erro(status: int, tipo: str, local: list[str], msg: str) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail=[{"type": tipo, "loc": local, "msg": msg}],
    )


def _erro_404(local: list[str]) -> HTTPException:
    return _erro(404, "not_found", local, "Produto não encontrado.")


def _erro_sku_duplicado() -> HTTPException:
    return _erro(409, "value_error", ["body", "sku"], "SKU já cadastrado.")


def _erro_referencia_invalida(campo: str) -> HTTPException:
    return _erro(
        422, "value_error", ["body", campo], "Referência inválida."
    )


def _erro_referencia_inativa(campo: str) -> HTTPException:
    return _erro(
        422, "value_error", ["body", campo], "Referência inativa."
    )


def _erro_codigo_barras_duplicado() -> HTTPException:
    return _erro(
        409,
        "value_error",
        ["body", "codigo_barras"],
        "Código de barras já cadastrado.",
    )


def _sku_normalizado(sku: str, local: list[str]) -> str:
    try:
        return normalizar_sku(sku)
    except ValueError as erro:
        raise _erro(422, "value_error", local, str(erro))


@router.post("/", response_model=CadastroValidadoResponse, status_code=201)
def cadastrar_produto(
    produto: ProdutoCriacao,
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_criar),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_CRIAR)

    dados = produto.model_dump()
    dados["sku"] = _sku_normalizado(produto.sku, ["body", "sku"])

    try:
        registro = repositorio.criar(dados, usuario_id=usuario_atual["id"])
    except ProdutoDuplicadoError:
        raise _erro_sku_duplicado()
    except ProdutoCodigoBarrasDuplicadoError:
        raise _erro_codigo_barras_duplicado()
    except ProdutoReferenciaInvalidaError as erro:
        raise _erro_referencia_invalida(erro.campo)
    except ProdutoReferenciaInativaError as erro:
        raise _erro_referencia_inativa(erro.campo)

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
    incluir_inativos: bool = False,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    ordenar_por: Literal[
        "id", "sku", "nome", "criado_em", "atualizado_em"
    ] = "id",
    direcao: Literal["asc", "desc"] = "asc",
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_LER)

    filtros = FiltrosProduto(
        sku=_sku_normalizado(sku, ["query", "sku"]) if sku else None,
        codigo_barras=codigo_barras,
        nome=nome,
        categoria_id=categoria_id,
        marca_id=marca_id,
        fabricante_id=fabricante_id,
        incluir_inativos=incluir_inativos,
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
    incluir_inativos: bool = False,
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_LER)

    registro = repositorio.buscar_por_sku(
        _sku_normalizado(sku, ["path", "sku"]),
        incluir_inativos=incluir_inativos,
    )
    if registro is None:
        raise _erro_404(["path", "sku"])
    return _resposta(registro)


@router.get("/codigo-barras/{codigo_barras}", response_model=ProdutoResposta)
def buscar_produto_por_codigo_barras(
    codigo_barras: str = Path(..., min_length=1),
    incluir_inativos: bool = False,
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_LER)

    codigo = codigo_barras.strip()
    if not codigo:
        raise _erro(
            422,
            "value_error",
            ["path", "codigo_barras"],
            "O código de barras é obrigatório.",
        )

    registro = repositorio.buscar_por_codigo_barras(
        codigo, incluir_inativos=incluir_inativos
    )
    if registro is None:
        raise _erro_404(["path", "codigo_barras"])
    return _resposta(registro)


@router.put("/{produto_id}", response_model=ProdutoResposta)
def atualizar_produto(
    produto: ProdutoAtualizacao,
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_atualizar),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_ATUALIZAR)

    dados = produto.model_dump()
    dados["sku"] = _sku_normalizado(produto.sku, ["body", "sku"])

    try:
        registro = repositorio.atualizar(
            produto_id, dados, usuario_atual["id"]
        )
    except ProdutoDuplicadoError:
        raise _erro_sku_duplicado()
    except ProdutoCodigoBarrasDuplicadoError:
        raise _erro_codigo_barras_duplicado()
    except ProdutoReferenciaInvalidaError as erro:
        raise _erro_referencia_invalida(erro.campo)
    except ProdutoReferenciaInativaError as erro:
        raise _erro_referencia_inativa(erro.campo)

    if registro is None:
        raise _erro_404(["path", "produto_id"])
    return _resposta(registro)


@router.delete("/{produto_id}", status_code=204)
def desativar_produto(
    dados: MotivoRequest,
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_excluir),
) -> Response:
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_EXCLUIR)

    try:
        desativado = repositorio.desativar(
            produto_id, dados.motivo, usuario_atual["id"]
        )
    except ProdutoJaInativoError:
        raise _erro(
            409,
            "conflict",
            ["path", "produto_id"],
            "Produto já está inativo.",
        )
    except ProdutoComSaldoError:
        raise _erro(
            409,
            "conflict",
            ["path", "produto_id"],
            "Produto possui saldo em estoque.",
        )

    if desativado is None:
        raise _erro_404(["path", "produto_id"])
    return Response(status_code=204)


@router.post("/{produto_id}/reativar", response_model=ProdutoResposta)
def reativar_produto(
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_atualizar),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_ATUALIZAR)

    try:
        reativado = repositorio.reativar(produto_id, usuario_atual["id"])
    except ProdutoJaAtivoError:
        raise _erro(
            409,
            "conflict",
            ["path", "produto_id"],
            "Produto já está ativo.",
        )
    if reativado is None:
        raise _erro_404(["path", "produto_id"])
    return _resposta(reativado)


@router.get(
    "/{produto_id}/historico",
    response_model=list[HistoricoProdutoResposta],
)
def historico_produto(
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_LER)

    if repositorio.buscar_por_id(produto_id) is None:
        raise _erro_404(["path", "produto_id"])
    return repositorio.historico(produto_id)


@router.get("/{produto_id}", response_model=ProdutoResposta)
def buscar_produto_por_id(
    produto_id: int = Path(..., gt=0),
    incluir_inativos: bool = False,
    repositorio: RepositorioProduto = Depends(obter_repositorio),
    usuario_atual: dict = Depends(exigir_produto_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_PRODUTO_LER)

    registro = repositorio.buscar_por_id(
        produto_id, incluir_inativos=incluir_inativos
    )
    if registro is None:
        raise _erro_404(["path", "produto_id"])
    return _resposta(registro)
