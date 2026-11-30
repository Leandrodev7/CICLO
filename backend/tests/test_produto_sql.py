import importlib.util
import os
import sys
import unittest
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import carregar_configuracao
from app.repositories.produto_repository import ProdutoDuplicadoError

TEM_SQLALCHEMY = importlib.util.find_spec("sqlalchemy") is not None
TEM_PSYCOPG = importlib.util.find_spec("psycopg") is not None
URL_TESTE = os.getenv("MACCHINA_TEST_DATABASE_URL", "").strip()
MOTIVO_PENDENTE = (
    "Requer SQLAlchemy, psycopg e MACCHINA_TEST_DATABASE_URL apontando "
    "para um PostgreSQL local de teste."
)

NOME_BANCO_TESTE = "macchina_engine_teste"
DRIVER_TESTE = "postgresql+psycopg"
HOSTS_LOCAIS = frozenset({"localhost", "127.0.0.1", "::1"})
PORTA_PADRAO_POSTGRES = 5432


class UrlTesteInvalidaError(RuntimeError):
    """URL de teste rejeitada antes de qualquer acesso ao banco."""


def _identidade_banco(url: str):
    try:
        partes = urlparse(url)
        porta = partes.port
    except ValueError:
        return None

    host = (partes.hostname or "").lower()
    if host in HOSTS_LOCAIS:
        host = "localhost"

    return (
        host,
        porta if porta is not None else PORTA_PADRAO_POSTGRES,
        (partes.path or "").lstrip("/"),
    )


def validar_url_de_teste(url_teste: str, url_dev: str = "") -> str:
    url = (url_teste or "").strip()
    if not url:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL não definida. "
            "Os testes destrutivos exigem um banco de teste explícito."
        )

    try:
        partes = urlparse(url)
    except ValueError:
        raise UrlTesteInvalidaError("MACCHINA_TEST_DATABASE_URL inválida.") from None

    if partes.scheme != DRIVER_TESTE:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL deve usar o driver postgresql+psycopg."
        )

    if (partes.hostname or "").lower() not in HOSTS_LOCAIS:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL deve apontar para o host local."
        )

    try:
        porta = partes.port
    except ValueError:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL com porta inválida."
        ) from None

    if porta is None:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL deve informar a porta explicitamente."
        )

    if not partes.username:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL deve informar o usuário."
        )

    if (partes.path or "").lstrip("/") != NOME_BANCO_TESTE:
        raise UrlTesteInvalidaError(
            f"MACCHINA_TEST_DATABASE_URL deve apontar para o banco {NOME_BANCO_TESTE}."
        )

    dev = (url_dev or "").strip()
    if dev and _identidade_banco(dev) == _identidade_banco(url):
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL aponta para o mesmo banco da aplicação."
        )

    return url


if TEM_SQLALCHEMY:
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    from app.db.base import Base
    from app.models import produto as _modelos_produto  # noqa: F401
    from app.models.produto import Produto
    from app.repositories.produto_sql import RepositorioProdutoSQL


@unittest.skipUnless(
    TEM_SQLALCHEMY and TEM_PSYCOPG and URL_TESTE,
    MOTIVO_PENDENTE
)
class TestRepositorioProdutoSQL(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )

    def setUp(self):
        self.engine = create_engine(self.url_teste_validada)
        Base.metadata.create_all(self.engine)
        self.sessao = Session(self.engine)
        self.repositorio = RepositorioProdutoSQL(self.sessao)
        self.dados = {
            "nome": "Farol dianteiro",
            "sku": "FAROL-SQL-001",
            "codigo_barras": None,
            "descricao": None,
            "categoria_id": None,
            "marca_id": None,
            "fabricante_id": None,
        }

    def tearDown(self):
        self.sessao.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def test_criar_e_buscar_por_sku(self):
        criado = self.repositorio.criar(self.dados)

        self.assertIsInstance(criado["id"], int)
        encontrado = self.repositorio.buscar_por_sku("FAROL-SQL-001")

        self.assertIsNotNone(encontrado)
        self.assertEqual(encontrado["sku"], "FAROL-SQL-001")

    def test_sku_duplicado_levanta_erro(self):
        self.repositorio.criar(self.dados)

        with self.assertRaises(ProdutoDuplicadoError):
            self.repositorio.criar(self.dados)

    def test_engine_e_reutilizado_entre_chamadas(self):
        from app.db.session import criar_engine

        self.assertIs(
            criar_engine(self.url_teste_validada),
            criar_engine(self.url_teste_validada),
        )

    def test_modelo_usa_os_mesmos_nomes_de_constraint_da_migration(self):
        nomes = {constraint.name for constraint in Produto.__table__.constraints}

        self.assertIn("uq_produtos_sku", nomes)
        self.assertIn("fk_produtos_categoria_id", nomes)
        self.assertIn("fk_produtos_marca_id", nomes)
        self.assertIn("fk_produtos_fabricante_id", nomes)


if __name__ == "__main__":
    unittest.main()
