from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

TipoMovimentacao = Literal["entrada", "saida", "ajuste", "inventario"]

QUANTIDADE_MAXIMA = 2_147_483_647


class MovimentacaoCriacao(BaseModel):
    produto_id: int = Field(gt=0)
    tipo: TipoMovimentacao
    quantidade: int = Field(ge=0, le=QUANTIDADE_MAXIMA)
    motivo: str = Field(min_length=3, max_length=500)
    chave_operacao: str = Field(min_length=8, max_length=80)
    movimentacao_origem_id: Optional[int] = Field(default=None, gt=0)

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    @model_validator(mode="after")
    def validar_quantidade_por_tipo(self):
        if self.tipo in ("entrada", "saida") and self.quantidade <= 0:
            raise ValueError(
                "Entradas e saídas exigem quantidade maior que zero."
            )
        return self


class MovimentacaoResposta(BaseModel):
    id: int
    produto_id: int
    tipo: str
    quantidade: int
    saldo_anterior: int
    saldo_posterior: int
    motivo: str
    usuario_id: int
    criado_em: datetime
    chave_operacao: str
    movimentacao_origem_id: Optional[int] = None


class ListaMovimentacoesResponse(BaseModel):
    itens: list[MovimentacaoResposta]
    total: int
    limit: int
    offset: int


class SaldoEstoqueResposta(BaseModel):
    produto_id: int
    saldo: int
    atualizado_em: Optional[datetime] = None


class ResumoEstoqueResposta(BaseModel):
    produtos_ativos: int
    produtos_com_saldo: int
    saldo_total: int
    movimentacoes_recentes: list[MovimentacaoResposta]


class ConferenciaEstoqueResposta(BaseModel):
    produto_id: int
    saldo_atual: int
    saldo_reconstruido: int
    cadeia_consistente: bool
    consistente: bool
    total_movimentacoes: int
    divergencias: list[str]
