from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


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


class ProdutoAtualizacao(ProdutoBase):
    pass


class ProdutoResposta(ProdutoBase):
    id: int
    ativo: bool = True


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


class HistoricoProdutoResposta(BaseModel):
    id: int
    produto_id: int
    acao: str
    usuario_id: int
    criado_em: datetime
    observacao: Optional[str] = None
