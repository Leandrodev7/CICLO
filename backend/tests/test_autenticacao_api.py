import sys
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    exigir_produto_criar,
    exigir_produto_ler,
    exigir_usuario_gerenciar,
    obter_repositorio,
    obter_repositorio_identidade,
)
from app.cli import criar_administrador, recuperar_administrativo
from app.main import app
from app.repositories.identidade_repository import (
    RepositorioIdentidadeEmMemoria,
    UltimoAdministradorAtivoError,
)
from app.repositories.produto_repository import RepositorioProdutoEmMemoria
from app.schemas.identidade import (
    CriarUsuarioRequest,
    LoginRequest,
)
from app.services.autorizacao import (
    PERMISSOES_ADMINISTRADOR,
    PERMISSOES_OPERADOR,
)
from app.services.seguranca import (
    LimitadorTentativas,
    gerar_token,
    hash_senha,
    hash_token,
    verificar_senha,
)


client = TestClient(app)

ADMIN = {
    "id": 1,
    "login": "admin",
    "permissoes": set(PERMISSOES_ADMINISTRADOR),
}
OPERADOR = {
    "id": 2,
    "login": "operador",
    "permissoes": set(PERMISSOES_OPERADOR),
}


def usuario_com_permissao(usuario):
    return lambda: usuario


class TestSeguranca(unittest.TestCase):

    def test_hash_argon2id_e_verificacao(self):
        primeiro = hash_senha("Senha@123")
        segundo = hash_senha("Senha@123")

        self.assertTrue(primeiro.startswith("$argon2id$"))
        self.assertNotIn("Senha@123", primeiro)
        self.assertNotEqual(primeiro, segundo)
        self.assertTrue(verificar_senha(primeiro, "Senha@123"))
        self.assertFalse(verificar_senha(primeiro, "senha-errada"))

    def test_token_opaco_e_hash(self):
        token = gerar_token()

        self.assertGreaterEqual(len(token), 32)
        self.assertNotEqual(token, hash_token(token))
        self.assertEqual(len(hash_token(token)), 64)
        self.assertEqual(hash_token(token), hash_token(token))


class TestLimitadorTentativas(unittest.TestCase):

    def test_pode_tentar_nao_retem_chave_sem_falhas(self):
        limitador = LimitadorTentativas()

        self.assertTrue(limitador.pode_tentar("usuario|127.0.0.1"))
        self.assertEqual(limitador._tentativas, {})

    def test_chaves_sao_limitadas_para_evitar_crescimento_ilimitado(self):
        limitador = LimitadorTentativas(limite_chaves=10)

        for indice in range(50):
            limitador.registrar_falha(f"usuario{indice}|127.0.0.1")

        self.assertLessEqual(len(limitador._tentativas), 10)

    def test_limitador_pertence_ao_repositorio_nao_ao_processo(self):
        primeiro = RepositorioIdentidadeEmMemoria()
        segundo = RepositorioIdentidadeEmMemoria()
        chave = "usuario|127.0.0.1"

        for _ in range(5):
            primeiro.registrar_falha_login(chave)

        self.assertFalse(primeiro.pode_tentar_login(chave))
        self.assertTrue(segundo.pode_tentar_login(chave))

    def test_repositorio_memoria_serializa_decisao_e_registro(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        chave = "login-concorrente|127.0.0.1"
        barreira = threading.Barrier(10)
        resultados = []
        trava = threading.Lock()

        def tentar():
            barreira.wait(timeout=10)
            repositorio.bloquear_tentativas_login(chave)
            try:
                permitido = repositorio.pode_tentar_login(chave)
                if permitido:
                    repositorio.registrar_falha_login(chave)
                with trava:
                    resultados.append(permitido)
            finally:
                repositorio.desbloquear_tentativas_login(chave)

        threads = [threading.Thread(target=tentar) for _ in range(10)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=15)

        self.assertFalse(any(thread.is_alive() for thread in threads))
        self.assertEqual(resultados.count(True), 5)
        self.assertEqual(resultados.count(False), 5)


class TestSchemasIdentidade(unittest.TestCase):

    def test_login_aceita_email_valido_e_normaliza_caixa(self):
        dados = LoginRequest(login="Pecas+Loja@Example.com", senha="x")

        self.assertEqual(dados.login, "pecas+loja@example.com")

    def test_login_aceita_nome_de_usuario(self):
        dados = LoginRequest(login="Operador_01", senha="x")

        self.assertEqual(dados.login, "operador_01")

    def test_cadastro_continua_rejeitando_email_como_nome_de_usuario(self):
        with self.assertRaises(ValueError):
            CriarUsuarioRequest(
                login="pecas@example.com",
                senha="Senha@123",
                papel="operador",
            )

    def test_senha_fraca_e_rejeitada(self):
        with self.assertRaises(ValueError):
            CriarUsuarioRequest(
                login="operador", senha="123", papel="operador"
            )

        with self.assertRaises(ValueError):
            CriarUsuarioRequest(
                login="operador", senha="Senha123", papel="operador"
            )

    def test_campos_extras_sao_rejeitados(self):
        with self.assertRaises(ValueError):
            CriarUsuarioRequest(
                login="operador",
                senha="Senha@123",
                papel="operador",
                ativo=True,
            )


class TestLoginAPI(unittest.TestCase):

    def setUp(self):
        self.repositorio = RepositorioIdentidadeEmMemoria()
        self.repositorio.criar_usuario(
            "admin", hash_senha("SenhaAdmin@123"), "administrador"
        )
        self.repositorio.criar_usuario(
            "operador", hash_senha("SenhaOperador@123"), "operador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: self.repositorio
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_login_valido_retorna_token_sem_segredo(self):
        resposta = client.post(
            "/api/auth/login",
            json={"login": "admin", "senha": "SenhaAdmin@123"},
        )

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        self.assertEqual(corpo["tipo"], "Bearer")
        self.assertTrue(corpo["token"])
        self.assertTrue(corpo["expira_em"])
        self.assertNotIn("SenhaAdmin@123", resposta.text)
        self.assertNotIn(corpo["token"], resposta.text.replace(corpo["token"], "", 1))
        sessao = self.repositorio.buscar_sessao_valida(hash_token(corpo["token"]))
        self.assertIsNotNone(sessao)

    def test_login_valido_por_email_retorna_token(self):
        self.repositorio.criar_usuario(
            "pecas@example.com",
            hash_senha("SenhaEmail@123"),
            "operador",
        )

        resposta = client.post(
            "/api/auth/login",
            json={"login": "Pecas@Example.com", "senha": "SenhaEmail@123"},
        )

        self.assertEqual(resposta.status_code, 200)
        sessao = self.repositorio.buscar_sessao_valida(
            hash_token(resposta.json()["token"])
        )
        self.assertIsNotNone(sessao)

    def test_login_senha_errada_e_usuario_inexistente_sao_iguais(self):
        errada = client.post(
            "/api/auth/login",
            json={"login": "admin", "senha": "SenhaErrada@123"},
        )
        inexistente = client.post(
            "/api/auth/login",
            json={"login": "usuario_inexistente", "senha": "SenhaErrada@123"},
        )

        self.assertEqual(errada.status_code, 401)
        self.assertEqual(inexistente.status_code, 401)
        self.assertEqual(errada.json(), inexistente.json())
        self.assertEqual(
            errada.json()["detail"][0]["msg"], "Credenciais inválidas."
        )

    def test_login_de_usuario_inativo_e_generico(self):
        self.repositorio.definir_ativo(2, False)
        resposta = client.post(
            "/api/auth/login",
            json={"login": "operador", "senha": "SenhaOperador@123"},
        )

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(
            resposta.json()["detail"][0]["msg"], "Credenciais inválidas."
        )

    def test_tentativas_abusive_sao_limitadas(self):
        for _ in range(5):
            client.post(
                "/api/auth/login",
                json={"login": "admin", "senha": "SenhaErrada@123"},
            )

        resposta = client.post(
            "/api/auth/login",
            json={"login": "admin", "senha": "SenhaAdmin@123"},
        )

        self.assertEqual(resposta.status_code, 429)
        self.assertEqual(
            resposta.json()["detail"][0]["msg"],
            "Muitas tentativas. Tente novamente mais tarde.",
        )

    def test_logout_revoga_sessao(self):
        login = client.post(
            "/api/auth/login",
            json={"login": "operador", "senha": "SenhaOperador@123"},
        )
        token = login.json()["token"]

        antes = client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
        )
        self.assertEqual(antes.status_code, 200)

        saida = client.post(
            "/api/auth/logout", headers={"Authorization": f"Bearer {token}"}
        )
        self.assertEqual(saida.status_code, 204)

        depois = client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
        )
        self.assertEqual(depois.status_code, 401)

    def test_token_invalido_retorna_401(self):
        app.dependency_overrides[obter_repositorio] = (
            lambda: RepositorioProdutoEmMemoria()
        )
        resposta = client.get(
            "/api/produtos/", headers={"Authorization": "Bearer token-invalido"}
        )

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")

    def test_me_retorna_usuario_sem_hash(self):
        login = client.post(
            "/api/auth/login",
            json={"login": "operador", "senha": "SenhaOperador@123"},
        )
        token = login.json()["token"]

        resposta = client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
        )

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        self.assertEqual(corpo["login"], "operador")
        self.assertEqual(corpo["papel"], "operador")
        self.assertNotIn("senha_hash", corpo)
        self.assertNotIn("token", corpo)

    def test_usuario_desativado_nao_acessa_com_token_valido(self):
        login = client.post(
            "/api/auth/login",
            json={"login": "operador", "senha": "SenhaOperador@123"},
        )
        token = login.json()["token"]
        self.repositorio.definir_ativo(2, False)

        app.dependency_overrides[obter_repositorio] = (
            lambda: RepositorioProdutoEmMemoria()
        )
        resposta = client.get(
            "/api/produtos/", headers={"Authorization": f"Bearer {token}"}
        )

        self.assertEqual(resposta.status_code, 401)


class TestMensagemDeValidacao(unittest.TestCase):

    def setUp(self):
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_prefixo_value_error_nao_vaza_para_o_usuario(self):
        resposta = client.post(
            "/api/auth/login",
            json={"login": "invalido!!", "senha": "x"},
        )

        self.assertEqual(resposta.status_code, 422)
        mensagem = resposta.json()["detail"][0]["msg"]
        self.assertNotIn("Value error", mensagem)
        self.assertTrue(mensagem)

    def test_mensagem_padrao_permanece_intacta(self):
        resposta = client.post(
            "/api/auth/login",
            json={"login": "ab", "senha": "x"},
        )

        self.assertEqual(resposta.status_code, 422)
        mensagem = resposta.json()["detail"][0]["msg"]
        self.assertNotIn("Value error", mensagem)
        self.assertTrue(mensagem)


class TestTrocaSenhaObrigatoria(unittest.TestCase):

    def setUp(self):
        self.repositorio = RepositorioIdentidadeEmMemoria()
        self.repositorio.criar_usuario(
            "admin", hash_senha("SenhaAdmin@123"), "administrador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[obter_repositorio] = (
            lambda: RepositorioProdutoEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def _autenticado(self, token):
        return {"Authorization": f"Bearer {token}"}

    def _login(self, login, senha):
        return client.post(
            "/api/auth/login",
            json={"login": login, "senha": senha},
        )

    def test_conta_criada_pela_api_precisa_trocar_a_senha(self):
        token_admin = self._login("admin", "SenhaAdmin@123").json()["token"]

        criado = client.post(
            "/api/usuarios/",
            json={"login": "novo", "senha": "Senha@123", "papel": "operador"},
            headers=self._autenticado(token_admin),
        )
        self.assertEqual(criado.status_code, 201)
        self.assertTrue(criado.json()["deve_trocar_senha"])

        login = self._login("novo", "Senha@123")
        self.assertEqual(login.status_code, 200)
        self.assertTrue(login.json()["deve_trocar_senha"])
        token = login.json()["token"]

        bloqueado = client.get(
            "/api/produtos/", headers=self._autenticado(token)
        )
        self.assertEqual(bloqueado.status_code, 403)
        detalhe = bloqueado.json()["detail"][0]
        self.assertEqual(detalhe["type"], "password_change_required")

        errado = client.post(
            "/api/auth/trocar-senha",
            json={"senha_atual": "Errada@123", "nova_senha": "SenhaNova@456"},
            headers=self._autenticado(token),
        )
        self.assertEqual(errado.status_code, 400)

        igual = client.post(
            "/api/auth/trocar-senha",
            json={"senha_atual": "Senha@123", "nova_senha": "Senha@123"},
            headers=self._autenticado(token),
        )
        self.assertEqual(igual.status_code, 400)

        trocado = client.post(
            "/api/auth/trocar-senha",
            json={"senha_atual": "Senha@123", "nova_senha": "SenhaNova@456"},
            headers=self._autenticado(token),
        )
        self.assertEqual(trocado.status_code, 200)
        self.assertFalse(trocado.json()["deve_trocar_senha"])
        novo_token = trocado.json()["token"]

        self.assertEqual(
            client.get(
                "/api/auth/me", headers=self._autenticado(token)
            ).status_code,
            401,
        )
        self.assertEqual(
            client.get(
                "/api/produtos/", headers=self._autenticado(novo_token)
            ).status_code,
            200,
        )

        self.assertEqual(self._login("novo", "Senha@123").status_code, 401)
        novo_login = self._login("novo", "SenhaNova@456")
        self.assertEqual(novo_login.status_code, 200)
        self.assertFalse(novo_login.json()["deve_trocar_senha"])

    def test_conta_preexistente_nao_e_obrigada_a_trocar(self):
        login = self._login("admin", "SenhaAdmin@123")

        self.assertEqual(login.status_code, 200)
        self.assertFalse(login.json()["deve_trocar_senha"])


class TestAutorizacaoAPI(unittest.TestCase):

    def setUp(self):
        app.dependency_overrides[obter_repositorio] = (
            lambda: RepositorioProdutoEmMemoria()
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_rota_sem_token_retorna_401(self):
        resposta = client.get("/api/produtos/")

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")
        self.assertEqual(set(resposta.json()["detail"][0]), {"type", "loc", "msg"})

    def test_usuario_com_permissao_acessa(self):
        app.dependency_overrides[exigir_produto_ler] = usuario_com_permissao(OPERADOR)

        resposta = client.get("/api/produtos/")

        self.assertEqual(resposta.status_code, 200)

    def test_usuario_sem_permissao_retorna_403(self):
        sem_permissao = {"id": 3, "login": "visitante", "permissoes": set()}
        app.dependency_overrides[exigir_produto_ler] = usuario_com_permissao(
            sem_permissao
        )

        resposta = client.get("/api/produtos/")

        self.assertEqual(resposta.status_code, 403)
        self.assertEqual(set(resposta.json()["detail"][0]), {"type", "loc", "msg"})

    def test_operador_nao_pode_gerenciar_usuarios(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(
            OPERADOR
        )

        resposta = client.post(
            "/api/usuarios/",
            json={"login": "novo", "senha": "Senha@123", "papel": "operador"},
        )

        self.assertEqual(resposta.status_code, 403)

    def test_admin_cria_usuario_com_senha_hash(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        resposta = client.post(
            "/api/usuarios/",
            json={"login": "novo", "senha": "Senha@123", "papel": "operador"},
        )

        self.assertEqual(resposta.status_code, 201)
        self.assertNotIn("senha", resposta.json())
        usuario = repositorio.buscar_usuario_por_login("novo")
        self.assertTrue(usuario["senha_hash"].startswith("$argon2id$"))

    def test_usuario_duplicado_retorna_409(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        repositorio.criar_usuario(
            "novo", hash_senha("Senha@123"), "operador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        resposta = client.post(
            "/api/usuarios/",
            json={"login": "novo", "senha": "Senha@123", "papel": "operador"},
        )

        self.assertEqual(resposta.status_code, 409)

    def test_admin_pode_desativar_operador(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        repositorio.criar_usuario(
            "operador", hash_senha("Senha@123"), "operador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        resposta = client.patch("/api/usuarios/1", json={"ativo": False})

        self.assertEqual(resposta.status_code, 200)
        self.assertFalse(resposta.json()["ativo"])
        self.assertNotIn("senha_hash", resposta.text)

    def test_rebaixar_admin_revoga_sessao_existente(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        repositorio.criar_usuario(
            "admin", hash_senha("SenhaAdmin@123"), "administrador"
        )
        repositorio.criar_usuario(
            "admin2", hash_senha("SenhaAdmin2@123"), "administrador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        login = client.post(
            "/api/auth/login",
            json={"login": "admin2", "senha": "SenhaAdmin2@123"},
        )
        token = login.json()["token"]

        resposta = client.patch("/api/usuarios/2", json={"papel": "operador"})

        self.assertEqual(resposta.status_code, 200)
        self.assertNotIn("senha_hash", resposta.text)
        antigo = client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
        )
        self.assertEqual(antigo.status_code, 401)

    def test_lista_de_usuarios_nao_expoe_hash(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        repositorio.criar_usuario(
            "admin", hash_senha("Senha@123"), "administrador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        resposta = client.get("/api/usuarios/")

        self.assertEqual(resposta.status_code, 200)
        self.assertNotIn("senha_hash", resposta.text)

    def test_detalhe_de_usuario_nao_expoe_hash(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        repositorio.criar_usuario(
            "admin", hash_senha("Senha@123"), "administrador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        resposta = client.get("/api/usuarios/1")

        self.assertEqual(resposta.status_code, 200)
        self.assertNotIn("senha_hash", resposta.text)
        self.assertNotIn("token", resposta.text)

    def test_admin_nao_pode_desativar_ultimo_administrador(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        repositorio.criar_usuario(
            "admin", hash_senha("Senha@123"), "administrador"
        )
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(ADMIN)

        resposta = client.patch("/api/usuarios/1", json={"ativo": False})

        self.assertEqual(resposta.status_code, 409)
        self.assertTrue(repositorio.buscar_usuario_por_id(1)["ativo"])

    def test_operador_nao_pode_elevar_proprio_papel(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        app.dependency_overrides[obter_repositorio_identidade] = lambda: repositorio
        app.dependency_overrides[exigir_usuario_gerenciar] = usuario_com_permissao(
            OPERADOR
        )

        resposta = client.patch(
            "/api/usuarios/2", json={"papel": "administrador"}
        )

        self.assertEqual(resposta.status_code, 403)


class TestAdministracaoInicial(unittest.TestCase):

    def test_cli_cria_admin_com_email_sem_enfraquecer_cadastro_comum(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        with patch(
            "app.cli.getpass",
            side_effect=["SenhaAdmin@123", "SenhaAdmin@123"],
        ):
            criado = criar_administrador(repositorio, "Admin@Example.com")

        self.assertTrue(criado)
        usuario = repositorio.buscar_usuario_por_login("admin@example.com")
        self.assertEqual(usuario["papel"], "administrador")
        self.assertEqual(usuario["permissoes"], set(PERMISSOES_ADMINISTRADOR))
        self.assertTrue(verificar_senha(usuario["senha_hash"], "SenhaAdmin@123"))
        with self.assertRaises(ValueError):
            CriarUsuarioRequest(
                login="admin@example.com",
                senha="SenhaAdmin@123",
                papel="administrador",
            )

    def test_cli_cria_admin_com_senha_fornecida_pelo_operador(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        with patch("app.cli.getpass", return_value="SenhaAdmin@123"):
            criado = criar_administrador(repositorio, "admin-local")

        self.assertTrue(criado)
        usuario = repositorio.buscar_usuario_por_login("admin-local")
        self.assertEqual(usuario["papel"], "administrador")
        self.assertTrue(verificar_senha(usuario["senha_hash"], "SenhaAdmin@123"))

    def test_cli_recupera_admin_inativo_e_revoga_sessoes(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        with patch("app.cli.getpass", return_value="SenhaAdmin@123"):
            criar_administrador(repositorio, "admin-local")
        repositorio.criar_usuario(
            "admin-extra", hash_senha("SenhaExtra@123"), "administrador"
        )

        sessao = repositorio.criar_sessao(
            1, hash_token("token-antigo"), "2030-01-01T00:00:00+00:00"
        )
        self.assertIsNotNone(
            repositorio.buscar_sessao_valida(sessao["token_hash"])
        )

        repositorio.definir_ativo(1, False)
        self.assertIsNone(
            repositorio.buscar_sessao_valida(sessao["token_hash"])
        )

        with patch("app.cli.getpass", return_value="SenhaNova@456"):
            recuperado = recuperar_administrativo(repositorio, "admin-local")

        self.assertTrue(recuperado)
        usuario = repositorio.buscar_usuario_por_login("admin-local")
        self.assertTrue(usuario["ativo"])
        self.assertTrue(verificar_senha(usuario["senha_hash"], "SenhaNova@456"))
        self.assertFalse(verificar_senha(usuario["senha_hash"], "SenhaAdmin@123"))
        self.assertIsNone(
            repositorio.buscar_sessao_valida(sessao["token_hash"])
        )

    def test_cli_recusa_segundo_admin_sem_senha_padrao(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        with patch("app.cli.getpass", return_value="SenhaAdmin@123"):
            criar_administrador(repositorio, "admin-local")

        with patch("app.cli.getpass", return_value="SenhaAdmin@123"):
            criado = criar_administrador(repositorio, "outro-admin")

        self.assertFalse(criado)
        self.assertIsNone(repositorio.buscar_usuario_por_login("outro-admin"))


class TestRepositorioIdentidadeEmMemoria(unittest.TestCase):

    def _criar_sessao(self, repositorio, usuario_id, token):
        repositorio.criar_sessao(
            usuario_id,
            hash_token(token),
            datetime.now(timezone.utc) + timedelta(minutes=30),
        )
        return repositorio.buscar_sessao_valida(hash_token(token))

    def test_alterar_papel_revoga_sessoes_anteriores(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        criado = repositorio.criar_usuario(
            "operador", hash_senha("Senha@123"), "operador"
        )
        sessao = self._criar_sessao(repositorio, criado["id"], "token-antigo")
        self.assertIsNotNone(sessao)

        repositorio.alterar_papel(criado["id"], "administrador")

        self.assertIsNone(
            repositorio.buscar_sessao_valida(hash_token("token-antigo"))
        )

    def test_definir_senha_revoga_sessoes_anteriores(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        criado = repositorio.criar_usuario(
            "operador", hash_senha("Senha@123"), "operador"
        )
        sessao = self._criar_sessao(repositorio, criado["id"], "token-antigo")
        self.assertIsNotNone(sessao)

        repositorio.definir_senha(criado["id"], hash_senha("SenhaNova@456"))

        self.assertIsNone(
            repositorio.buscar_sessao_valida(hash_token("token-antigo"))
        )

    def test_definir_senha_limpa_obrigatoriedade_de_troca(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        criado = repositorio.criar_usuario(
            "operador",
            hash_senha("Senha@123"),
            "operador",
            deve_trocar_senha=True,
        )
        self.assertTrue(criado["deve_trocar_senha"])

        atualizado = repositorio.definir_senha(
            criado["id"], hash_senha("SenhaNova@456")
        )

        self.assertFalse(atualizado["deve_trocar_senha"])

    def test_criacao_direta_nao_obriga_troca_por_padrao(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        criado = repositorio.criar_usuario(
            "operador", hash_senha("Senha@123"), "operador"
        )

        self.assertFalse(criado["deve_trocar_senha"])

    def test_rebaixar_ultimo_admin_falha_sem_alterar_estado(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        admin = repositorio.criar_usuario(
            "admin", hash_senha("Senha@123"), "administrador"
        )

        with self.assertRaises(UltimoAdministradorAtivoError):
            repositorio.atualizar_usuario(admin["id"], papel="operador")

        atual = repositorio.buscar_usuario_por_id(admin["id"])
        self.assertEqual(atual["papel"], "administrador")
        self.assertEqual(atual["permissoes"], set(PERMISSOES_ADMINISTRADOR))

    def test_concorrencia_nao_deixa_sistema_sem_administrador(self):
        repositorio = RepositorioIdentidadeEmMemoria()
        admin_a = repositorio.criar_usuario(
            "admin-a", hash_senha("SenhaA@123"), "administrador"
        )
        admin_b = repositorio.criar_usuario(
            "admin-b", hash_senha("SenhaB@123"), "administrador"
        )
        barreira = threading.Barrier(2)
        resultados = []
        trava = threading.Lock()

        def rebaixar(usuario_id):
            barreira.wait(timeout=10)
            try:
                repositorio.atualizar_usuario(usuario_id, papel="operador")
                resultado = "ok"
            except UltimoAdministradorAtivoError:
                resultado = "conflito"
            with trava:
                resultados.append(resultado)

        threads = [
            threading.Thread(target=rebaixar, args=(admin_a["id"],)),
            threading.Thread(target=rebaixar, args=(admin_b["id"],)),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)

        self.assertEqual(sorted(resultados), ["conflito", "ok"])
        self.assertEqual(repositorio.contar_administradores_ativos(), 1)


if __name__ == "__main__":
    unittest.main()
