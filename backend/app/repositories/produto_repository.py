from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional, Protocol


@dataclass(frozen=True)
class FiltrosProduto:
    sku: Optional[str] = None
    codigo_barras: Optional[str] = None
    nome: Optional[str] = None
    categoria_id: Optional[int] = None
    marca_id: Optional[int] = None
    fabricante_id: Optional[int] = None
    limit: int = 20
    offset: int = 0
    ordenar_por: str = "id"
    direcao: str = "asc"


ORDENACAO_PERMITIDA = frozenset(
    {"id", "sku", "nome", "criado_em", "atualizado_em"}
)


class ProdutoDuplicadoError(Exception):
    def __init__(self, sku: str):
        self.sku = sku
        super().__init__("SKU já cadastrado.")


class ProdutoReferenciaInvalidaError(Exception):
    def __init__(self, campo: str):
        self.campo = campo
        super().__init__("Referência inválida.")


class RepositorioProduto(Protocol):
    def criar(self, dados: dict) -> dict:
        ...

    def buscar_por_sku(self, sku: str) -> Optional[dict]:
        ...

    def buscar_por_id(self, produto_id: int) -> Optional[dict]:
        ...

    def buscar_por_codigo_barras(self, codigo_barras: str) -> Optional[dict]:
        ...

    def listar(self, filtros: FiltrosProduto) -> list[dict]:
        ...

    def contar(self, filtros: FiltrosProduto) -> int:
        ...


CAMPOS_POR_CONSTRAINT = {
    "uq_produtos_sku": "sku",
    "fk_produtos_categoria_id": "categoria_id",
    "ck_produtos_categoria_id_positivo": "categoria_id",
    "fk_produtos_marca_id": "marca_id",
    "ck_produtos_marca_id_positivo": "marca_id",
    "fk_produtos_fabricante_id": "fabricante_id",
    "ck_produtos_fabricante_id_positivo": "fabricante_id",
}


def classificar_integridade(
    nome_constraint: str, sku: str
) -> Optional[Exception]:
    if nome_constraint == "uq_produtos_sku":
        return ProdutoDuplicadoError(sku)

    campo = CAMPOS_POR_CONSTRAINT.get(nome_constraint)
    if campo is None:
        return None

    return ProdutoReferenciaInvalidaError(campo)


class RepositorioProdutoEmMemoria:
    def __init__(self):
        self._registros: dict[str, dict] = {}
        self._proximo_id = 1

    def criar(self, dados: dict) -> dict:
        sku = dados["sku"]

        if sku in self._registros:
            raise ProdutoDuplicadoError(sku)

        registro = deepcopy(dados)
        registro["id"] = self._proximo_id
        marca_tempo = datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(
            minutes=self._proximo_id
        )
        registro["criado_em"] = marca_tempo
        registro["atualizado_em"] = marca_tempo
        self._proximo_id += 1
        self._registros[sku] = registro

        return deepcopy(registro)

    def buscar_por_sku(self, sku: str) -> Optional[dict]:
        registro = self._registros.get(sku)
        return deepcopy(registro) if registro is not None else None

    def buscar_por_id(self, produto_id: int) -> Optional[dict]:
        for registro in self._registros.values():
            if registro["id"] == produto_id:
                return deepcopy(registro)
        return None

    def buscar_por_codigo_barras(self, codigo_barras: str) -> Optional[dict]:
        codigo = (codigo_barras or "").strip()
        if not codigo:
            return None
        for registro in sorted(
            self._registros.values(), key=lambda item: item["id"]
        ):
            if registro.get("codigo_barras") == codigo:
                return deepcopy(registro)
        return None

    def listar(self, filtros: FiltrosProduto) -> list[dict]:
        registros = self._filtrar(filtros)
        registros = self._ordenar(registros, filtros)
        inicio = filtros.offset
        return [
            deepcopy(registro)
            for registro in registros[inicio : inicio + filtros.limit]
        ]

    def contar(self, filtros: FiltrosProduto) -> int:
        return len(self._filtrar(filtros))

    def _filtrar(self, filtros: FiltrosProduto) -> list[dict]:
        sku = (filtros.sku or "").strip()
        codigo = (filtros.codigo_barras or "").strip()
        nome = (filtros.nome or "").strip().casefold()

        resultados = []
        for registro in self._registros.values():
            if sku and registro["sku"] != sku:
                continue
            if codigo and registro.get("codigo_barras") != codigo:
                continue
            if nome and nome not in (registro["nome"] or "").casefold():
                continue
            if (
                filtros.categoria_id is not None
                and registro.get("categoria_id") != filtros.categoria_id
            ):
                continue
            if (
                filtros.marca_id is not None
                and registro.get("marca_id") != filtros.marca_id
            ):
                continue
            if (
                filtros.fabricante_id is not None
                and registro.get("fabricante_id") != filtros.fabricante_id
            ):
                continue
            resultados.append(registro)
        return resultados

    @staticmethod
    def _ordenar(
        registros: list[dict], filtros: FiltrosProduto
    ) -> list[dict]:
        campo = (
            filtros.ordenar_por
            if filtros.ordenar_por in ORDENACAO_PERMITIDA
            else "id"
        )
        base = sorted(registros, key=lambda registro: registro["id"])
        if campo == "id":
            return (
                list(reversed(base)) if filtros.direcao == "desc" else base
            )

        def chave(registro: dict):
            valor = registro.get(campo)
            return valor.casefold() if isinstance(valor, str) else valor

        return sorted(base, key=chave, reverse=filtros.direcao == "desc")
