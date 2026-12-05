from datetime import datetime
from decimal import Decimal
from typing import Any, Literal, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
)

StatusOrcamento = Literal["rascunho", "enviado", "aprovado", "cancelado"]

PRECO_MAXIMO = Decimal("9999999.99")


class OrcamentoItemCriacao(BaseModel):
    produto_id: int = Field(gt=0)
    quantidade: int = Field(ge=1, le=1_000_000)
    preco_unitario: Decimal = Field(
        ge=0, le=PRECO_MAXIMO, decimal_places=2
    )
    descricao: Optional[str] = Field(default=None, max_length=2000)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @field_validator("descricao")
    @classmethod
    def normalizar_descricao(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None


class OrcamentoCriacao(BaseModel):
    cliente_nome: str = Field(min_length=2, max_length=150)
    observacoes: Optional[str] = Field(default=None, max_length=2000)
    status: Literal["rascunho"] = "rascunho"
    itens: list[OrcamentoItemCriacao] = Field(min_length=1, max_length=200)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @field_validator("observacoes")
    @classmethod
    def normalizar_observacoes(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None


class OrcamentoAtualizacao(BaseModel):
    cliente_nome: str = Field(min_length=2, max_length=150)
    observacoes: Optional[str] = Field(default=None, max_length=2000)
    status: Optional[StatusOrcamento] = None
    itens: list[OrcamentoItemCriacao] = Field(min_length=1, max_length=200)
    motivo_revisao: Optional[str] = Field(default=None, min_length=3, max_length=500)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @field_validator("observacoes")
    @classmethod
    def normalizar_observacoes(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None

    @field_validator("motivo_revisao")
    @classmethod
    def normalizar_motivo(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None


class OrcamentoStatusAtualizacao(BaseModel):
    status: Literal["rascunho", "enviado", "aprovado"]
    motivo: Optional[str] = Field(default=None, min_length=3, max_length=500)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @field_validator("motivo")
    @classmethod
    def normalizar_motivo(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None


class OrcamentoItemResposta(BaseModel):
    id: int
    produto_id: int
    produto_nome: str
    produto_sku: str
    descricao: Optional[str] = None
    quantidade: int
    preco_unitario: Decimal
    subtotal: Decimal


class OrcamentoResposta(BaseModel):
    id: int
    cliente_nome: str
    observacoes: Optional[str] = None
    status: StatusOrcamento
    versao: int
    usuario_id: int
    criado_em: datetime
    atualizado_em: datetime
    itens: list[OrcamentoItemResposta]
    total: Decimal


class ListaOrcamentosResponse(BaseModel):
    itens: list[OrcamentoResposta]
    total: int
    limit: int
    offset: int


class HistoricoOrcamentoResposta(BaseModel):
    id: int
    orcamento_id: int
    acao: str
    versao: int
    usuario_id: int
    criado_em: datetime
    observacao: Optional[str] = None


class VersaoOrcamentoResposta(BaseModel):
    id: int
    orcamento_id: int
    versao: int
    status: str
    usuario_id: int
    criado_em: datetime
    motivo: str


class VersaoOrcamentoDetalheResposta(VersaoOrcamentoResposta):
    conteudo: dict[str, Any]
