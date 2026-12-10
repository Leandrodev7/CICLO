import sys
import unittest
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tests.test_produto_sql import UrlTesteInvalidaError, validar_url_de_teste


class TestValidacaoUrlDeTeste(unittest.TestCase):

    def setUp(self):
        self.url_dev = (
            "postgresql+psycopg://macchina:senha@localhost:5432/macchina_engine"
        )

    def test_url_valida_e_aceita(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "macchina_engine_teste"
        )

        self.assertEqual(validar_url_de_teste(url, self.url_dev), url)

    def test_url_ausente_e_rejeitada(self):
        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste("", self.url_dev)

    def test_url_igual_a_do_desenvolvimento_e_rejeitada(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, url)

    def test_banco_com_nome_incorreto_e_rejeitado(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "macchina_engine"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_url_com_formato_invalido_e_rejeitada(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:porta/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_url_com_senha_especial_e_aceita(self):
        url = (
            "postgresql+psycopg://macchina:p%40ss%23local@127.0.0.1:55432/"
            "macchina_engine_teste"
        )

        resultado = validar_url_de_teste(url, self.url_dev)

        self.assertEqual(resultado, url)
        self.assertEqual(unquote(urlparse(resultado).password), "p@ss#local")

    def test_host_remoto_e_rejeitado(self):
        url = (
            "postgresql+psycopg://macchina:senha@servidor.remote:55432/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_url_sem_porta_e_rejeitada(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_alias_de_host_local_aponta_mesmo_banco_e_rejeitado(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "macchina_engine_teste"
        )
        dev = (
            "postgresql+psycopg://macchina:outrasenha@127.0.0.1:55432/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, dev)

    def test_porta_5432_e_rejeitada_para_testes(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:5432/"
            "macchina_engine_teste"
        )
        dev = (
            "postgresql+psycopg://macchina:outrasenha@localhost/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, dev)

    def test_portas_diferentes_de_55432_sao_rejeitadas(self):
        for porta in (5432, 5433, 5434, 55433):
            with self.subTest(porta=porta):
                url = (
                    f"postgresql+psycopg://macchina:senha@localhost:{porta}/"
                    "macchina_engine_teste"
                )
                with self.assertRaises(UrlTesteInvalidaError):
                    validar_url_de_teste(url, self.url_dev)

    def test_url_com_parametros_de_consulta_e_rejeitada(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "macchina_engine_teste?host=servidor.remote"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_url_com_params_no_caminho_e_rejeitada(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "macchina_engine_teste;host=servidor.remote"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_url_com_barras_duplicadas_no_caminho_e_rejeitada(self):
        url = (
            "postgresql+psycopg://macchina:senha@localhost:55432/"
            "//macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_url_sem_usuario_e_rejeitada(self):
        url = (
            "postgresql+psycopg://:senha@localhost:55432/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)

    def test_driver_incorreto_e_rejeitado(self):
        url = (
            "postgresql://macchina:senha@localhost:55432/"
            "macchina_engine_teste"
        )

        with self.assertRaises(UrlTesteInvalidaError):
            validar_url_de_teste(url, self.url_dev)


if __name__ == "__main__":
    unittest.main()
