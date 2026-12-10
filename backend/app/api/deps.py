from typing import Callable, Iterator

from fastapi import Depends, Header, HTTPException

from app.repositories.produto_repository import RepositorioProduto
from app.repositories.referencia_repository import RepositorioReferencia
from app.services.autorizacao import (
    PERMISSAO_COMPATIBILIDADE_CONFIRMAR,
    PERMISSAO_COMPATIBILIDADE_LER,
    PERMISSAO_COMPATIBILIDADE_REVOGAR,
    PERMISSAO_ESTOQUE_CONFERIR,
    PERMISSAO_ESTOQUE_LER,
    PERMISSAO_ESTOQUE_MOVIMENTAR,
    PERMISSAO_ORCAMENTO_GERENCIAR,
    PERMISSAO_ORCAMENTO_LER,
    PERMISSAO_PRODUTO_ATUALIZAR,
    PERMISSAO_PRODUTO_CRIAR,
    PERMISSAO_PRODUTO_EXCLUIR,
    PERMISSAO_PRODUTO_LER,
    PERMISSAO_REFERENCIA_GERENCIAR,
    PERMISSAO_REFERENCIA_LER,
    PERMISSAO_USUARIO_GERENCIAR,
    PERMISSAO_VEICULO_GERENCIAR,
    PERMISSAO_VEICULO_LER,
)
from app.services.seguranca import hash_token


def _obter_sql(nome_modulo: str, nome_classe: str, mensagem: str):
    try:
        modulo = __import__(nome_modulo, fromlist=[nome_classe])
        classe = getattr(modulo, nome_classe)
        from app.db.session import criar_sessao
    except ImportError as erro:
        raise RuntimeError(mensagem) from erro

    repositorio = classe(criar_sessao())
    try:
        yield repositorio
    finally:
        repositorio.fechar()


def obter_repositorio() -> Iterator[RepositorioProduto]:
    try:
        from app.repositories.produto_sql import RepositorioProdutoSQL
        from app.db.session import criar_sessao
    except ImportError as erro:
        raise RuntimeError(
            "Persistência indisponível: instale as dependências do arquivo "
            "backend/requirements.txt e configure o banco local."
        ) from erro

    repositorio = RepositorioProdutoSQL(criar_sessao())

    try:
        yield repositorio
    finally:
        repositorio.fechar()


def obter_repositorio_identidade():
    try:
        from app.repositories.identidade_sql import RepositorioIdentidadeSQL
        from app.db.session import criar_sessao
    except ImportError as erro:
        raise RuntimeError(
            "Autenticação indisponível: instale as dependências do arquivo "
            "backend/requirements.txt e configure o banco local."
        ) from erro

    repositorio = RepositorioIdentidadeSQL(criar_sessao())

    try:
        yield repositorio
    finally:
        repositorio.fechar()


def obter_repositorio_referencia() -> Iterator[RepositorioReferencia]:
    yield from _obter_sql(
        "app.repositories.referencia_sql",
        "RepositorioReferenciaSQL",
        "Referências indisponíveis: instale as dependências e configure o banco.",
    )


def obter_repositorio_estoque():
    yield from _obter_sql(
        "app.repositories.estoque_sql",
        "RepositorioEstoqueSQL",
        "Estoque indisponível: instale as dependências e configure o banco.",
    )


def obter_repositorio_veiculo():
    yield from _obter_sql(
        "app.repositories.veiculo_sql",
        "RepositorioVeiculoSQL",
        "Veículos indisponíveis: instale as dependências e configure o banco.",
    )


def obter_repositorio_orcamento():
    yield from _obter_sql(
        "app.repositories.orcamento_sql",
        "RepositorioOrcamentoSQL",
        "Orçamentos indisponíveis: instale as dependências e configure o banco.",
    )


def _erro_401() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail=[{
            "type": "authentication_error",
            "loc": ["headers", "Authorization"],
            "msg": "Autenticação necessária.",
        }],
        headers={"WWW-Authenticate": "Bearer"},
    )


def garantir_permissao(usuario: dict, permissao: str) -> dict:
    if usuario.get("deve_trocar_senha"):
        raise HTTPException(
            status_code=403,
            detail=[{
                "type": "password_change_required",
                "loc": ["body"],
                "msg": "Troque a senha antes de continuar.",
            }],
        )
    if permissao not in usuario.get("permissoes", set()):
        raise HTTPException(
            status_code=403,
            detail=[{
                "type": "authorization_error",
                "loc": ["permissions"],
                "msg": "Acesso negado.",
            }],
        )
    return usuario


def obter_sessao_atual(
    authorization: str | None = Header(default=None),
    repositorio=Depends(obter_repositorio_identidade),
) -> dict:
    if not authorization:
        raise _erro_401()

    partes = authorization.split()
    if len(partes) != 2 or partes[0].casefold() != "bearer":
        raise _erro_401()

    token = partes[1]
    if not token or len(token) > 512:
        raise _erro_401()

    sessao = repositorio.buscar_sessao_valida(hash_token(token))
    if sessao is None:
        raise _erro_401()
    return sessao


def obter_usuario_atual(sessao: dict = Depends(obter_sessao_atual)) -> dict:
    return sessao["usuario"]


def fabricar_exigir_permissao(permissao: str) -> Callable:
    def exigir(usuario: dict = Depends(obter_usuario_atual)) -> dict:
        return garantir_permissao(usuario, permissao)

    return exigir


exigir_produto_ler = fabricar_exigir_permissao(PERMISSAO_PRODUTO_LER)
exigir_produto_criar = fabricar_exigir_permissao(PERMISSAO_PRODUTO_CRIAR)
exigir_produto_atualizar = fabricar_exigir_permissao(
    PERMISSAO_PRODUTO_ATUALIZAR
)
exigir_produto_excluir = fabricar_exigir_permissao(PERMISSAO_PRODUTO_EXCLUIR)
exigir_referencia_ler = fabricar_exigir_permissao(PERMISSAO_REFERENCIA_LER)
exigir_referencia_gerenciar = fabricar_exigir_permissao(
    PERMISSAO_REFERENCIA_GERENCIAR
)
exigir_estoque_ler = fabricar_exigir_permissao(PERMISSAO_ESTOQUE_LER)
exigir_estoque_movimentar = fabricar_exigir_permissao(
    PERMISSAO_ESTOQUE_MOVIMENTAR
)
exigir_estoque_conferir = fabricar_exigir_permissao(
    PERMISSAO_ESTOQUE_CONFERIR
)
exigir_veiculo_ler = fabricar_exigir_permissao(PERMISSAO_VEICULO_LER)
exigir_veiculo_gerenciar = fabricar_exigir_permissao(
    PERMISSAO_VEICULO_GERENCIAR
)
exigir_compatibilidade_ler = fabricar_exigir_permissao(
    PERMISSAO_COMPATIBILIDADE_LER
)
exigir_compatibilidade_confirmar = fabricar_exigir_permissao(
    PERMISSAO_COMPATIBILIDADE_CONFIRMAR
)
exigir_compatibilidade_revogar = fabricar_exigir_permissao(
    PERMISSAO_COMPATIBILIDADE_REVOGAR
)
exigir_orcamento_ler = fabricar_exigir_permissao(PERMISSAO_ORCAMENTO_LER)
exigir_orcamento_gerenciar = fabricar_exigir_permissao(
    PERMISSAO_ORCAMENTO_GERENCIAR
)
exigir_usuario_gerenciar = fabricar_exigir_permissao(
    PERMISSAO_USUARIO_GERENCIAR
)
