from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response

from app.api.deps import (
    exigir_estoque_conferir,
    exigir_estoque_ler,
    exigir_estoque_movimentar,
    garantir_permissao,
    obter_repositorio_estoque,
)
from app.repositories.estoque_repository import (
    ChaveOperacaoReutilizadaError,
    FiltrosMovimentacao,
    InventarioNaoInicialError,
    MovimentacaoOrigemInvalidaError,
    ProdutoInativoError,
    ProdutoNaoEncontradoError,
    RepositorioEstoque,
    SaldoExcedidoError,
    SaldoInsuficienteError,
)
from app.schemas.estoque import (
    ConferenciaEstoqueResposta,
    ListaMovimentacoesResponse,
    MovimentacaoCriacao,
    MovimentacaoResposta,
    ResumoEstoqueResposta,
    SaldoEstoqueResposta,
    TipoMovimentacao,
)
from app.services.autorizacao import (
    PERMISSAO_ESTOQUE_CONFERIR,
    PERMISSAO_ESTOQUE_LER,
    PERMISSAO_ESTOQUE_MOVIMENTAR,
)

router = APIRouter(prefix="/estoque", tags=["Estoque"])


def _erro(status: int, tipo: str, local: list[str], msg: str) -> HTTPException:
    return HTTPException(
        status_code=status,
        detail=[{"type": tipo, "loc": local, "msg": msg}],
    )


@router.get(
    "/produto/{produto_id}", response_model=SaldoEstoqueResposta
)
def consultar_saldo(
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioEstoque = Depends(obter_repositorio_estoque),
    usuario_atual: dict = Depends(exigir_estoque_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ESTOQUE_LER)

    saldo = repositorio.obter_saldo(produto_id)
    if saldo is None:
        raise _erro(404, "not_found", ["path", "produto_id"], "Produto não encontrado.")
    return saldo


@router.post(
    "/movimentacoes",
    status_code=201,
    response_model=MovimentacaoResposta,
)
def registrar_movimentacao(
    dados: MovimentacaoCriacao,
    resposta: Response,
    repositorio: RepositorioEstoque = Depends(obter_repositorio_estoque),
    usuario_atual: dict = Depends(exigir_estoque_movimentar),
):
    garantir_permissao(usuario_atual, PERMISSAO_ESTOQUE_MOVIMENTAR)

    try:
        movimentacao, replay = repositorio.registrar_movimentacao({
            **dados.model_dump(),
            "usuario_id": usuario_atual["id"],
        })
    except ProdutoNaoEncontradoError:
        raise _erro(
            404, "not_found", ["body", "produto_id"], "Produto não encontrado."
        )
    except ProdutoInativoError:
        raise _erro(
            422,
            "value_error",
            ["body", "produto_id"],
            "Produto inativo não aceita movimentação.",
        )
    except ChaveOperacaoReutilizadaError:
        raise _erro(
            409,
            "chave_operacao_reutilizada",
            ["body", "chave_operacao"],
            "Chave de operação já utilizada com dados diferentes.",
        )
    except SaldoInsuficienteError:
        raise _erro(
            409, "conflict", ["body", "quantidade"], "Saldo insuficiente."
        )
    except SaldoExcedidoError:
        raise _erro(
            409,
            "conflict",
            ["body", "quantidade"],
            "O saldo resultante excede o limite suportado.",
        )
    except InventarioNaoInicialError:
        raise _erro(
            409,
            "conflict",
            ["body", "tipo"],
            "Inventário só é aceito como primeira movimentação do produto.",
        )
    except MovimentacaoOrigemInvalidaError:
        raise _erro(
            422,
            "value_error",
            ["body", "movimentacao_origem_id"],
            "Movimentação de origem inválida para este produto.",
        )

    if replay:
        resposta.headers["Idempotent-Replay"] = "true"
    return movimentacao


@router.get(
    "/movimentacoes", response_model=ListaMovimentacoesResponse
)
def listar_movimentacoes(
    produto_id: Optional[int] = Query(default=None, gt=0),
    tipo: Optional[TipoMovimentacao] = None,
    usuario_id: Optional[int] = Query(default=None, gt=0),
    criado_de: Optional[datetime] = None,
    criado_ate: Optional[datetime] = None,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    repositorio: RepositorioEstoque = Depends(obter_repositorio_estoque),
    usuario_atual: dict = Depends(exigir_estoque_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ESTOQUE_LER)

    filtros = FiltrosMovimentacao(
        produto_id=produto_id,
        tipo=tipo,
        usuario_id=usuario_id,
        criado_de=criado_de,
        criado_ate=criado_ate,
        limit=limit,
        offset=offset,
    )
    return {
        "itens": repositorio.listar_movimentacoes(filtros),
        "total": repositorio.contar_movimentacoes(filtros),
        "limit": limit,
        "offset": offset,
    }


@router.get("/resumo", response_model=ResumoEstoqueResposta)
def resumo_estoque(
    repositorio: RepositorioEstoque = Depends(obter_repositorio_estoque),
    usuario_atual: dict = Depends(exigir_estoque_ler),
):
    garantir_permissao(usuario_atual, PERMISSAO_ESTOQUE_LER)
    return repositorio.resumo()


@router.get(
    "/produto/{produto_id}/conferencia",
    response_model=ConferenciaEstoqueResposta,
)
def conferir_estoque(
    produto_id: int = Path(..., gt=0),
    repositorio: RepositorioEstoque = Depends(obter_repositorio_estoque),
    usuario_atual: dict = Depends(exigir_estoque_conferir),
):
    garantir_permissao(usuario_atual, PERMISSAO_ESTOQUE_CONFERIR)

    resultado = repositorio.conferencia(produto_id)
    if resultado is None:
        raise _erro(
            404, "not_found", ["path", "produto_id"], "Produto não encontrado."
        )
    return resultado
