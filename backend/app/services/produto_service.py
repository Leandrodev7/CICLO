import re


def normalizar_sku(sku: str) -> str:
    sku = sku.strip().upper()

    if not sku:
        raise ValueError("O SKU é obrigatório.")

    if len(sku) < 3 or len(sku) > 40:
        raise ValueError("O SKU deve ter entre 3 e 40 caracteres.")

    if not re.fullmatch(r"[A-Z0-9-]+", sku):
        raise ValueError(
            "O SKU deve conter apenas letras, números e hífen."
        )

    return sku