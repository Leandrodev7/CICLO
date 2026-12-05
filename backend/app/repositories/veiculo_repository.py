from copy import deepcopy
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Optional, Protocol

from app.repositories.memoria import LOCK_MEMORIA


class VeiculoDuplicadoError(Exception):
    pass


class VeiculoNaoEncontradoError(Exception):
    pass


class VeiculoInativoError(Exception):
    pass


class ProdutoNaoEncontradoError(Exception):
    pass


class ProdutoInativoError(Exception):
    pass


class CompatibilidadeDuplicadaError(Exception):
    pass


class CompatibilidadeNaoEncontradaError(Exception):
    pass


class VeiculoJaInativoError(Exception):
    pass


class VeiculoJaAtivoError(Exception):
    pass


class CompatibilidadeJaInativaError(Exception):
    pass


def _sob_lock(metodo):
    @wraps(metodo)
    def envolvido(self, *args, **kwargs):
        with self._lock:
            return metodo(self, *args, **kwargs)

    return envolvido


CAMPOS_VEICULO = (
    "id",
    "marca",
    "modelo",
    "versao",
    "ano_inicio",
    "ano_fim",
    "ativo",
    "desativado_por_usuario_id",
    "desativado_em",
    "motivo_desativacao",
    "criado_em",
    "atualizado_em",
)

CAMPOS_COMPATIBILIDADE = (
    "id",
    "produto_id",
    "veiculo_id",
    "fonte",
    "confirmado_por_usuario_id",
    "confirmado_em",
    "observacao",
    "ativo",
    "desativado_por_usuario_id",
    "desativado_em",
    "motivo_desativacao",
    "criado_em",
)


class RepositorioVeiculo(Protocol):
    def criar_veiculo(self, dados: dict, usuario_id: int) -> dict:
        ...

    def buscar_veiculo(self, veiculo_id: int) -> Optional[dict]:
        ...

    def listar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
        limit: int,
        offset: int,
    ) -> list[dict]:
        ...

    def contar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
    ) -> int:
        ...

    def atualizar_veiculo(
        self, veiculo_id: int, dados: dict, usuario_id: int
    ) -> Optional[dict]:
        ...

    def desativar_veiculo(
        self, veiculo_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        ...

    def reativar_veiculo(
        self, veiculo_id: int, usuario_id: int
    ) -> Optional[dict]:
        ...

    def historico_veiculo(self, veiculo_id: int) -> list[dict]:
        ...

    def confirmar_compatibilidade(
        self,
        produto_id: int,
        veiculo_id: int,
        dados: dict,
        usuario_id: int,
    ) -> dict:
        ...

    def buscar_compatibilidade(
        self, compatibilidade_id: int
    ) -> Optional[dict]:
        ...

    def listar_compatibilidades_produto(
        self, produto_id: int
    ) -> Optional[list[dict]]:
        ...

    def desativar_compatibilidade(
        self, compatibilidade_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        ...

    def historico_compatibilidade(
        self, compatibilidade_id: int
    ) -> list[dict]:
        ...

    def desativar_por_produto(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> None:
        ...


class RepositorioVeiculoEmMemoria:
    def __init__(self, produtos=None, lock=None):
        self._lock = lock or LOCK_MEMORIA
        self._produtos = produtos
        if produtos is not None and hasattr(produtos, "vincular_veiculos"):
            produtos.vincular_veiculos(self)
        self._veiculos: dict[int, dict] = {}
        self._compatibilidades: dict[int, dict] = {}
        self._historico_veiculo: list[dict] = []
        self._historico_compatibilidade: list[dict] = []
        self._proximo_veiculo_id = 1
        self._proximo_compatibilidade_id = 1
        self._proximo_historico_id = 1
        self._instante_base = datetime(2026, 1, 1, tzinfo=timezone.utc)

    def _agora(self) -> datetime:
        return self._instante_base + timedelta(
            minutes=self._proximo_veiculo_id
            + self._proximo_compatibilidade_id
            + self._proximo_historico_id
        )

    @staticmethod
    def _chave_veiculo(dados: dict) -> tuple:
        return (
            dados["marca"].strip().casefold(),
            dados["modelo"].strip().casefold(),
            (dados.get("versao") or "").strip().casefold(),
            dados["ano_inicio"],
            dados["ano_fim"],
        )

    def _registrar_historico_veiculo(
        self,
        veiculo_id: int,
        acao: str,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._historico_veiculo.append({
            "id": self._proximo_historico_id,
            "veiculo_id": veiculo_id,
            "acao": acao,
            "usuario_id": usuario_id,
            "criado_em": self._agora(),
            "observacao": observacao,
        })
        self._proximo_historico_id += 1

    def _registrar_historico_compatibilidade(
        self,
        compatibilidade_id: int,
        acao: str,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._historico_compatibilidade.append({
            "id": self._proximo_historico_id,
            "compatibilidade_id": compatibilidade_id,
            "acao": acao,
            "usuario_id": usuario_id,
            "criado_em": self._agora(),
            "observacao": observacao,
        })
        self._proximo_historico_id += 1

    @_sob_lock
    def criar_veiculo(self, dados: dict, usuario_id: int) -> dict:
        chave = self._chave_veiculo(dados)
        if any(
            self._chave_veiculo(item) == chave
            for item in self._veiculos.values()
        ):
            raise VeiculoDuplicadoError()

        instante = self._agora()
        veiculo = {
            "id": self._proximo_veiculo_id,
            "marca": dados["marca"],
            "modelo": dados["modelo"],
            "versao": dados.get("versao"),
            "ano_inicio": dados["ano_inicio"],
            "ano_fim": dados["ano_fim"],
            "ativo": True,
            "desativado_por_usuario_id": None,
            "desativado_em": None,
            "motivo_desativacao": None,
            "criado_em": instante,
            "atualizado_em": instante,
        }
        self._proximo_veiculo_id += 1
        self._veiculos[veiculo["id"]] = veiculo
        self._registrar_historico_veiculo(
            veiculo["id"], "criado", usuario_id
        )
        return deepcopy(veiculo)

    @_sob_lock
    def buscar_veiculo(self, veiculo_id: int) -> Optional[dict]:
        veiculo = self._veiculos.get(veiculo_id)
        return deepcopy(veiculo) if veiculo is not None else None

    @_sob_lock
    def listar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
        limit: int,
        offset: int,
    ) -> list[dict]:
        registros = self._filtrar_veiculos(marca, modelo, incluir_inativos)
        registros.sort(key=lambda item: item["id"])
        return [
            deepcopy(item)
            for item in registros[offset : offset + limit]
        ]

    @_sob_lock
    def contar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
    ) -> int:
        return len(self._filtrar_veiculos(marca, modelo, incluir_inativos))

    def _filtrar_veiculos(
        self,
        marca: Optional[str],
        modelo: Optional[str],
        incluir_inativos: bool,
    ) -> list[dict]:
        termo_marca = (marca or "").strip().casefold()
        termo_modelo = (modelo or "").strip().casefold()
        resultados = []
        for item in self._veiculos.values():
            if not incluir_inativos and not item["ativo"]:
                continue
            if termo_marca and termo_marca not in item["marca"].casefold():
                continue
            if termo_modelo and termo_modelo not in item["modelo"].casefold():
                continue
            resultados.append(item)
        return resultados

    @_sob_lock
    def atualizar_veiculo(
        self, veiculo_id: int, dados: dict, usuario_id: int
    ) -> Optional[dict]:
        veiculo = self._veiculos.get(veiculo_id)
        if veiculo is None:
            return None

        chave = self._chave_veiculo(dados)
        if any(
            item["id"] != veiculo_id and self._chave_veiculo(item) == chave
            for item in self._veiculos.values()
        ):
            raise VeiculoDuplicadoError()

        for campo in ("marca", "modelo", "versao", "ano_inicio", "ano_fim"):
            veiculo[campo] = dados.get(campo)
        veiculo["atualizado_em"] = self._agora()
        self._registrar_historico_veiculo(
            veiculo_id, "atualizado", usuario_id
        )
        return deepcopy(veiculo)

    @_sob_lock
    def desativar_veiculo(
        self, veiculo_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        veiculo = self._veiculos.get(veiculo_id)
        if veiculo is None:
            return None
        if not veiculo["ativo"]:
            raise VeiculoJaInativoError()

        veiculo["ativo"] = False
        veiculo["desativado_por_usuario_id"] = usuario_id
        veiculo["desativado_em"] = self._agora()
        veiculo["motivo_desativacao"] = motivo
        veiculo["atualizado_em"] = self._agora()
        self._registrar_historico_veiculo(
            veiculo_id, "desativado", usuario_id, motivo
        )
        self._desativar_compatibilidades(
            veiculo_id=veiculo_id,
            motivo="veículo desativado",
            usuario_id=usuario_id,
        )
        return deepcopy(veiculo)

    @_sob_lock
    def desativar_por_produto(
        self, produto_id: int, motivo: str, usuario_id: int
    ) -> None:
        self._desativar_compatibilidades(
            produto_id=produto_id, motivo=motivo, usuario_id=usuario_id
        )

    def _desativar_compatibilidades(
        self,
        veiculo_id: Optional[int] = None,
        produto_id: Optional[int] = None,
        motivo: str = "",
        usuario_id: int = 0,
    ) -> None:
        for compatibilidade in self._compatibilidades.values():
            if not compatibilidade["ativo"]:
                continue
            if veiculo_id is not None and compatibilidade["veiculo_id"] != veiculo_id:
                continue
            if produto_id is not None and compatibilidade["produto_id"] != produto_id:
                continue
            compatibilidade["ativo"] = False
            compatibilidade["desativado_por_usuario_id"] = usuario_id
            compatibilidade["desativado_em"] = self._agora()
            compatibilidade["motivo_desativacao"] = motivo
            self._registrar_historico_compatibilidade(
                compatibilidade["id"], "desativada", usuario_id, motivo
            )

    @_sob_lock
    def reativar_veiculo(
        self, veiculo_id: int, usuario_id: int
    ) -> Optional[dict]:
        veiculo = self._veiculos.get(veiculo_id)
        if veiculo is None:
            return None
        if veiculo["ativo"]:
            raise VeiculoJaAtivoError()

        veiculo["ativo"] = True
        veiculo["desativado_por_usuario_id"] = None
        veiculo["desativado_em"] = None
        veiculo["motivo_desativacao"] = None
        veiculo["atualizado_em"] = self._agora()
        self._registrar_historico_veiculo(
            veiculo_id, "reativado", usuario_id
        )
        return deepcopy(veiculo)

    @_sob_lock
    def historico_veiculo(self, veiculo_id: int) -> list[dict]:
        return [
            deepcopy(item)
            for item in sorted(
                self._historico_veiculo, key=lambda item: item["id"]
            )
            if item["veiculo_id"] == veiculo_id
        ]

    def _produto(self, produto_id: int) -> dict:
        if self._produtos is None:
            raise ProdutoNaoEncontradoError()
        produto = self._produtos.buscar_por_id(produto_id)
        if produto is None:
            raise ProdutoNaoEncontradoError()
        return produto

    @_sob_lock
    def confirmar_compatibilidade(
        self,
        produto_id: int,
        veiculo_id: int,
        dados: dict,
        usuario_id: int,
    ) -> dict:
        produto = self._produto(produto_id)
        if not produto["ativo"]:
            raise ProdutoInativoError()

        veiculo = self._veiculos.get(veiculo_id)
        if veiculo is None:
            raise VeiculoNaoEncontradoError()
        if not veiculo["ativo"]:
            raise VeiculoInativoError()

        if any(
            item["ativo"]
            and item["produto_id"] == produto_id
            and item["veiculo_id"] == veiculo_id
            for item in self._compatibilidades.values()
        ):
            raise CompatibilidadeDuplicadaError()

        instante = self._agora()
        compatibilidade = {
            "id": self._proximo_compatibilidade_id,
            "produto_id": produto_id,
            "veiculo_id": veiculo_id,
            "fonte": dados["fonte"],
            "confirmado_por_usuario_id": usuario_id,
            "confirmado_em": instante,
            "observacao": dados.get("observacao"),
            "ativo": True,
            "desativado_por_usuario_id": None,
            "desativado_em": None,
            "motivo_desativacao": None,
            "criado_em": instante,
        }
        self._proximo_compatibilidade_id += 1
        self._compatibilidades[compatibilidade["id"]] = compatibilidade
        self._registrar_historico_compatibilidade(
            compatibilidade["id"], "confirmada", usuario_id
        )
        return deepcopy(compatibilidade)

    @_sob_lock
    def buscar_compatibilidade(
        self, compatibilidade_id: int
    ) -> Optional[dict]:
        item = self._compatibilidades.get(compatibilidade_id)
        return deepcopy(item) if item is not None else None

    @_sob_lock
    def listar_compatibilidades_produto(
        self, produto_id: int
    ) -> Optional[list[dict]]:
        try:
            produto = self._produto(produto_id)
        except ProdutoNaoEncontradoError:
            return None
        if not produto["ativo"]:
            return []

        resultados = []
        for item in sorted(
            self._compatibilidades.values(), key=lambda registro: registro["id"]
        ):
            if (
                item["ativo"]
                and item["produto_id"] == produto_id
                and self._veiculos.get(item["veiculo_id"], {}).get("ativo")
            ):
                resultados.append(deepcopy(item))
        return resultados

    @_sob_lock
    def desativar_compatibilidade(
        self, compatibilidade_id: int, motivo: str, usuario_id: int
    ) -> Optional[dict]:
        item = self._compatibilidades.get(compatibilidade_id)
        if item is None:
            return None
        if not item["ativo"]:
            raise CompatibilidadeJaInativaError()

        item["ativo"] = False
        item["desativado_por_usuario_id"] = usuario_id
        item["desativado_em"] = self._agora()
        item["motivo_desativacao"] = motivo
        self._registrar_historico_compatibilidade(
            compatibilidade_id, "desativada", usuario_id, motivo
        )
        return deepcopy(item)

    @_sob_lock
    def historico_compatibilidade(
        self, compatibilidade_id: int
    ) -> list[dict]:
        return [
            deepcopy(item)
            for item in sorted(
                self._historico_compatibilidade, key=lambda item: item["id"]
            )
            if item["compatibilidade_id"] == compatibilidade_id
        ]
