from pydantic import BaseModel, Field, ConfigDict
from typing import Optional


class ProdutoBase(BaseModel):
    nome: str = Field(min_length=2, max_length=150)
    sku: str = Field(min_length=3, max_length=40)
    codigo_barras: Optional[str] = Field(default=None, max_length=50)
    descricao: Optional[str] = Field(default=None, max_length=1000)
    categoria_id: Optional[int] = None
    marca_id: Optional[int] = None
    fabricante_id: Optional[int] = None

    model_config = ConfigDict(str_strip_whitespace=True)


class ProdutoCriacao(ProdutoBase):
    pass


class ProdutoResposta(ProdutoBase):
    id: int


class ProdutoValidado(ProdutoBase):
    pass


class CadastroValidadoResponse(BaseModel):
    mensagem: str
    produto: ProdutoValidado