import re


def normalizar_sku(sku: str) -> str:
    valor = sku.strip()

    if not valor:
        raise ValueError("O SKU é obrigatório.")

    if len(valor) < 3 or len(valor) > 40:
        raise ValueError("O SKU deve ter entre 3 e 40 caracteres.")

    if not re.fullmatch(r"[A-Za-z0-9-]+", valor):
        raise ValueError(
            "O SKU deve conter apenas letras, números e hífen."
        )

    return valor.upper()