import sys
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_produto_sql import (
    AMBIENTE_INICIAL,
    MOTIVO_PENDENTE,
    TEM_PSYCOPG,
    TEM_SQLALCHEMY,
    TESTES_BANCO_HABILITADOS,
    URL_TESTE,
    validar_identidade_banco,
    validar_url_de_teste,
)

from app.config import carregar_configuracao
from app.repositories.identidade_repository import (
    UltimoAdministradorAtivoError,
    UsuarioDuplicadoError,
)
from app.services.autorizacao import (
    PERMISSOES_ADMINISTRADOR,
    PERMISSOES_OPERADOR,
)
from app.services.seguranca import gerar_token, hash_senha, hash_token, verificar_senha


@unittest.skipUnless(
    TEM_SQLALCHEMY and TEM_PSYCOPG and URL_TESTE and TESTES_BANCO_HABILITADOS,
    MOTIVO_PENDENTE,
)
class TestRepositorioIdentidadeSQL(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )
        validar_identidade_banco(cls.url_teste_validada)

    def setUp(self):
        from sqlalchemy import create_engine, text
        from sqlalchemy.orm import Session

        from app.db.base import Base
        from app.models import identidade  # noqa: F401
        from app.repositories.identidade_sql import RepositorioIdentidadeSQL

        self.engine = create_engine(self.url_teste_validada)
        Base.metadata.create_all(self.engine)
        self.sessao = Session(self.engine)

        self.sessao.execute(text("DELETE FROM sessoes"))
        self.sessao.execute(text("DELETE FROM tentativas_login"))
        self.sessao.execute(text("DELETE FROM usuarios"))
        self.sessao.execute(text("DELETE FROM papel_permissao"))
        self.sessao.execute(text("DELETE FROM permissoes"))
        self.sessao.execute(text("DELETE FROM papeis"))
        self.sessao.commit()
        permissoes = sorted(PERMISSOES_ADMINISTRADOR | PERMISSOES_OPERADOR)
        operador = ", ".join(f"'{codigo}'" for codigo in sorted(PERMISSOES_OPERADOR))
        self.sessao.execute(text("""
            INSERT INTO papeis (codigo) VALUES ('administrador'), ('operador');
        """))
        self.sessao.execute(
            text("INSERT INTO permissoes (codigo) VALUES (:codigo)"),
            [{"codigo": codigo} for codigo in permissoes],
        )
        self.sessao.execute(text(f"""
            INSERT INTO papel_permissao (papel_id, permissao_id)
            SELECT p.id, q.id FROM papeis p CROSS JOIN permissoes q
            WHERE p.codigo = 'administrador';
            INSERT INTO papel_permissao (papel_id, permissao_id)
            SELECT p.id, q.id FROM papeis p CROSS JOIN permissoes q
            WHERE p.codigo = 'operador'
              AND q.codigo IN ({operador});
        """))
        self.sessao.commit()

        self.repositorio = RepositorioIdentidadeSQL(self.sessao)

    def tearDown(self):
        self.sessao.close()
        self.engine.dispose()

    def test_semente_de_permissoes_corresponde_aos_papeis(self):
        from sqlalchemy import text

        consulta = (
            "SELECT q.codigo FROM papeis p "
            "JOIN papel_permissao pq ON pq.papel_id = p.id "
            "JOIN permissoes q ON q.id = pq.permissao_id "
            "WHERE p.codigo = :papel"
        )
        permissoes_admin = {
            nome
            for (nome,) in self.sessao.execute(
                text(consulta), {"papel": "administrador"}
            )
        }
        permissoes_operador = {
            nome
            for (nome,) in self.sessao.execute(
                text(consulta), {"papel": "operador"}
            )
        }

        self.assertEqual(
            permissoes_admin,
            set(PERMISSOES_ADMINISTRADOR),
        )
        self.assertEqual(
            permissoes_operador, set(PERMISSOES_OPERADOR)
        )

    def test_criar_usuario_armazena_hash_e_sessao_valida(self):
        senha_hash = hash_senha("Senha@123")
        criado = self.repositorio.criar_usuario(
            "sql-user", senha_hash, "operador"
        )
        token = gerar_token()
        expira_em = datetime.now(timezone.utc) + timedelta(minutes=30)
        self.repositorio.criar_sessao(
            criado["id"], hash_token(token), expira_em
        )

        encontrado = self.repositorio.buscar_usuario_por_login("sql-user")
        sessao = self.repositorio.buscar_sessao_valida(hash_token(token))

        self.assertNotEqual(encontrado["senha_hash"], "Senha@123")
        self.assertTrue(verificar_senha(encontrado["senha_hash"], "Senha@123"))
        self.assertIsNotNone(sessao)
        self.assertEqual(sessao["usuario"]["login"], "sql-user")
        self.assertEqual(
            sessao["usuario"]["permissoes"],
            set(PERMISSOES_OPERADOR),
        )

    def test_desativar_usuario_revoga_sessao_existente(self):
        criado = self.repositorio.criar_usuario(
            "sql-user", hash_senha("Senha@123"), "operador"
        )
        token = gerar_token()
        self.repositorio.criar_sessao(
            criado["id"],
            hash_token(token),
            datetime.now(timezone.utc) + timedelta(minutes=30),
        )

        self.repositorio.definir_ativo(criado["id"], False)

        self.assertIsNone(
            self.repositorio.buscar_sessao_valida(hash_token(token))
        )

    def test_login_duplicado_levanta_erro(self):
        self.repositorio.criar_usuario(
            "sql-user", hash_senha("Senha@123"), "operador"
        )

        with self.assertRaises(UsuarioDuplicadoError):
            self.repositorio.criar_usuario(
                "sql-user", hash_senha("Senha@123"), "operador"
            )

    def test_alterar_papel_revoga_sessao_existente(self):
        criado = self.repositorio.criar_usuario(
            "sql-user", hash_senha("Senha@123"), "operador"
        )
        token = gerar_token()
        self.repositorio.criar_sessao(
            criado["id"],
            hash_token(token),
            datetime.now(timezone.utc) + timedelta(minutes=30),
        )
        self.repositorio.criar_usuario(
            "sql-admin", hash_senha("SenhaAdmin@123"), "administrador"
        )

        self.repositorio.alterar_papel(criado["id"], "administrador")

        self.assertIsNone(
            self.repositorio.buscar_sessao_valida(hash_token(token))
        )

    def test_definir_senha_revoga_sessao_existente(self):
        criado = self.repositorio.criar_usuario(
            "sql-user", hash_senha("Senha@123"), "operador"
        )
        token = gerar_token()
        self.repositorio.criar_sessao(
            criado["id"],
            hash_token(token),
            datetime.now(timezone.utc) + timedelta(minutes=30),
        )

        self.repositorio.definir_senha(
            criado["id"], hash_senha("SenhaNova@456")
        )

        self.assertIsNone(
            self.repositorio.buscar_sessao_valida(hash_token(token))
        )

    def test_rebaixar_ultimo_admin_levanta_erro_sem_alterar(self):
        admin = self.repositorio.criar_usuario(
            "sql-admin", hash_senha("SenhaAdmin@123"), "administrador"
        )

        with self.assertRaises(UltimoAdministradorAtivoError):
            self.repositorio.atualizar_usuario(
                admin["id"], papel="operador"
            )

        atual = self.repositorio.buscar_usuario_por_id(admin["id"])
        self.assertEqual(atual["papel"], "administrador")

    def test_concorrencia_nao_deixa_sistema_sem_administrador(self):
        from sqlalchemy.orm import Session

        from app.repositories.identidade_sql import RepositorioIdentidadeSQL

        admin_a = self.repositorio.criar_usuario(
            "sql-admin-a", hash_senha("SenhaA@123"), "administrador"
        )
        admin_b = self.repositorio.criar_usuario(
            "sql-admin-b", hash_senha("SenhaB@123"), "administrador"
        )
        barreira = threading.Barrier(2)
        resultados = []
        trava = threading.Lock()

        def rebaixar(usuario_id):
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioIdentidadeSQL(sessao)
                barreira.wait(timeout=10)
                try:
                    repositorio.atualizar_usuario(
                        usuario_id, papel="operador"
                    )
                    resultado = "ok"
                except UltimoAdministradorAtivoError:
                    resultado = "conflito"
            finally:
                sessao.close()
            with trava:
                resultados.append(resultado)

        threads = [
            threading.Thread(target=rebaixar, args=(admin_a["id"],)),
            threading.Thread(target=rebaixar, args=(admin_b["id"],)),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)

        self.assertEqual(sorted(resultados), ["conflito", "ok"])
        self.assertEqual(
            self.repositorio.contar_administradores_ativos(), 1
        )

    def test_limitador_de_login_e_compartilhado_entre_sessoes(self):
        from sqlalchemy.orm import Session

        from app.repositories.identidade_sql import RepositorioIdentidadeSQL

        chave = "sql-user|127.0.0.1"
        outra_sessao = Session(self.engine)
        try:
            outro = RepositorioIdentidadeSQL(outra_sessao)
            for _ in range(5):
                self.repositorio.registrar_falha_login(chave)

            self.assertFalse(outro.pode_tentar_login(chave))

            outro.limpar_falhas_login(chave)
            self.assertTrue(self.repositorio.pode_tentar_login(chave))
        finally:
            outra_sessao.close()

    def test_tentativas_expiradas_nao_bloqueiam_novo_login(self):
        from sqlalchemy import text

        chave = "sql-user|127.0.0.1"
        for _ in range(5):
            self.repositorio.registrar_falha_login(chave)
        self.assertFalse(self.repositorio.pode_tentar_login(chave))

        antigo = datetime.now(timezone.utc) - timedelta(hours=1)
        self.sessao.execute(
            text(
                "UPDATE tentativas_login SET instante = :instante"
            ),
            {"instante": antigo},
        )
        self.sessao.commit()

        self.assertTrue(self.repositorio.pode_tentar_login(chave))


@unittest.skipUnless(
    TEM_SQLALCHEMY and TEM_PSYCOPG and URL_TESTE and TESTES_BANCO_HABILITADOS,
    MOTIVO_PENDENTE,
)
class TestConcorrenciaLoginPostgreSQL(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )
        validar_identidade_banco(cls.url_teste_validada)

    def setUp(self):
        from sqlalchemy import MetaData, create_engine, text
        from app.models.identidade import TentativaLogin

        self.engine = create_engine(
            self.url_teste_validada, pool_size=10, max_overflow=0
        )
        self.schema = f"teste_login_{uuid4().hex}"
        self.schema_sql = self.engine.dialect.identifier_preparer.quote(
            self.schema
        )
        schema_criado = False
        try:
            with self.engine.begin() as conexao:
                conexao.execute(text(f"CREATE SCHEMA {self.schema_sql}"))
                schema_criado = True
                metadados = MetaData()
                TentativaLogin.__table__.to_metadata(
                    metadados, schema=self.schema
                )
                metadados.create_all(conexao)
        except Exception:
            try:
                if schema_criado:
                    with self.engine.begin() as conexao:
                        conexao.execute(
                            text(
                                f"DROP SCHEMA IF EXISTS {self.schema_sql} CASCADE"
                            )
                        )
            finally:
                self.engine.dispose()
            raise

    def tearDown(self):
        from sqlalchemy import text

        try:
            with self.engine.begin() as conexao:
                conexao.execute(
                    text(f"DROP SCHEMA IF EXISTS {self.schema_sql} CASCADE")
                )
        finally:
            self.engine.dispose()

    def test_limite_login_serializa_falhas_concorrentes_no_postgresql(self):
        from sqlalchemy import text
        from sqlalchemy.orm import Session

        from app.repositories.identidade_sql import RepositorioIdentidadeSQL

        quantidade = 10
        barreira = threading.Barrier(quantidade)
        chave = f"teste-concorrencia-{uuid4()}|127.0.0.1"
        resultados = []
        portas_conexao = []
        erros = []
        trava = threading.Lock()

        def tentar():
            sessao = Session(self.engine)
            repositorio = RepositorioIdentidadeSQL(sessao)
            try:
                sessao.execute(text(f"SET search_path TO {self.schema_sql}, public"))
                porta = sessao.scalar(text("SELECT inet_server_port()"))
                with trava:
                    portas_conexao.append(porta)
                barreira.wait(timeout=20)
                repositorio.bloquear_tentativas_login(chave)
                try:
                    permitido = repositorio.pode_tentar_login(chave)
                    if permitido:
                        repositorio.registrar_falha_login(chave)
                    with trava:
                        resultados.append(permitido)
                finally:
                    repositorio.desbloquear_tentativas_login(chave)
            except Exception as erro:
                with trava:
                    erros.append(erro)
            finally:
                repositorio.fechar()
                sessao.close()

        threads = [threading.Thread(target=tentar) for _ in range(quantidade)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertFalse(any(thread.is_alive() for thread in threads))
        self.assertEqual(erros, [])
        self.assertEqual(resultados.count(True), 5)
        self.assertEqual(resultados.count(False), 5)
        self.assertEqual(portas_conexao, [55432] * quantidade)


if __name__ == "__main__":
    unittest.main()
