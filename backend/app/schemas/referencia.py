from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

EntidadeReferencia = Literal[
    "categorias", "marcas", "fabricantes", "fornecedores"
]

ENTIDADES_REFERENCIA: tuple[str, ...] = (
    "categorias",
    "marcas",
    "fabricantes",
    "fornecedores",
)


class ReferenciaCriacao(BaseModel):
    nome: str = Field(min_length=2, max_length=120)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class ReferenciaAtualizacao(ReferenciaCriacao):
    pass


class ReferenciaResposta(ReferenciaCriacao):
    id: int
    ativo: bool


class ListaReferenciasResponse(BaseModel):
    itens: list[ReferenciaResposta]
    total: int
    limit: int
    offset: int


class MotivoRequest(BaseModel):
    motivo: str = Field(min_length=3, max_length=500)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class HistoricoReferenciaResposta(BaseModel):
    id: int
    entidade: str
    registro_id: int
    acao: str
    usuario_id: int
    criado_em: datetime
    observacao: Optional[str] = None
