from fastapi import FastAPI
from app.api.produtos import router as produtos_router

app = FastAPI(
    title="MACCHINA ENGINE",
    description="Sistema de gerenciamento de estoque para autopeças",
    version="0.1.0"
)

app.include_router(produtos_router, prefix="/api")


@app.get("/")
def inicio():
    return {
        "sistema": "MACCHINA ENGINE",
        "mensagem": "API em funcionamento"
    }


@app.get("/api/health")
def verificar_saude():
    return {"status": "online"}
