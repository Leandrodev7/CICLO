from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.produto import EXPRESSAO_DESATIVACAO


class Fornecedor(Base):
    __tablename__ = "fornecedores"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(120), nullable=False)
    ativo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    desativado_por_usuario_id: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
    desativado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    motivo_desativacao: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_fornecedores_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        UniqueConstraint("nome", name="uq_fornecedores_nome"),
        CheckConstraint(
            "length(btrim(nome)) BETWEEN 2 AND 120",
            name="ck_fornecedores_nome",
        ),
        CheckConstraint(
            EXPRESSAO_DESATIVACAO, name="ck_fornecedores_desativacao"
        ),
    )


class Estoque(Base):
    __tablename__ = "estoques"

    produto_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    saldo: Mapped[int] = mapped_column(Integer, nullable=False)
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_estoques_produto_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "saldo >= 0", name="ck_estoques_saldo_nao_negativo"
        ),
    )


class MovimentacaoEstoque(Base):
    __tablename__ = "movimentacoes_estoque"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    produto_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    quantidade: Mapped[int] = mapped_column(Integer, nullable=False)
    saldo_anterior: Mapped[int] = mapped_column(Integer, nullable=False)
    saldo_posterior: Mapped[int] = mapped_column(Integer, nullable=False)
    motivo: Mapped[str] = mapped_column(Text, nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    chave_operacao: Mapped[str] = mapped_column(String(80), nullable=False)
    dados_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    movimentacao_origem_id: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_movimentacoes_produto_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_movimentacoes_usuario_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["movimentacao_origem_id", "produto_id"],
            ["movimentacoes_estoque.id", "movimentacoes_estoque.produto_id"],
            name="fk_movimentacoes_origem_mesmo_produto",
            ondelete="RESTRICT",
        ),
        UniqueConstraint(
            "chave_operacao", name="uq_movimentacoes_chave_operacao"
        ),
        UniqueConstraint(
            "id", "produto_id", name="uq_movimentacoes_id_produto"
        ),
        CheckConstraint(
            "tipo IN ('entrada','saida','ajuste','inventario')",
            name="ck_movimentacoes_tipo",
        ),
        CheckConstraint(
            "(tipo IN ('entrada','saida') AND quantidade > 0) OR "
            "(tipo IN ('ajuste','inventario') AND quantidade >= 0)",
            name="ck_movimentacoes_quantidade",
        ),
        CheckConstraint(
            "saldo_anterior >= 0 AND saldo_posterior >= 0",
            name="ck_movimentacoes_saldos",
        ),
        CheckConstraint(
            "length(btrim(motivo)) BETWEEN 3 AND 500",
            name="ck_movimentacoes_motivo",
        ),
        CheckConstraint(
            "length(btrim(chave_operacao)) BETWEEN 8 AND 80",
            name="ck_movimentacoes_chave",
        ),
        CheckConstraint(
            "dados_hash ~ '^[0-9a-f]{64}$'",
            name="ck_movimentacoes_hash",
        ),
        CheckConstraint(
            "movimentacao_origem_id IS NULL OR movimentacao_origem_id <> id",
            name="ck_movimentacoes_origem_diferente",
        ),
        CheckConstraint(
            "(tipo = 'entrada' AND saldo_posterior = saldo_anterior + quantidade) "
            "OR (tipo = 'saida' AND saldo_posterior = saldo_anterior - quantidade) "
            "OR (tipo IN ('ajuste','inventario') AND saldo_posterior = quantidade)",
            name="ck_movimentacoes_coerencia",
        ),
        Index("ix_movimentacoes_produto_id", "produto_id"),
        Index("ix_movimentacoes_tipo", "tipo"),
        Index("ix_movimentacoes_criado_em", "criado_em"),
        Index("ix_movimentacoes_usuario_id", "usuario_id"),
    )


class Veiculo(Base):
    __tablename__ = "veiculos"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    marca: Mapped[str] = mapped_column(String(120), nullable=False)
    modelo: Mapped[str] = mapped_column(String(120), nullable=False)
    versao: Mapped[str | None] = mapped_column(String(120), nullable=True)
    ano_inicio: Mapped[int] = mapped_column(Integer, nullable=False)
    ano_fim: Mapped[int] = mapped_column(Integer, nullable=False)
    ativo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    desativado_por_usuario_id: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
    desativado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    motivo_desativacao: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_veiculos_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "ano_inicio BETWEEN 1900 AND 2100 AND "
            "ano_fim BETWEEN 1900 AND 2100 AND ano_fim >= ano_inicio",
            name="ck_veiculos_anos",
        ),
        CheckConstraint(
            "length(btrim(marca)) BETWEEN 2 AND 120",
            name="ck_veiculos_marca",
        ),
        CheckConstraint(
            "length(btrim(modelo)) BETWEEN 1 AND 120",
            name="ck_veiculos_modelo",
        ),
        CheckConstraint(
            "versao IS NULL OR length(btrim(versao)) BETWEEN 1 AND 120",
            name="ck_veiculos_versao",
        ),
        CheckConstraint(
            EXPRESSAO_DESATIVACAO, name="ck_veiculos_desativacao"
        ),
    )


class VeiculoHistorico(Base):
    __tablename__ = "veiculo_historico"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    veiculo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    acao: Mapped[str] = mapped_column(String(30), nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    observacao: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["veiculo_id"],
            ["veiculos.id"],
            name="fk_veiculo_historico_veiculo_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_veiculo_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "acao IN ('criado','atualizado','desativado','reativado')",
            name="ck_veiculo_historico_acao",
        ),
        CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_veiculo_historico_observacao",
        ),
        CheckConstraint(
            "acao <> 'desativado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_veiculo_historico_desativacao_motivo",
        ),
        Index("ix_veiculo_historico_veiculo_id", "veiculo_id"),
    )


class Compatibilidade(Base):
    __tablename__ = "compatibilidades"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    produto_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    veiculo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    fonte: Mapped[str] = mapped_column(Text, nullable=False)
    confirmado_por_usuario_id: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )
    confirmado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    observacao: Mapped[str | None] = mapped_column(Text, nullable=True)
    ativo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    desativado_por_usuario_id: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
    desativado_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    motivo_desativacao: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_compatibilidades_produto_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["veiculo_id"],
            ["veiculos.id"],
            name="fk_compatibilidades_veiculo_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["confirmado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_compatibilidades_confirmado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_compatibilidades_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "length(btrim(fonte)) BETWEEN 3 AND 500",
            name="ck_compatibilidades_fonte",
        ),
        CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_compatibilidades_observacao",
        ),
        CheckConstraint(
            EXPRESSAO_DESATIVACAO, name="ck_compatibilidades_desativacao"
        ),
        Index("ix_compatibilidades_produto_id", "produto_id"),
        Index("ix_compatibilidades_veiculo_id", "veiculo_id"),
    )


class CompatibilidadeHistorico(Base):
    __tablename__ = "compatibilidade_historico"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    compatibilidade_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    acao: Mapped[str] = mapped_column(String(30), nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    observacao: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["compatibilidade_id"],
            ["compatibilidades.id"],
            name="fk_compatibilidade_historico_compatibilidade_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_compatibilidade_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "acao IN ('confirmada','desativada')",
            name="ck_compatibilidade_historico_acao",
        ),
        CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_compatibilidade_historico_observacao",
        ),
        CheckConstraint(
            "acao <> 'desativada' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_compatibilidade_historico_desativacao_motivo",
        ),
        Index(
            "ix_compatibilidade_historico_compatibilidade_id",
            "compatibilidade_id",
        ),
    )


class Orcamento(Base):
    __tablename__ = "orcamentos"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    cliente_nome: Mapped[str] = mapped_column(String(150), nullable=False)
    observacoes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'rascunho'")
    )
    versao: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("1")
    )
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_orcamentos_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "length(btrim(cliente_nome)) BETWEEN 2 AND 150",
            name="ck_orcamentos_cliente_nome",
        ),
        CheckConstraint(
            "observacoes IS NULL OR length(btrim(observacoes)) <= 2000",
            name="ck_orcamentos_observacoes",
        ),
        CheckConstraint(
            "status IN ('rascunho','enviado','aprovado','cancelado')",
            name="ck_orcamentos_status",
        ),
        CheckConstraint("versao >= 1", name="ck_orcamentos_versao"),
        Index("ix_orcamentos_status", "status"),
        Index("ix_orcamentos_criado_em", "criado_em"),
        Index("ix_orcamentos_usuario_id", "usuario_id"),
    )


class OrcamentoItem(Base):
    __tablename__ = "orcamento_itens"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    orcamento_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    produto_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    produto_nome: Mapped[str] = mapped_column(String(150), nullable=False)
    produto_sku: Mapped[str] = mapped_column(String(40), nullable=False)
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True)
    quantidade: Mapped[int] = mapped_column(Integer, nullable=False)
    preco_unitario: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(
            ["orcamento_id"],
            ["orcamentos.id"],
            name="fk_orcamento_itens_orcamento_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_orcamento_itens_produto_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "quantidade > 0 AND quantidade <= 1000000",
            name="ck_orcamento_itens_quantidade",
        ),
        CheckConstraint(
            "preco_unitario >= 0 AND preco_unitario <= 9999999.99",
            name="ck_orcamento_itens_preco",
        ),
        CheckConstraint(
            "subtotal >= 0 AND subtotal = quantidade * preco_unitario",
            name="ck_orcamento_itens_subtotal",
        ),
        CheckConstraint(
            "descricao IS NULL OR length(btrim(descricao)) <= 2000",
            name="ck_orcamento_itens_descricao",
        ),
        Index("ix_orcamento_itens_orcamento_id", "orcamento_id"),
    )


class OrcamentoHistorico(Base):
    __tablename__ = "orcamento_historico"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    orcamento_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    acao: Mapped[str] = mapped_column(String(30), nullable=False)
    versao: Mapped[int] = mapped_column(Integer, nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    observacao: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["orcamento_id"],
            ["orcamentos.id"],
            name="fk_orcamento_historico_orcamento_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_orcamento_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "acao IN ('criado','atualizado','status_alterado','versao_gerada','cancelado')",
            name="ck_orcamento_historico_acao",
        ),
        CheckConstraint(
            "versao >= 1", name="ck_orcamento_historico_versao"
        ),
        CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_orcamento_historico_observacao",
        ),
        CheckConstraint(
            "acao <> 'cancelado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_orcamento_historico_cancelamento_motivo",
        ),
        Index("ix_orcamento_historico_orcamento_id", "orcamento_id"),
    )


class OrcamentoVersao(Base):
    __tablename__ = "orcamento_versoes"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    orcamento_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    versao: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    motivo: Mapped[str] = mapped_column(Text, nullable=False)
    conteudo: Mapped[dict] = mapped_column(JSONB, nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(
            ["orcamento_id"],
            ["orcamentos.id"],
            name="fk_orcamento_versoes_orcamento_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_orcamento_versoes_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint("versao >= 1", name="ck_orcamento_versoes_versao"),
        CheckConstraint(
            "status IN ('rascunho','enviado','aprovado','cancelado')",
            name="ck_orcamento_versoes_status",
        ),
        CheckConstraint(
            "length(btrim(motivo)) BETWEEN 3 AND 500",
            name="ck_orcamento_versoes_motivo",
        ),
        UniqueConstraint(
            "orcamento_id", "versao", name="uq_orcamento_versoes_numero"
        ),
        Index("ix_orcamento_versoes_orcamento_id", "orcamento_id"),
    )


class ProdutoHistorico(Base):
    __tablename__ = "produto_historico"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    produto_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    acao: Mapped[str] = mapped_column(String(30), nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    observacao: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_produto_historico_produto_id",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_produto_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "acao IN ('criado','atualizado','desativado','reativado')",
            name="ck_produto_historico_acao",
        ),
        CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_produto_historico_observacao",
        ),
        CheckConstraint(
            "acao <> 'desativado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_produto_historico_desativacao_motivo",
        ),
        Index("ix_produto_historico_produto_id", "produto_id"),
    )


class ReferenciaHistorico(Base):
    __tablename__ = "referencia_historico"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    entidade: Mapped[str] = mapped_column(String(20), nullable=False)
    registro_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    acao: Mapped[str] = mapped_column(String(30), nullable=False)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    observacao: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_referencia_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "entidade IN ('categorias','marcas','fabricantes','fornecedores')",
            name="ck_referencia_historico_entidade",
        ),
        CheckConstraint(
            "acao IN ('criado','atualizado','desativado','reativado')",
            name="ck_referencia_historico_acao",
        ),
        CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_referencia_historico_observacao",
        ),
        CheckConstraint(
            "acao <> 'desativado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_referencia_historico_desativacao_motivo",
        ),
        Index("ix_referencia_historico_registro", "entidade", "registro_id"),
    )


# Indices funcionais e parciais declarados fora da classe para usar as colunas
# reais (InstrumentedAttribute) e espelhar exatamente a migration 0003.
Index(
    "ux_veiculos_chave",
    func.lower(func.btrim(Veiculo.marca)),
    func.lower(func.btrim(Veiculo.modelo)),
    func.coalesce(func.lower(func.btrim(Veiculo.versao)), ""),
    Veiculo.ano_inicio,
    Veiculo.ano_fim,
    unique=True,
)
Index("ix_veiculos_modelo", func.lower(func.btrim(Veiculo.modelo)))
Index(
    "uq_compatibilidades_ativas",
    Compatibilidade.produto_id,
    Compatibilidade.veiculo_id,
    unique=True,
    postgresql_where=text("ativo = true"),
)
