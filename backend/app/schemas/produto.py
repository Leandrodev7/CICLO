from pydantic import BaseModel, Field, ConfigDict, field_validator
from typing import Optional


class ProdutoBase(BaseModel):
    nome: str = Field(min_length=2, max_length=150)
    sku: str = Field(min_length=3, max_length=40)
    codigo_barras: Optional[str] = Field(default=None, max_length=50)
    descricao: Optional[str] = Field(default=None, max_length=1000)
    categoria_id: Optional[int] = Field(default=None, gt=0)
    marca_id: Optional[int] = Field(default=None, gt=0)
    fabricante_id: Optional[int] = Field(default=None, gt=0)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @field_validator("codigo_barras")
    @classmethod
    def tratar_codigo_barras_vazio(cls, valor: Optional[str]) -> Optional[str]:
        return valor or None


class ProdutoCriacao(ProdutoBase):
    pass


class ProdutoResposta(ProdutoBase):
    id: int


class ProdutoValidado(ProdutoBase):
    pass


class CadastroValidadoResponse(BaseModel):
    mensagem: str
    produto: ProdutoValidado


class ListaProdutosResponse(BaseModel):
    itens: list[ProdutoResposta]
    total: int
    limit: int
    offset: int