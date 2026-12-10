from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.auth import router as auth_router
from app.api.estoque import router as estoque_router
from app.api.orcamentos import router as orcamentos_router
from app.api.produtos import router as produtos_router
from app.api.referencias import router as referencias_router
from app.api.usuarios import router as usuarios_router
from app.api.veiculos import compat_router, router as veiculos_router

CSP = "; ".join((
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
))

DIRETORIO_FRONTEND = Path(__file__).resolve().parents[2] / "frontend"

app = FastAPI(
    title="MACCHINA ENGINE",
    description="Sistema de gerenciamento de estoque para autopeças",
    version="0.1.0"
)


@app.get("/")
def inicio():
    return {
        "sistema": "MACCHINA ENGINE",
        "mensagem": "API em funcionamento"
    }


@app.get("/api/health")
def verificar_saude():
    return {"status": "online"}


app.include_router(auth_router, prefix="/api")
app.include_router(produtos_router, prefix="/api")
app.include_router(estoque_router, prefix="/api")
app.include_router(veiculos_router, prefix="/api")
app.include_router(compat_router, prefix="/api")
app.include_router(orcamentos_router, prefix="/api")
app.include_router(usuarios_router, prefix="/api")
# Rotas dinâmicas de referência ficam por último para não capturarem
# recursos específicos como /api/health, /api/usuarios/{id} e similares.
app.include_router(referencias_router, prefix="/api")


@app.middleware("http")
async def aplicar_cabecalhos(request: Request, call_next):
    resposta = await call_next(request)

    resposta.headers["Content-Security-Policy"] = CSP
    resposta.headers["X-Content-Type-Options"] = "nosniff"
    resposta.headers["X-Frame-Options"] = "DENY"
    resposta.headers["Referrer-Policy"] = "no-referrer"
    resposta.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=()"
    )

    caminho = request.url.path
    if caminho == "/api" or caminho.startswith("/api/"):
        resposta.headers["Cache-Control"] = "no-store"
        resposta.headers["Pragma"] = "no-cache"
        resposta.headers["Vary"] = "Authorization"
    elif caminho == "/app" or caminho.startswith("/app/"):
        resposta.headers["Cache-Control"] = "no-cache"

    return resposta


PREFIXO_VALOR_INVALIDO = "Value error, "


def _mensagem_validacao(item: dict) -> str:
    mensagem = item.get("msg", "")
    if mensagem.startswith(PREFIXO_VALOR_INVALIDO):
        return mensagem[len(PREFIXO_VALOR_INVALIDO):]
    return mensagem


@app.exception_handler(RequestValidationError)
def tratar_erro_validacao(request: Request, erro: RequestValidationError) -> JSONResponse:
    detalhes = [
        {
            "type": item["type"],
            "loc": item["loc"],
            "msg": _mensagem_validacao(item),
        }
        for item in erro.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detalhes})


if DIRETORIO_FRONTEND.is_dir():
    app.mount(
        "/app",
        StaticFiles(directory=DIRETORIO_FRONTEND, html=True),
        name="frontend",
    )
