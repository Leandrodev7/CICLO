import hashlib
import json

SALDO_MAXIMO = 2_147_483_647


def normalizar_motivo(motivo: str) -> str:
    return " ".join((motivo or "").split())


def calcular_dados_hash(
    produto_id: int,
    tipo: str,
    quantidade: int,
    motivo: str,
    movimentacao_origem_id,
    usuario_id: int,
) -> str:
    payload = {
        "produto_id": int(produto_id),
        "tipo": tipo,
        "quantidade": int(quantidade),
        "motivo": normalizar_motivo(motivo),
        "movimentacao_origem_id": (
            int(movimentacao_origem_id)
            if movimentacao_origem_id is not None
            else None
        ),
        "usuario_id": int(usuario_id),
    }
    serializado = json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    return hashlib.sha256(serializado.encode("utf-8")).hexdigest()


def calcular_saldo_posterior(
    tipo: str, quantidade: int, saldo_anterior: int
) -> int:
    if tipo == "entrada":
        return saldo_anterior + quantidade
    if tipo == "saida":
        return saldo_anterior - quantidade
    return quantidade
