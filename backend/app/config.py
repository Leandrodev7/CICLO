import os
from dataclasses import dataclass
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from dotenv import load_dotenv
from sqlalchemy.engine import make_url

# Capturado antes de load_dotenv(): representa apenas o ambiente de execucao.
AMBIENTE_INICIAL = dict(os.environ)

load_dotenv(dotenv_path=Path(__file__).resolve().parents[1] / ".env")


def _url_banco_local() -> Optional[str]:
    url = os.getenv("MACCHINA_LOCAL_DATABASE_URL", "").strip()
    if not url:
        return None

    try:
        endereco = make_url(url)
    except Exception:
        raise RuntimeError("MACCHINA_LOCAL_DATABASE_URL inválida.") from None

    if (
        endereco.drivername != "postgresql+psycopg"
        or endereco.host != "127.0.0.1"
        or endereco.port != 55432
        or endereco.database != "macchina_engine_teste"
        or endereco.username != "macchina_teste"
        or endereco.password is not None
        or endereco.query
    ):
        raise RuntimeError(
            "MACCHINA_LOCAL_DATABASE_URL deve apontar para o banco local de testes."
        )

    return url


@dataclass(frozen=True)
class ConfiguracaoBanco:
    url: Optional[str]

    def e_valida(self) -> bool:
        return bool(self.url)


def carregar_configuracao() -> ConfiguracaoBanco:
    url_local = _url_banco_local()
    if url_local:
        return ConfiguracaoBanco(url_local)

    url = os.getenv("DATABASE_URL", "").strip()
    if url:
        return ConfiguracaoBanco(url)

    host = os.getenv("POSTGRES_HOST", "").strip()
    banco = os.getenv("POSTGRES_DB", "").strip()
    usuario = os.getenv("POSTGRES_USER", "").strip()

    if not host or not banco or not usuario:
        return ConfiguracaoBanco(None)

    porta = os.getenv("POSTGRES_PORT", "5432").strip() or "5432"
    senha = os.getenv("POSTGRES_PASSWORD", "").strip()

    usuario_codificado = quote(usuario, safe="")
    senha_codificada = quote(senha, safe="")
    url = (
        f"postgresql+psycopg://{usuario_codificado}:{senha_codificada}"
        f"@{host}:{porta}/{banco}"
    )

    return ConfiguracaoBanco(url)


def url_para_migracao() -> str:
    configuracao = carregar_configuracao()

    if not configuracao.url:
        raise RuntimeError(
            "Banco não configurado. Defina DATABASE_URL ou as variáveis "
            "POSTGRES_* no arquivo backend/.env antes de executar migrações."
        )

    return configuracao.url
