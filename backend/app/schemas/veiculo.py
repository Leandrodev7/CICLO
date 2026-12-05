from datetime import datetime
from typing import Literal, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)


class VeiculoBase(BaseModel):
    marca: str = Field(min_length=2, max_length=120)
    modelo: str = Field(min_length=1, max_length=120)
    versao: Optional[str] = Field(default=None, max_length=120)
    ano_inicio: int = Field(ge=1900, le=2100)
    ano_fim: int = Field(ge=1900, le=2100)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @field_validator("versao")
    @classmethod
    def normalizar_versao(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None

    @model_validator(mode="after")
    def validar_anos(self):
        if self.ano_fim < self.ano_inicio:
            raise ValueError("Ano final não pode ser menor que o ano inicial.")
        return self


class VeiculoCriacao(VeiculoBase):
    pass


class VeiculoAtualizacao(VeiculoBase):
    pass


class VeiculoResposta(VeiculoBase):
    id: int
    ativo: bool


class ListaVeiculosResponse(BaseModel):
    itens: list[VeiculoResposta]
    total: int
    limit: int
    offset: int


class CompatibilidadeCriacao(BaseModel):
    confirmado: Literal[True]
    fonte: str = Field(min_length=3, max_length=500)
    observacao: Optional[str] = Field(default=None, max_length=2000)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class CompatibilidadeResposta(BaseModel):
    id: int
    produto_id: int
    veiculo_id: int
    fonte: str
    confirmado_por_usuario_id: int
    confirmado_em: datetime
    observacao: Optional[str] = None
    ativo: bool


class ListaCompatibilidadesResponse(BaseModel):
    itens: list[CompatibilidadeResposta]


class HistoricoVeiculoResposta(BaseModel):
    id: int
    veiculo_id: int
    acao: str
    usuario_id: int
    criado_em: datetime
    observacao: Optional[str] = None


class HistoricoCompatibilidadeResposta(BaseModel):
    id: int
    compatibilidade_id: int
    acao: str
    usuario_id: int
    criado_em: datetime
    observacao: Optional[str] = None
