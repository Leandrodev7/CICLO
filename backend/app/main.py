from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.produtos import router as produtos_router

app = FastAPI(
    title="MACCHINA ENGINE",
    description="Sistema de gerenciamento de estoque para autopeças",
    version="0.1.0"
)

app.include_router(produtos_router, prefix="/api")


@app.exception_handler(RequestValidationError)
def tratar_erro_validacao(request: Request, erro: RequestValidationError) -> JSONResponse:
    detalhes = [
        {"type": item["type"], "loc": item["loc"], "msg": item["msg"]}
        for item in erro.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detalhes})


@app.get("/")
def inicio():
    return {
        "sistema": "MACCHINA ENGINE",
        "mensagem": "API em funcionamento"
    }


@app.get("/api/health")
def verificar_saude():
    return {"status": "online"}
