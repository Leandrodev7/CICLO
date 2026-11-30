from typing import Iterator

from app.repositories.produto_repository import RepositorioProduto


def obter_repositorio() -> Iterator[RepositorioProduto]:
    try:
        from app.repositories.produto_sql import RepositorioProdutoSQL
    except ImportError as erro:
        raise RuntimeError(
            "Persistência indisponível: instale as dependências do arquivo "
            "backend/requirements.txt e configure o banco local."
        ) from erro

    repositorio = RepositorioProdutoSQL()

    try:
        yield repositorio
    finally:
        repositorio.fechar()
