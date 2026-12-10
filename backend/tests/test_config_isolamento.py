import importlib
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app.config as modulo_config
from app.config import carregar_configuracao, url_para_migracao


class TestIsolamentoConfiguracao(unittest.TestCase):

    def test_carregar_configuracao_nao_chama_load_dotenv(self):
        with patch.object(modulo_config, "load_dotenv") as carregar:
            carregar_configuracao()
            carregar_configuracao()

        self.assertEqual(carregar.call_count, 0)

    def test_load_dotenv_ao_importar_preenche_ambiente_mas_nao_snapshot(self):
        nome = "MACCHINA_TESTE_DOTENV_SENTINELA"
        valor = "carregado_pelo_dotenv"
        ambiente_original = dict(os.environ)
        load_dotenv_real = modulo_config.load_dotenv

        def carregar_falso(*args, **kwargs):
            os.environ[nome] = valor

        try:
            with patch.dict(os.environ, {}, clear=True):
                with patch(
                    "dotenv.load_dotenv", side_effect=carregar_falso
                ) as carregar:
                    importlib.reload(modulo_config)

                carregar.assert_called_once_with(
                    dotenv_path=Path(modulo_config.__file__).resolve().parents[1]
                    / ".env"
                )
                self.assertEqual(os.environ.get(nome), valor)
                self.assertNotIn(nome, modulo_config.AMBIENTE_INICIAL)
        finally:
            with patch.dict(os.environ, ambiente_original, clear=True):
                with patch("dotenv.load_dotenv"):
                    importlib.reload(modulo_config)
            modulo_config.load_dotenv = load_dotenv_real

    def test_ambiente_vazio_nao_e_preenchido_pela_chamada(self):
        with patch.dict(os.environ, {}, clear=True):
            configuracao = carregar_configuracao()
            depois = dict(os.environ)

        self.assertFalse("DATABASE_URL" in depois)
        self.assertFalse("MACCHINA_TEST_DATABASE_URL" in depois)
        self.assertIsNone(configuracao.url)

    def test_variaveis_postgres_sao_usadas_sem_database_url(self):
        variaveis = {
            "POSTGRES_HOST": "localhost",
            "POSTGRES_PORT": "5432",
            "POSTGRES_DB": "macchina_engine",
            "POSTGRES_USER": "macchina",
            "POSTGRES_PASSWORD": "senha_local_de_teste",
        }

        with patch.dict(os.environ, variaveis, clear=True):
            configuracao = carregar_configuracao()
            self.assertFalse("DATABASE_URL" in os.environ)

        self.assertEqual(
            configuracao.url,
            "postgresql+psycopg://macchina:senha_local_de_teste@localhost:5432/macchina_engine",
        )

    def test_database_url_tem_precedencia_sobre_postgres(self):
        variaveis = {
            "DATABASE_URL": "postgresql+psycopg://usuario:senha@host.teste:5433/estoque",
            "POSTGRES_HOST": "outro.host",
            "POSTGRES_PORT": "9999",
            "POSTGRES_DB": "outro_db",
            "POSTGRES_USER": "outro_usuario",
            "POSTGRES_PASSWORD": "outra_senha",
        }

        with patch.dict(os.environ, variaveis, clear=True):
            configuracao = carregar_configuracao()

        self.assertEqual(configuracao.url, variaveis["DATABASE_URL"])

    def test_url_para_migracao_sem_configuracao_nao_revela_credenciais(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(RuntimeError) as contexto:
                url_para_migracao()

        mensagem = str(contexto.exception).lower()
        self.assertNotIn("postgresql", mensagem)
        self.assertNotIn("senha", mensagem)
        self.assertNotIn("password", mensagem)
        self.assertNotIn("://", mensagem)

    def test_carregar_configuracao_nao_altera_o_ambiente(self):
        variaveis = {
            "DATABASE_URL": (
                "postgresql+psycopg://usuario:senha@localhost:5432/estoque"
            )
        }

        with patch.dict(os.environ, variaveis, clear=True):
            antes = dict(os.environ)
            carregar_configuracao()
            self.assertEqual(dict(os.environ), antes)


if __name__ == "__main__":
    unittest.main()
