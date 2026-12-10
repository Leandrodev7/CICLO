import ast
import importlib.util
import sys
import unittest
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# AMBIENTE_INICIAL e capturado em app.config antes de load_dotenv(); variaveis
# vindas de .env nao podem habilitar os testes destrutivos.
from app.config import AMBIENTE_INICIAL, carregar_configuracao

URL_TESTE = AMBIENTE_INICIAL.get("MACCHINA_TEST_DATABASE_URL", "").strip()
TESTES_BANCO_HABILITADOS = (
    AMBIENTE_INICIAL.get("MACCHINA_TESTES_BANCO", "").strip() == "1"
)
from app.repositories.produto_repository import ProdutoDuplicadoError

TEM_SQLALCHEMY = importlib.util.find_spec("sqlalchemy") is not None
TEM_PSYCOPG = importlib.util.find_spec("psycopg") is not None
MOTIVO_PENDENTE = (
    "Requer SQLAlchemy, psycopg, MACCHINA_TEST_DATABASE_URL e "
    "MACCHINA_TESTES_BANCO=1 no ambiente, apontando para um PostgreSQL "
    "local de teste."
)

NOME_BANCO_TESTE = "macchina_engine_teste"
NOME_USUARIO_TESTE = "macchina_teste"
IDENTIDADE_TESTE_ESPERADA = (NOME_USUARIO_TESTE, NOME_BANCO_TESTE)
DRIVER_TESTE = "postgresql+psycopg"
HOSTS_LOCAIS = frozenset({"localhost", "127.0.0.1", "::1"})
PORTA_PADRAO_POSTGRES = 5432
PORTA_TESTE_POSTGRES = 55432
MIGRACAO_PRODUTOS = (
    Path(__file__).resolve().parents[1]
    / "migrations" / "versions" / "0001_cria_tabelas.py"
)
MIGRACAO_OPERACOES = (
    Path(__file__).resolve().parents[1]
    / "migrations" / "versions" / "0003_operacoes.py"
)
MIGRACAO_CODIGO_BARRAS = (
    Path(__file__).resolve().parents[1]
    / "migrations" / "versions" / "0004_unicidade_codigo_barras.py"
)
TIPOS_COLUNA = {
    "BigInteger", "String", "Text", "DateTime", "Boolean", "Integer", "Numeric"
}
ATRIBUTOS_COMPARAVEIS = (
    "tipo",
    "tamanho",
    "timezone",
    "nullable",
    "primary_key",
    "autoincrement",
    "server_default",
    "default",
    "onupdate",
)
ATRIBUTOS_ORM_ONLY = frozenset({("atualizado_em", "onupdate")})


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


def _no_create_table_produtos():
    arvore = ast.parse(MIGRACAO_PRODUTOS.read_text(encoding="utf-8"))
    for no in ast.walk(arvore):
        if (
            isinstance(no, ast.Call)
            and isinstance(no.func, ast.Attribute)
            and no.func.attr == "create_table"
            and no.args
            and isinstance(no.args[0], ast.Constant)
            and no.args[0].value == "produtos"
        ):
            return no
    raise AssertionError("Tabela produtos nao encontrada na migration 0001")


def _constante(no):
    if isinstance(no, ast.Constant):
        return no.value
    if isinstance(no, (ast.List, ast.Tuple)):
        return tuple(_constante(item) for item in no.elts)
    return None


def _texto_ast(no, mapa=None):
    mapa = mapa or {}
    if isinstance(no, ast.Constant):
        return str(no.value)
    if isinstance(no, ast.BinOp) and isinstance(no.op, ast.Add):
        return _texto_ast(no.left, mapa) + _texto_ast(no.right, mapa)
    if isinstance(no, ast.JoinedStr):
        partes = []
        for valor in no.values:
            if isinstance(valor, ast.Constant):
                partes.append(str(valor.value))
            elif isinstance(valor, ast.FormattedValue):
                nome = getattr(valor.value, "id", None)
                partes.append(str(mapa.get(nome, nome)))
        return "".join(partes)
    raise AssertionError("Expressao de texto nao reconhecida no AST")


def _corpo_funcao(caminho, nome):
    arvore = ast.parse(caminho.read_text(encoding="utf-8"))
    for no in ast.walk(arvore):
        if isinstance(no, ast.FunctionDef) and no.name == nome:
            return no.body
    raise AssertionError(f"Funcao {nome} nao encontrada em {caminho.name}")


def _chamadas_funcao(caminho, nome_funcao, atributo):
    for no in ast.walk(ast.Module(body=_corpo_funcao(caminho, nome_funcao), type_ignores=[])):
        if isinstance(no, ast.Call) and _nome_chamada(no) == atributo:
            yield no


def _colunas_0003_produtos():
    colunas = []
    for chamada in _chamadas_funcao(
        MIGRACAO_OPERACOES, "_adicionar_colunas_desativacao", "add_column"
    ):
        if len(chamada.args) >= 2 and isinstance(chamada.args[1], ast.Call):
            colunas.append(chamada.args[1])
    return colunas


def _expressao_desativacao_0003():
    for no in ast.walk(ast.Module(
        body=_corpo_funcao(MIGRACAO_OPERACOES, "_expressao_desativacao"),
        type_ignores=[],
    )):
        if isinstance(no, ast.Return):
            return _texto_ast(no.value)
    raise AssertionError("Expressao de desativacao nao encontrada na 0003")


def _chaves_constraints_0003_produtos():
    chaves = set()
    for chamada in _chamadas_funcao(
        MIGRACAO_OPERACOES, "_adicionar_colunas_desativacao", "create_foreign_key"
    ):
        nome = _texto_ast(chamada.args[0], {"tabela": "produtos"})
        locais = _colunas_constraint(chamada.args[3])
        remotos = tuple(
            f"{_constante(chamada.args[2])}.{coluna}"
            for coluna in _colunas_constraint(chamada.args[4])
        )
        kwargs = _kwargs(chamada)
        chaves.add(("fk", nome, locais, remotos, _constante(kwargs.get("ondelete"))))

    for chamada in _chamadas_funcao(
        MIGRACAO_OPERACOES,
        "_adicionar_colunas_desativacao",
        "create_check_constraint",
    ):
        nome = _texto_ast(chamada.args[0], {"tabela": "produtos"})
        chaves.add(("check", nome, _expressao_desativacao_0003()))
    return chaves


def _colunas_constraint(no):
    valor = _constante(no)
    if isinstance(valor, str):
        return (valor,)
    return tuple(valor or ())


def _kwargs(no):
    return {kw.arg: kw.value for kw in no.keywords if kw.arg}


def _nome_chamada(no):
    if isinstance(no.func, ast.Attribute):
        return no.func.attr
    if isinstance(no.func, ast.Name):
        return no.func.id
    return None


def _valor_padrao_modelo(valor):
    if valor is None:
        return None
    expressao = getattr(valor, "arg", valor)
    nome = getattr(expressao, "name", None)
    return f"{nome}()" if nome else str(expressao)


def _valor_padrao_migration(no):
    if no is None:
        return None
    if isinstance(no, ast.Call) and isinstance(no.func, ast.Attribute):
        funcao = no.func
        if (
            isinstance(funcao.value, ast.Attribute)
            and isinstance(funcao.value.value, ast.Name)
            and funcao.value.value.id == "sa"
            and funcao.value.attr == "func"
        ):
            return f"{funcao.attr}()"
        if funcao.attr == "text" and no.args:
            return _constante(no.args[0])
    constante = _constante(no)
    return None if constante is None else repr(constante)


def _info_coluna_modelo(coluna):
    tipo = coluna.type
    autoincrement = coluna.primary_key and coluna.autoincrement in (True, "auto")
    return {
        "nome": coluna.name,
        "tipo": type(tipo).__name__,
        "tamanho": getattr(tipo, "length", None),
        "timezone": getattr(tipo, "timezone", None),
        "nullable": bool(coluna.nullable),
        "primary_key": bool(coluna.primary_key),
        "autoincrement": bool(autoincrement),
        "server_default": _valor_padrao_modelo(coluna.server_default),
        "default": _valor_padrao_modelo(coluna.default),
        "onupdate": _valor_padrao_modelo(coluna.onupdate),
    }


def _info_colunas_migration(colunas_extra=()):
    informacoes = {}
    colunas = [
        argumento
        for argumento in _no_create_table_produtos().args
        if isinstance(argumento, ast.Call) and _nome_chamada(argumento) == "Column"
    ]
    colunas.extend(colunas_extra)
    for argumento in colunas:
        nome = _constante(argumento.args[0]) if argumento.args else None
        if not nome:
            continue
        tipo_no = next(
            (
                item for item in argumento.args[1:]
                if isinstance(item, ast.Call)
                and _nome_chamada(item) in TIPOS_COLUNA
            ),
            None,
        )
        kwargs = _kwargs(argumento)
        tipo_kwargs = _kwargs(tipo_no) if tipo_no is not None else {}
        primary_key = bool(_constante(kwargs.get("primary_key")))
        nullable_no = kwargs.get("nullable")
        nullable = (
            bool(_constante(nullable_no))
            if nullable_no is not None
            else not primary_key
        )
        informacoes[nome] = {
            "nome": nome,
            "tipo": _nome_chamada(tipo_no),
            "tamanho": _constante(tipo_kwargs.get("length")),
            "timezone": _constante(tipo_kwargs.get("timezone")),
            "nullable": nullable,
            "primary_key": primary_key,
            "autoincrement": bool(_constante(kwargs.get("autoincrement"))),
            "server_default": _valor_padrao_migration(kwargs.get("server_default")),
            "default": _valor_padrao_migration(kwargs.get("default")),
            "onupdate": _valor_padrao_migration(kwargs.get("onupdate")),
        }
    return informacoes


def _chave_constraint_modelo(constraint):
    tipo = type(constraint).__name__
    if tipo == "UniqueConstraint":
        return ("unique", constraint.name, tuple(constraint.columns.keys()))
    if tipo == "ForeignKeyConstraint":
        return (
            "fk",
            constraint.name,
            tuple(constraint.columns.keys()),
            tuple(elemento.target_fullname for elemento in constraint.elements),
            constraint.ondelete,
        )
    if tipo == "CheckConstraint":
        return ("check", constraint.name, constraint.sqltext.text)
    return None


def _chaves_constraints_modelo():
    chaves = set()
    for constraint in Produto.__table__.constraints:
        chave = _chave_constraint_modelo(constraint)
        if chave is not None:
            chaves.add(chave)
    return chaves


def _chaves_constraints_migration():
    chaves = set()
    for argumento in _no_create_table_produtos().args:
        if not isinstance(argumento, ast.Call):
            continue
        tipo = _nome_chamada(argumento)
        if tipo not in {
            "UniqueConstraint", "ForeignKeyConstraint", "CheckConstraint"
        }:
            continue
        kwargs = _kwargs(argumento)
        nome = _constante(kwargs.get("name"))
        if tipo == "UniqueConstraint":
            chaves.add(("unique", nome, _colunas_constraint(argumento.args[0])))
        elif tipo == "ForeignKeyConstraint":
            chaves.add((
                "fk",
                nome,
                _colunas_constraint(argumento.args[0]),
                _colunas_constraint(argumento.args[1]),
                _constante(kwargs.get("ondelete")),
            ))
        else:
            chaves.add(("check", nome, _constante(argumento.args[0])))
    chaves |= _chaves_constraints_0003_produtos()
    return chaves


def _chave_indice_modelo(indice):
    return (indice.name, tuple(coluna.name for coluna in indice.columns))


def _chaves_indices_migration():
    chaves = set()
    for caminho in (
        MIGRACAO_PRODUTOS,
        MIGRACAO_OPERACOES,
        MIGRACAO_CODIGO_BARRAS,
    ):
        arvore = ast.parse(caminho.read_text(encoding="utf-8"))
        for no in ast.walk(arvore):
            if not (
                isinstance(no, ast.Call)
                and _nome_chamada(no) == "create_index"
                and len(no.args) >= 3
                and _constante(no.args[1]) == "produtos"
            ):
                continue
            chaves.add((_constante(no.args[0]), tuple(_constante(no.args[2]))))
    return chaves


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

    if partes.query:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL nao pode conter parametros de consulta."
        )

    if partes.params:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL nao pode conter parametros no caminho."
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

    if porta != PORTA_TESTE_POSTGRES:
        raise UrlTesteInvalidaError(
            f"MACCHINA_TEST_DATABASE_URL deve usar a porta "
            f"{PORTA_TESTE_POSTGRES} exclusiva dos testes."
        )

    if not partes.username:
        raise UrlTesteInvalidaError(
            "MACCHINA_TEST_DATABASE_URL deve informar o usuário."
        )

    if partes.path != f"/{NOME_BANCO_TESTE}":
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
    from app.models import identidade as _modelos_identidade  # noqa: F401
    from app.models import produto as _modelos_produto  # noqa: F401
    from app.models.produto import Produto
    from app.repositories.produto_sql import RepositorioProdutoSQL

    def validar_identidade_banco(url: str) -> None:
        from sqlalchemy import text

        engine = create_engine(url)
        try:
            with engine.connect() as conexao:
                identidade = tuple(
                    conexao.execute(
                        text("SELECT current_user, current_database(), inet_server_port()")
                    ).one()
                )
        finally:
            engine.dispose()

        if identidade != (*IDENTIDADE_TESTE_ESPERADA, PORTA_TESTE_POSTGRES):
            raise RuntimeError(
                "Identidade do banco de testes nao corresponde; "
                "nenhuma operacao de escrita foi executada."
            )

    class TestComparacaoEstaticaModeloMigration(unittest.TestCase):

        def test_atributos_comparaveis_correspondem_a_migration(self):
            modelo = {
                info["nome"]: info
                for info in map(_info_coluna_modelo, Produto.__table__.columns)
            }
            migration = _info_colunas_migration(_colunas_0003_produtos())

            self.assertEqual(set(modelo), set(migration))

            for nome in modelo:
                for atributo in ATRIBUTOS_COMPARAVEIS:
                    if (nome, atributo) in ATRIBUTOS_ORM_ONLY:
                        continue
                    with self.subTest(coluna=nome, atributo=atributo):
                        self.assertEqual(
                            modelo[nome][atributo], migration[nome][atributo]
                        )

            self.assertEqual(
                _chaves_constraints_modelo(), _chaves_constraints_migration()
            )
            self.assertEqual(
                {
                    _chave_indice_modelo(indice)
                    for indice in Produto.__table__.indexes
                },
                _chaves_indices_migration(),
            )

        def test_onupdate_de_atualizado_em_e_comportamento_orm(self):
            from sqlalchemy.dialects import postgresql
            from sqlalchemy.schema import CreateTable

            modelo = _info_coluna_modelo(Produto.__table__.c.atualizado_em)
            migration = _info_colunas_migration()["atualizado_em"]
            ddl = str(
                CreateTable(Produto.__table__).compile(
                    dialect=postgresql.dialect()
                )
            )

            self.assertEqual(modelo["onupdate"], "now()")
            self.assertIsNone(migration["onupdate"])
            self.assertNotIn("ON UPDATE", ddl.upper())


    class TestSessaoExplicitaDosRepositorios(unittest.TestCase):

        def test_construtores_nao_criam_sessao_implicita(self):
            from app.repositories.estoque_sql import RepositorioEstoqueSQL
            from app.repositories.identidade_sql import (
                RepositorioIdentidadeSQL,
            )
            from app.repositories.orcamento_sql import (
                RepositorioOrcamentoSQL,
            )
            from app.repositories.produto_sql import RepositorioProdutoSQL
            from app.repositories.referencia_sql import (
                RepositorioReferenciaSQL,
            )
            from app.repositories.veiculo_sql import RepositorioVeiculoSQL

            classes = (
                RepositorioProdutoSQL,
                RepositorioEstoqueSQL,
                RepositorioReferenciaSQL,
                RepositorioVeiculoSQL,
                RepositorioOrcamentoSQL,
                RepositorioIdentidadeSQL,
            )
            for classe in classes:
                with self.subTest(repositorio=classe.__name__):
                    with self.assertRaises(TypeError):
                        classe()


@unittest.skipUnless(
    TEM_SQLALCHEMY and TEM_PSYCOPG and URL_TESTE and TESTES_BANCO_HABILITADOS,
    MOTIVO_PENDENTE
)
class TestRepositorioProdutoSQL(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )
        validar_identidade_banco(cls.url_teste_validada)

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


@unittest.skipUnless(
    TEM_SQLALCHEMY and TEM_PSYCOPG and URL_TESTE and TESTES_BANCO_HABILITADOS,
    MOTIVO_PENDENTE,
)
class TestEdicaoProdutoSQLIsolada(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )
        validar_identidade_banco(cls.url_teste_validada)

    def setUp(self):
        from uuid import uuid4

        from sqlalchemy import create_engine, event, text
        from sqlalchemy.orm import Session

        from app.db.base import Base
        from app.repositories.produto_sql import RepositorioProdutoSQL

        self._engine_base = create_engine(self.url_teste_validada)
        self.schema = f"teste_edicao_produto_{uuid4().hex}"
        self.schema_sql = self._engine_base.dialect.identifier_preparer.quote(
            self.schema
        )
        schema_criado = False
        try:
            with self._engine_base.begin() as conexao:
                porta = conexao.scalar(text("SELECT inet_server_port()"))
                self.assertEqual(porta, PORTA_TESTE_POSTGRES)
                existe = conexao.scalar(
                    text(
                        "SELECT EXISTS (SELECT 1 FROM pg_namespace "
                        "WHERE nspname = :schema)"
                    ),
                    {"schema": self.schema},
                )
                self.assertFalse(existe)
                conexao.execute(text(f"CREATE SCHEMA {self.schema_sql}"))
                schema_criado = True
                conexao.execute(
                    text(f"SET search_path TO {self.schema_sql}, public")
                )

            def validar_porta(dbapi_connection, _record):
                cursor = dbapi_connection.cursor()
                cursor.execute("SELECT inet_server_port()")
                porta_conexao = cursor.fetchone()[0]
                if porta_conexao != PORTA_TESTE_POSTGRES:
                    raise RuntimeError(
                        "Conexao SQL fora da porta exclusiva de testes."
                    )
                dbapi_connection.commit()

            event.listen(self._engine_base, "connect", validar_porta)
            self.engine = self._engine_base.execution_options(
                schema_translate_map={None: self.schema}
            )
            Base.metadata.create_all(self.engine)
            self.sessao = Session(self.engine)
            self.repositorio = RepositorioProdutoSQL(self.sessao)
        except Exception:
            try:
                if schema_criado:
                    with self._engine_base.begin() as conexao:
                        conexao.execute(
                            text(
                                f"DROP SCHEMA IF EXISTS {self.schema_sql} CASCADE"
                            )
                        )
            finally:
                self._engine_base.dispose()
            raise

    def tearDown(self):
        from sqlalchemy import text

        self.sessao.close()
        try:
            with self._engine_base.begin() as conexao:
                conexao.execute(
                    text(f"DROP SCHEMA IF EXISTS {self.schema_sql} CASCADE")
                )
            with self._engine_base.connect() as conexao:
                porta = conexao.scalar(text("SELECT inet_server_port()"))
                existe = conexao.scalar(
                    text(
                        "SELECT EXISTS (SELECT 1 FROM pg_namespace "
                        "WHERE nspname = :schema)"
                    ),
                    {"schema": self.schema},
                )
            self.assertEqual(porta, PORTA_TESTE_POSTGRES)
            self.assertFalse(existe, "Schema temporario permaneceu no banco.")
        finally:
            self._engine_base.dispose()

    def test_atualizar_persiste_campos_alterados_e_preserva_os_demais(self):
        from sqlalchemy import text
        from sqlalchemy.orm import Session

        from app.models.produto import Produto

        porta = self.sessao.scalar(text("SELECT inet_server_port()"))
        self.assertEqual(porta, PORTA_TESTE_POSTGRES)
        criado = self.repositorio.criar({
            "nome": "Farol original",
            "sku": "FAROL-ORIGINAL-001",
            "codigo_barras": "7891234567890",
            "descricao": "Descricao que deve ser preservada",
            "categoria_id": None,
            "marca_id": None,
            "fabricante_id": None,
        })
        dados_atualizados = {
            "nome": "Farol atualizado",
            "sku": "FAROL-ATUALIZADO-001",
            "codigo_barras": "7891234567890",
            "descricao": "Descricao que deve ser preservada",
            "categoria_id": None,
            "marca_id": None,
            "fabricante_id": None,
        }

        atualizado = self.repositorio.atualizar(
            criado["id"], dados_atualizados, usuario_id=None
        )
        with Session(self.engine) as sessao_leitura:
            persistido = sessao_leitura.get(Produto, criado["id"])

        self.assertEqual(atualizado["nome"], "Farol atualizado")
        self.assertEqual(atualizado["sku"], "FAROL-ATUALIZADO-001")
        self.assertEqual(persistido.nome, "Farol atualizado")
        self.assertEqual(persistido.sku, "FAROL-ATUALIZADO-001")
        self.assertEqual(persistido.codigo_barras, "7891234567890")
        self.assertEqual(
            persistido.descricao, "Descricao que deve ser preservada"
        )
        self.assertIsNone(persistido.categoria_id)
        self.assertIsNone(persistido.marca_id)
        self.assertIsNone(persistido.fabricante_id)


if __name__ == "__main__":
    unittest.main()
