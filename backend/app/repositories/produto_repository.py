from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Optional, Protocol

from app.repositories.memoria import LOCK_MEMORIA


@dataclass(frozen=True)
class FiltrosProduto:
    sku: Optional[str] = None
    codigo_barras: Optional[str] = None
    nome: Optional[str] = None
    categoria_id: Optional[int] = None
    marca_id: Optional[int] = None
    fabricante_id: Optional[int] = None
    incluir_inativos: bool = False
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


class ProdutoReferenciaInativaError(Exception):
    def __init__(self, campo: str):
        self.campo = campo
        super().__init__("Referência inativa.")


class ProdutoCodigoBarrasDuplicadoError(Exception):
    def __init__(self, codigo_barras: Optional[str] = None):
        self.codigo_barras = codigo_barras
        super().__init__("Código de barras já cadastrado.")


class RepositorioReferenciaAusenteError(RuntimeError):
    def __init__(self):
        super().__init__(
            "Repositório de referências não vinculado: não é possível "
            "validar categoria, marca ou fabricante do produto."
        )


class ProdutoJaInativoError(Exception):
    pass


class ProdutoJaAtivoError(Exception):
    pass


class ProdutoComSaldoError(Exception):
    pass


def _sob_lock(metodo):
    @wraps(metodo)
    def envolvido(self, *args, **kwargs):
        with self._lock:
            return metodo(self, *args, **kwargs)

    return envolvido


class RepositorioProduto(Protocol):
    def criar(self, dados: dict, usuario_id: Optional[int] = None) -> dict:
        ...

    def buscar_por_sku(
        self, sku: str, incluir_inativos: bool = False
    ) -> Optional[dict]:
        ...

    def buscar_por_id(
        self, produto_id: int, incluir_inativos: bool = True
    ) -> Optional[dict]:
        ...

    def buscar_por_codigo_barras(
        self, codigo_barras: str, incluir_inativos: bool = False
    ) -> Optional[dict]:
        ...

    def listar(self, filtros: FiltrosProduto) -> list[dict]:
        ...

    def contar(self, filtros: FiltrosProduto) -> int:
        ...

    def atualizar(
        self, produto_id: int, dados: dict, usuario_id: int
    ) -> Optional[dict]:
        ...

    def desativar(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        ...

    def reativar(
        self, produto_id: int, usuario_id: int
    ) -> Optional[dict]:
        ...

    def historico(self, produto_id: int) -> list[dict]:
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

REFERENCIAS_MEMORIA = (
    ("categoria_id", "categorias"),
    ("marca_id", "marcas"),
    ("fabricante_id", "fabricantes"),
)


def classificar_integridade(
    nome_constraint: str, sku: str, codigo_barras: Optional[str] = None
) -> Optional[Exception]:
    if nome_constraint == "uq_produtos_sku":
        return ProdutoDuplicadoError(sku)

    if nome_constraint == "uq_produtos_codigo_barras":
        return ProdutoCodigoBarrasDuplicadoError(codigo_barras)

    campo = CAMPOS_POR_CONSTRAINT.get(nome_constraint)
    if campo is None:
        return None

    return ProdutoReferenciaInvalidaError(campo)


class RepositorioProdutoEmMemoria:
    def __init__(
        self, lock=None, estoque=None, veiculos=None, referencias=None
    ):
        self._lock = lock or LOCK_MEMORIA
        self._estoque = estoque
        self._veiculos = veiculos
        self._referencias = None
        self._registros: dict[str, dict] = {}
        self._historico: list[dict] = []
        self._proximo_id = 1
        self._proximo_historico_id = 1

        if referencias is not None:
            self.vincular_referencias(referencias)
            if hasattr(referencias, "vincular_produtos"):
                referencias.vincular_produtos(self)

    @property
    def lock(self):
        return self._lock

    def vincular_estoque(self, estoque) -> None:
        self._estoque = estoque

    def vincular_veiculos(self, veiculos) -> None:
        self._veiculos = veiculos

    def vincular_referencias(self, referencias) -> None:
        self._referencias = referencias

    def _validar_referencias(
        self, dados: dict, campos: Optional[set[str]] = None
    ) -> None:
        for campo, entidade in REFERENCIAS_MEMORIA:
            valor = dados.get(campo)
            if valor is None:
                continue
            if campos is not None and campo not in campos:
                continue
            if self._referencias is None:
                raise RepositorioReferenciaAusenteError()
            registro = self._referencias.buscar(entidade, valor)
            if registro is None:
                raise ProdutoReferenciaInvalidaError(campo)
            if not registro["ativo"]:
                raise ProdutoReferenciaInativaError(campo)

    def _codigo_barras_em_uso(
        self, codigo_barras: Optional[str], ignorar_sku: Optional[str] = None
    ) -> bool:
        codigo = (codigo_barras or "").strip()
        if not codigo:
            return False
        for registro in self._registros.values():
            if ignorar_sku is not None and registro["sku"] == ignorar_sku:
                continue
            if (registro.get("codigo_barras") or "").strip() == codigo:
                return True
        return False

    def _agora(self) -> datetime:
        return datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(
            minutes=self._proximo_id + self._proximo_historico_id
        )

    def _registrar_historico(
        self,
        produto_id: int,
        acao: str,
        usuario_id: Optional[int],
        observacao: Optional[str] = None,
    ) -> None:
        self._historico.append({
            "id": self._proximo_historico_id,
            "produto_id": produto_id,
            "acao": acao,
            "usuario_id": usuario_id,
            "criado_em": self._agora(),
            "observacao": observacao,
        })
        self._proximo_historico_id += 1

    @_sob_lock
    def criar(self, dados: dict, usuario_id: Optional[int] = None) -> dict:
        sku = dados["sku"]

        if sku in self._registros:
            raise ProdutoDuplicadoError(sku)

        self._validar_referencias(dados)

        codigo_barras = (dados.get("codigo_barras") or "").strip() or None
        if self._codigo_barras_em_uso(codigo_barras):
            raise ProdutoCodigoBarrasDuplicadoError(codigo_barras)

        registro = deepcopy(dados)
        registro["codigo_barras"] = codigo_barras
        registro["id"] = self._proximo_id
        registro["ativo"] = True
        registro["desativado_por_usuario_id"] = None
        registro["desativado_em"] = None
        registro["motivo_desativacao"] = None
        marca_tempo = self._agora()
        registro["criado_em"] = marca_tempo
        registro["atualizado_em"] = marca_tempo
        self._proximo_id += 1
        self._registros[sku] = registro
        self._registrar_historico(
            registro["id"], "criado", usuario_id
        )

        return deepcopy(registro)

    @_sob_lock
    def buscar_por_sku(
        self, sku: str, incluir_inativos: bool = False
    ) -> Optional[dict]:
        registro = self._registros.get(sku)
        if registro is None:
            return None
        if not incluir_inativos and not registro["ativo"]:
            return None
        return deepcopy(registro)

    @_sob_lock
    def buscar_por_id(
        self, produto_id: int, incluir_inativos: bool = True
    ) -> Optional[dict]:
        for registro in self._registros.values():
            if registro["id"] == produto_id:
                if not incluir_inativos and not registro["ativo"]:
                    return None
                return deepcopy(registro)
        return None

    @_sob_lock
    def buscar_por_codigo_barras(
        self, codigo_barras: str, incluir_inativos: bool = False
    ) -> Optional[dict]:
        codigo = (codigo_barras or "").strip()
        if not codigo:
            return None
        for registro in sorted(
            self._registros.values(), key=lambda item: item["id"]
        ):
            if not incluir_inativos and not registro["ativo"]:
                continue
            if registro.get("codigo_barras") == codigo:
                return deepcopy(registro)
        return None

    @_sob_lock
    def listar(self, filtros: FiltrosProduto) -> list[dict]:
        registros = self._filtrar(filtros)
        registros = self._ordenar(registros, filtros)
        inicio = filtros.offset
        return [
            deepcopy(registro)
            for registro in registros[inicio : inicio + filtros.limit]
        ]

    @_sob_lock
    def contar(self, filtros: FiltrosProduto) -> int:
        return len(self._filtrar(filtros))

    def _filtrar(self, filtros: FiltrosProduto) -> list[dict]:
        sku = (filtros.sku or "").strip()
        codigo = (filtros.codigo_barras or "").strip()
        nome = (filtros.nome or "").strip().casefold()

        resultados = []
        for registro in self._registros.values():
            if not filtros.incluir_inativos and not registro["ativo"]:
                continue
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

    @_sob_lock
    def atualizar(
        self, produto_id: int, dados: dict, usuario_id: int
    ) -> Optional[dict]:
        registro = self.buscar_por_id(produto_id)
        if registro is None:
            return None

        novo_sku = dados["sku"]
        if novo_sku != registro["sku"] and novo_sku in self._registros:
            raise ProdutoDuplicadoError(novo_sku)

        campos_alterados = {
            campo
            for campo, _ in REFERENCIAS_MEMORIA
            if dados.get(campo) != registro.get(campo)
        }
        self._validar_referencias(dados, campos_alterados)

        codigo_barras = (dados.get("codigo_barras") or "").strip() or None
        if self._codigo_barras_em_uso(
            codigo_barras, ignorar_sku=registro["sku"]
        ):
            raise ProdutoCodigoBarrasDuplicadoError(codigo_barras)

        if novo_sku != registro["sku"]:
            del self._registros[registro["sku"]]

        for campo, valor in dados.items():
            registro[campo] = valor
        registro["codigo_barras"] = codigo_barras
        registro["atualizado_em"] = self._agora()
        self._registros[novo_sku] = registro
        self._registrar_historico(produto_id, "atualizado", usuario_id)
        return deepcopy(registro)

    @_sob_lock
    def desativar(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        registro = self.buscar_por_id(produto_id)
        if registro is None:
            return None
        if not registro["ativo"]:
            raise ProdutoJaInativoError()

        if self._estoque is not None:
            saldo = self._estoque.obter_saldo(produto_id)
            if saldo is not None and saldo["saldo"] > 0:
                raise ProdutoComSaldoError()

        registro["ativo"] = False
        registro["desativado_por_usuario_id"] = usuario_id
        registro["desativado_em"] = self._agora()
        registro["motivo_desativacao"] = motivo
        registro["atualizado_em"] = self._agora()
        self._registros[registro["sku"]] = registro
        self._registrar_historico(
            produto_id, "desativado", usuario_id, motivo
        )
        if self._veiculos is not None:
            self._veiculos.desativar_por_produto(
                produto_id, "produto desativado", usuario_id
            )
        return deepcopy(registro)

    @_sob_lock
    def reativar(
        self, produto_id: int, usuario_id: int
    ) -> Optional[dict]:
        registro = self.buscar_por_id(produto_id)
        if registro is None:
            return None
        if registro["ativo"]:
            raise ProdutoJaAtivoError()

        registro["ativo"] = True
        registro["desativado_por_usuario_id"] = None
        registro["desativado_em"] = None
        registro["motivo_desativacao"] = None
        registro["atualizado_em"] = self._agora()
        self._registros[registro["sku"]] = registro
        self._registrar_historico(produto_id, "reativado", usuario_id)
        return deepcopy(registro)

    @_sob_lock
    def historico(self, produto_id: int) -> list[dict]:
        return [
            deepcopy(evento)
            for evento in sorted(
                self._historico, key=lambda item: item["id"]
            )
            if evento["produto_id"] == produto_id
        ]
