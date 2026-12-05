from copy import deepcopy
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Optional, Protocol

from app.repositories.memoria import LOCK_MEMORIA
from app.schemas.referencia import ENTIDADES_REFERENCIA


class ReferenciaDuplicadaError(Exception):
    pass


class ReferenciaNaoEncontradaError(Exception):
    pass


class ReferenciaEmUsoError(Exception):
    pass


class ReferenciaJaInativaError(Exception):
    pass


class ReferenciaJaAtivaError(Exception):
    pass


def _sob_lock(metodo):
    @wraps(metodo)
    def envolvido(self, *args, **kwargs):
        with self._lock:
            return metodo(self, *args, **kwargs)

    return envolvido


class RepositorioReferencia(Protocol):
    def criar(self, entidade: str, nome: str, usuario_id: int) -> dict:
        ...

    def buscar(self, entidade: str, registro_id: int) -> Optional[dict]:
        ...

    def listar(
        self,
        entidade: str,
        nome: Optional[str],
        incluir_inativos: bool,
        limit: int,
        offset: int,
    ) -> list[dict]:
        ...

    def contar(
        self, entidade: str, nome: Optional[str], incluir_inativos: bool
    ) -> int:
        ...

    def atualizar(
        self, entidade: str, registro_id: int, nome: str, usuario_id: int
    ) -> Optional[dict]:
        ...

    def desativar(
        self,
        entidade: str,
        registro_id: int,
        motivo: str,
        usuario_id: int,
    ) -> Optional[dict]:
        ...

    def reativar(
        self, entidade: str, registro_id: int, usuario_id: int
    ) -> Optional[dict]:
        ...

    def historico(self, entidade: str, registro_id: int) -> list[dict]:
        ...

    def contar_produtos_ativos(self, entidade: str, registro_id: int) -> int:
        ...


class RepositorioReferenciaEmMemoria:
    def __init__(self, produtos=None, lock=None):
        self._lock = lock or LOCK_MEMORIA
        self._produtos = None
        self._registros: dict[str, dict[int, dict]] = {
            entidade: {} for entidade in ENTIDADES_REFERENCIA
        }
        self._historico: list[dict] = []
        self._proximo_id = 1
        self._proximo_historico_id = 1
        self._instante_base = datetime(2026, 1, 1, tzinfo=timezone.utc)

        if produtos is not None:
            self.vincular_produtos(produtos)
            if hasattr(produtos, "vincular_referencias"):
                produtos.vincular_referencias(self)

    def vincular_produtos(self, produtos) -> None:
        self._produtos = produtos

    def _agora(self) -> datetime:
        return self._instante_base + timedelta(
            seconds=self._proximo_id + self._proximo_historico_id
        )

    def _nome_em_uso(
        self, entidade: str, nome: str, ignorar_id: Optional[int] = None
    ) -> bool:
        for registro_id, registro in self._registros[entidade].items():
            if ignorar_id is not None and registro_id == ignorar_id:
                continue
            if registro["nome"] == nome:
                return True
        return False

    def _registrar_historico(
        self,
        entidade: str,
        registro_id: int,
        acao: str,
        usuario_id: int,
        observacao: Optional[str] = None,
    ) -> None:
        self._historico.append({
            "id": self._proximo_historico_id,
            "entidade": entidade,
            "registro_id": registro_id,
            "acao": acao,
            "usuario_id": usuario_id,
            "criado_em": self._agora(),
            "observacao": observacao,
        })
        self._proximo_historico_id += 1

    @_sob_lock
    def criar(self, entidade: str, nome: str, usuario_id: int) -> dict:
        if self._nome_em_uso(entidade, nome):
            raise ReferenciaDuplicadaError()

        instante = self._agora()
        registro = {
            "id": self._proximo_id,
            "nome": nome,
            "ativo": True,
            "desativado_por_usuario_id": None,
            "desativado_em": None,
            "motivo_desativacao": None,
            "criado_em": instante,
            "atualizado_em": instante,
        }
        self._proximo_id += 1
        self._registros[entidade][registro["id"]] = registro
        self._registrar_historico(
            entidade, registro["id"], "criado", usuario_id
        )
        return deepcopy(registro)

    @_sob_lock
    def buscar(self, entidade: str, registro_id: int) -> Optional[dict]:
        registro = self._registros[entidade].get(registro_id)
        return deepcopy(registro) if registro is not None else None

    @_sob_lock
    def listar(
        self,
        entidade: str,
        nome: Optional[str],
        incluir_inativos: bool,
        limit: int,
        offset: int,
    ) -> list[dict]:
        registros = self._filtrar(entidade, nome, incluir_inativos)
        registros.sort(key=lambda item: item["id"])
        return [
            deepcopy(registro)
            for registro in registros[offset : offset + limit]
        ]

    @_sob_lock
    def contar(
        self, entidade: str, nome: Optional[str], incluir_inativos: bool
    ) -> int:
        return len(self._filtrar(entidade, nome, incluir_inativos))

    def _filtrar(
        self,
        entidade: str,
        nome: Optional[str],
        incluir_inativos: bool,
    ) -> list[dict]:
        termo = (nome or "").strip().casefold()
        resultados = []
        for registro in self._registros[entidade].values():
            if not incluir_inativos and not registro["ativo"]:
                continue
            if termo and termo not in registro["nome"].casefold():
                continue
            resultados.append(registro)
        return resultados

    @_sob_lock
    def atualizar(
        self, entidade: str, registro_id: int, nome: str, usuario_id: int
    ) -> Optional[dict]:
        registro = self._registros[entidade].get(registro_id)
        if registro is None:
            return None
        if self._nome_em_uso(entidade, nome, ignorar_id=registro_id):
            raise ReferenciaDuplicadaError()

        registro["nome"] = nome
        registro["atualizado_em"] = self._agora()
        self._registrar_historico(entidade, registro_id, "atualizado", usuario_id)
        return deepcopy(registro)

    @_sob_lock
    def desativar(
        self,
        entidade: str,
        registro_id: int,
        motivo: str,
        usuario_id: int,
    ) -> Optional[dict]:
        registro = self._registros[entidade].get(registro_id)
        if registro is None:
            return None
        if not registro["ativo"]:
            raise ReferenciaJaInativaError()
        if (
            entidade != "fornecedores"
            and self.contar_produtos_ativos(entidade, registro_id) > 0
        ):
            raise ReferenciaEmUsoError()

        registro["ativo"] = False
        registro["desativado_por_usuario_id"] = usuario_id
        registro["desativado_em"] = self._agora()
        registro["motivo_desativacao"] = motivo
        self._registrar_historico(
            entidade, registro_id, "desativado", usuario_id, motivo
        )
        return deepcopy(registro)

    @_sob_lock
    def reativar(
        self, entidade: str, registro_id: int, usuario_id: int
    ) -> Optional[dict]:
        registro = self._registros[entidade].get(registro_id)
        if registro is None:
            return None
        if registro["ativo"]:
            raise ReferenciaJaAtivaError()

        if self._nome_em_uso(entidade, registro["nome"], ignorar_id=registro_id):
            raise ReferenciaDuplicadaError()

        registro["ativo"] = True
        registro["desativado_por_usuario_id"] = None
        registro["desativado_em"] = None
        registro["motivo_desativacao"] = None
        registro["atualizado_em"] = self._agora()
        self._registrar_historico(entidade, registro_id, "reativado", usuario_id)
        return deepcopy(registro)

    @_sob_lock
    def historico(self, entidade: str, registro_id: int) -> list[dict]:
        return [
            deepcopy(evento)
            for evento in sorted(
                self._historico, key=lambda item: item["id"]
            )
            if evento["entidade"] == entidade
            and evento["registro_id"] == registro_id
        ]

    @_sob_lock
    def contar_produtos_ativos(self, entidade: str, registro_id: int) -> int:
        campo = {
            "categorias": "categoria_id",
            "marcas": "marca_id",
            "fabricantes": "fabricante_id",
        }.get(entidade)
        if campo is None:
            return 0
        if self._produtos is None:
            raise RuntimeError(
                "Repositório de produtos não vinculado: não é possível "
                "verificar se a referência está em uso."
            )

        from app.repositories.produto_repository import FiltrosProduto

        return self._produtos.contar(
            FiltrosProduto(**{campo: registro_id}, limit=1, offset=0)
        )
