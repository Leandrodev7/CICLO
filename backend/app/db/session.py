from functools import lru_cache
from typing import Iterator, Optional

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.config import carregar_configuracao


@lru_cache(maxsize=None)
def criar_engine(url: Optional[str] = None):
    configuracao = carregar_configuracao()
    endereco = url or configuracao.url

    if not endereco:
        raise RuntimeError(
            "Banco não configurado. Defina DATABASE_URL ou as variáveis "
            "POSTGRES_* no arquivo .env."
        )

    return create_engine(endereco, pool_pre_ping=True)


def criar_sessao(url: Optional[str] = None) -> Session:
    return Session(criar_engine(url))


def obter_sessao(url: Optional[str] = None) -> Iterator[Session]:
    with criar_sessao(url) as sessao:
        yield sessao
