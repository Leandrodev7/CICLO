import os
from dataclasses import dataclass
from typing import Optional
from urllib.parse import quote

from dotenv import load_dotenv

# Capturado antes de load_dotenv(): representa apenas o ambiente de execucao.
AMBIENTE_INICIAL = dict(os.environ)

load_dotenv()


@dataclass(frozen=True)
class ConfiguracaoBanco:
    url: Optional[str]

    def e_valida(self) -> bool:
        return bool(self.url)


def carregar_configuracao() -> ConfiguracaoBanco:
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
