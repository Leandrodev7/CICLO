"""Operacoes: referencias, estoque, veiculos, compatibilidade e orcamentos.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-02

Migration aditiva. Nao remove colunas nem constraints existentes.
O downgrade e estruturalmente possivel, mas destrutivo quando ha dados.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


TABELAS_HISTORICAS = (
    "movimentacoes_estoque",
    "compatibilidade_historico",
    "orcamento_historico",
    "orcamento_versoes",
    "produto_historico",
    "veiculo_historico",
    "referencia_historico",
)

# (tabela, coluna) -> (tipo, nullable, server_default, fk_usuario, check, indice)
TABELAS_COM_DESATIVACAO = (
    "produtos",
    "categorias",
    "marcas",
    "fabricantes",
)

NOVAS_PERMISSOES = (
    "produto:atualizar",
    "produto:excluir",
    "referencia:ler",
    "referencia:gerenciar",
    "estoque:ler",
    "estoque:movimentar",
    "estoque:conferir",
    "veiculo:ler",
    "veiculo:gerenciar",
    "compatibilidade:ler",
    "compatibilidade:confirmar",
    "compatibilidade:revogar",
    "orcamento:ler",
    "orcamento:gerenciar",
)

PERMISSOES_OPERADOR = (
    "produto:atualizar",
    "referencia:ler",
    "estoque:ler",
    "estoque:movimentar",
    "veiculo:ler",
    "compatibilidade:ler",
    "compatibilidade:confirmar",
    "orcamento:ler",
    "orcamento:gerenciar",
)


def _expressao_desativacao(tabela: str) -> str:
    return (
        "(ativo = true AND desativado_por_usuario_id IS NULL "
        "AND desativado_em IS NULL AND motivo_desativacao IS NULL) OR "
        "(ativo = false AND desativado_por_usuario_id IS NOT NULL "
        "AND desativado_em IS NOT NULL AND motivo_desativacao IS NOT NULL "
        "AND length(btrim(motivo_desativacao)) BETWEEN 3 AND 500)"
    )


def _adicionar_colunas_desativacao(tabela: str) -> None:
    op.add_column(
        tabela,
        sa.Column(
            "ativo",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
    )
    op.add_column(
        tabela,
        sa.Column("desativado_por_usuario_id", sa.BigInteger(), nullable=True),
    )
    op.add_column(
        tabela,
        sa.Column("desativado_em", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        tabela,
        sa.Column("motivo_desativacao", sa.Text(), nullable=True),
    )
    op.create_foreign_key(
        f"fk_{tabela}_desativado_por_usuario_id",
        tabela,
        "usuarios",
        ["desativado_por_usuario_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_check_constraint(
        f"ck_{tabela}_desativacao",
        tabela,
        _expressao_desativacao(tabela),
    )


def _criar_triggers_imutabilidade() -> None:
    op.execute(sa.text("""
        CREATE OR REPLACE FUNCTION fn_bloquear_alteracao_historico()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'Tabela % e append-only; % nao permitido',
                TG_TABLE_NAME, TG_OP;
        END;
        $$;
    """))

    for tabela in TABELAS_HISTORICAS:
        op.execute(sa.text(f"""
            CREATE TRIGGER tg_{tabela}_somente_insert
            BEFORE UPDATE OR DELETE ON {tabela}
            FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao_historico();
        """))
        op.execute(sa.text(f"""
            CREATE TRIGGER tg_{tabela}_sem_truncate
            BEFORE TRUNCATE ON {tabela}
            FOR EACH STATEMENT EXECUTE FUNCTION fn_bloquear_alteracao_historico();
        """))


def upgrade() -> None:
    # 1. Colunas aditivas de desativacao nas tabelas existentes.
    for tabela in TABELAS_COM_DESATIVACAO:
        _adicionar_colunas_desativacao(tabela)

    op.create_index("ix_produtos_ativo", "produtos", ["ativo"])

    # 2. Fornecedores.
    op.create_table(
        "fornecedores",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("nome", sa.String(length=120), nullable=False),
        sa.Column(
            "ativo", sa.Boolean(), server_default=sa.text("true"), nullable=False
        ),
        sa.Column("desativado_por_usuario_id", sa.BigInteger(), nullable=True),
        sa.Column("desativado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("motivo_desativacao", sa.Text(), nullable=True),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "atualizado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_fornecedores_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("nome", name="uq_fornecedores_nome"),
        sa.CheckConstraint(
            "length(btrim(nome)) BETWEEN 2 AND 120",
            name="ck_fornecedores_nome",
        ),
        sa.CheckConstraint(
            _expressao_desativacao("fornecedores"),
            name="ck_fornecedores_desativacao",
        ),
    )

    # 3. Estoques.
    op.create_table(
        "estoques",
        sa.Column("produto_id", sa.BigInteger(), primary_key=True),
        sa.Column("saldo", sa.Integer(), nullable=False),
        sa.Column(
            "atualizado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_estoques_produto_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "saldo >= 0", name="ck_estoques_saldo_nao_negativo"
        ),
    )

    # 4. Movimentacoes de estoque.
    op.create_table(
        "movimentacoes_estoque",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("produto_id", sa.BigInteger(), nullable=False),
        sa.Column("tipo", sa.String(length=20), nullable=False),
        sa.Column("quantidade", sa.Integer(), nullable=False),
        sa.Column("saldo_anterior", sa.Integer(), nullable=False),
        sa.Column("saldo_posterior", sa.Integer(), nullable=False),
        sa.Column("motivo", sa.Text(), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("chave_operacao", sa.String(length=80), nullable=False),
        sa.Column("dados_hash", sa.String(length=64), nullable=False),
        sa.Column("movimentacao_origem_id", sa.BigInteger(), nullable=True),
        sa.ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_movimentacoes_produto_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_movimentacoes_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["movimentacao_origem_id", "produto_id"],
            ["movimentacoes_estoque.id", "movimentacoes_estoque.produto_id"],
            name="fk_movimentacoes_origem_mesmo_produto",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "chave_operacao", name="uq_movimentacoes_chave_operacao"
        ),
        sa.UniqueConstraint(
            "id", "produto_id", name="uq_movimentacoes_id_produto"
        ),
        sa.CheckConstraint(
            "tipo IN ('entrada','saida','ajuste','inventario')",
            name="ck_movimentacoes_tipo",
        ),
        sa.CheckConstraint(
            "(tipo IN ('entrada','saida') AND quantidade > 0) OR "
            "(tipo IN ('ajuste','inventario') AND quantidade >= 0)",
            name="ck_movimentacoes_quantidade",
        ),
        sa.CheckConstraint(
            "saldo_anterior >= 0 AND saldo_posterior >= 0",
            name="ck_movimentacoes_saldos",
        ),
        sa.CheckConstraint(
            "length(btrim(motivo)) BETWEEN 3 AND 500",
            name="ck_movimentacoes_motivo",
        ),
        sa.CheckConstraint(
            "length(btrim(chave_operacao)) BETWEEN 8 AND 80",
            name="ck_movimentacoes_chave",
        ),
        sa.CheckConstraint(
            "dados_hash ~ '^[0-9a-f]{64}$'",
            name="ck_movimentacoes_hash",
        ),
        sa.CheckConstraint(
            "movimentacao_origem_id IS NULL OR movimentacao_origem_id <> id",
            name="ck_movimentacoes_origem_diferente",
        ),
        sa.CheckConstraint(
            "(tipo = 'entrada' AND saldo_posterior = saldo_anterior + quantidade) "
            "OR (tipo = 'saida' AND saldo_posterior = saldo_anterior - quantidade) "
            "OR (tipo IN ('ajuste','inventario') AND saldo_posterior = quantidade)",
            name="ck_movimentacoes_coerencia",
        ),
    )
    op.create_index(
        "ix_movimentacoes_produto_id", "movimentacoes_estoque", ["produto_id"]
    )
    op.create_index(
        "ix_movimentacoes_tipo", "movimentacoes_estoque", ["tipo"]
    )
    op.create_index(
        "ix_movimentacoes_criado_em", "movimentacoes_estoque", ["criado_em"]
    )
    op.create_index(
        "ix_movimentacoes_usuario_id", "movimentacoes_estoque", ["usuario_id"]
    )

    # 5. Veiculos.
    op.create_table(
        "veiculos",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("marca", sa.String(length=120), nullable=False),
        sa.Column("modelo", sa.String(length=120), nullable=False),
        sa.Column("versao", sa.String(length=120), nullable=True),
        sa.Column("ano_inicio", sa.Integer(), nullable=False),
        sa.Column("ano_fim", sa.Integer(), nullable=False),
        sa.Column(
            "ativo", sa.Boolean(), server_default=sa.text("true"), nullable=False
        ),
        sa.Column("desativado_por_usuario_id", sa.BigInteger(), nullable=True),
        sa.Column("desativado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("motivo_desativacao", sa.Text(), nullable=True),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "atualizado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_veiculos_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "ano_inicio BETWEEN 1900 AND 2100 AND "
            "ano_fim BETWEEN 1900 AND 2100 AND ano_fim >= ano_inicio",
            name="ck_veiculos_anos",
        ),
        sa.CheckConstraint(
            "length(btrim(marca)) BETWEEN 2 AND 120",
            name="ck_veiculos_marca",
        ),
        sa.CheckConstraint(
            "length(btrim(modelo)) BETWEEN 1 AND 120",
            name="ck_veiculos_modelo",
        ),
        sa.CheckConstraint(
            "versao IS NULL OR length(btrim(versao)) BETWEEN 1 AND 120",
            name="ck_veiculos_versao",
        ),
        sa.CheckConstraint(
            _expressao_desativacao("veiculos"),
            name="ck_veiculos_desativacao",
        ),
    )
    op.create_index(
        "ux_veiculos_chave",
        "veiculos",
        [
            sa.text("lower(btrim(marca))"),
            sa.text("lower(btrim(modelo))"),
            sa.text("COALESCE(lower(btrim(versao)), '')"),
            sa.text("ano_inicio"),
            sa.text("ano_fim"),
        ],
        unique=True,
    )
    op.create_index(
        "ix_veiculos_modelo",
        "veiculos",
        [sa.text("lower(btrim(modelo))")],
    )

    # 6. Historico de veiculos.
    op.create_table(
        "veiculo_historico",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("veiculo_id", sa.BigInteger(), nullable=False),
        sa.Column("acao", sa.String(length=30), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["veiculo_id"],
            ["veiculos.id"],
            name="fk_veiculo_historico_veiculo_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_veiculo_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "acao IN ('criado','atualizado','desativado','reativado')",
            name="ck_veiculo_historico_acao",
        ),
        sa.CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_veiculo_historico_observacao",
        ),
        sa.CheckConstraint(
            "acao <> 'desativado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_veiculo_historico_desativacao_motivo",
        ),
    )
    op.create_index(
        "ix_veiculo_historico_veiculo_id",
        "veiculo_historico",
        ["veiculo_id"],
    )

    # 7. Compatibilidades.
    op.create_table(
        "compatibilidades",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("produto_id", sa.BigInteger(), nullable=False),
        sa.Column("veiculo_id", sa.BigInteger(), nullable=False),
        sa.Column("fonte", sa.Text(), nullable=False),
        sa.Column("confirmado_por_usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "confirmado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.Column(
            "ativo", sa.Boolean(), server_default=sa.text("true"), nullable=False
        ),
        sa.Column("desativado_por_usuario_id", sa.BigInteger(), nullable=True),
        sa.Column("desativado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("motivo_desativacao", sa.Text(), nullable=True),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_compatibilidades_produto_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["veiculo_id"],
            ["veiculos.id"],
            name="fk_compatibilidades_veiculo_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["confirmado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_compatibilidades_confirmado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_compatibilidades_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "length(btrim(fonte)) BETWEEN 3 AND 500",
            name="ck_compatibilidades_fonte",
        ),
        sa.CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_compatibilidades_observacao",
        ),
        sa.CheckConstraint(
            _expressao_desativacao("compatibilidades"),
            name="ck_compatibilidades_desativacao",
        ),
    )
    op.create_index(
        "uq_compatibilidades_ativas",
        "compatibilidades",
        ["produto_id", "veiculo_id"],
        unique=True,
        postgresql_where=sa.text("ativo = true"),
    )
    op.create_index(
        "ix_compatibilidades_produto_id", "compatibilidades", ["produto_id"]
    )
    op.create_index(
        "ix_compatibilidades_veiculo_id", "compatibilidades", ["veiculo_id"]
    )

    # 8. Historico de compatibilidade.
    op.create_table(
        "compatibilidade_historico",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("compatibilidade_id", sa.BigInteger(), nullable=False),
        sa.Column("acao", sa.String(length=30), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["compatibilidade_id"],
            ["compatibilidades.id"],
            name="fk_compatibilidade_historico_compatibilidade_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_compatibilidade_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "acao IN ('confirmada','desativada')",
            name="ck_compatibilidade_historico_acao",
        ),
        sa.CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_compatibilidade_historico_observacao",
        ),
        sa.CheckConstraint(
            "acao <> 'desativada' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_compatibilidade_historico_desativacao_motivo",
        ),
    )
    op.create_index(
        "ix_compatibilidade_historico_compatibilidade_id",
        "compatibilidade_historico",
        ["compatibilidade_id"],
    )

    # 9. Orcamentos.
    op.create_table(
        "orcamentos",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("cliente_nome", sa.String(length=150), nullable=False),
        sa.Column("observacoes", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'rascunho'"),
            nullable=False,
        ),
        sa.Column(
            "versao", sa.Integer(), server_default=sa.text("1"), nullable=False
        ),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "atualizado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_orcamentos_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "length(btrim(cliente_nome)) BETWEEN 2 AND 150",
            name="ck_orcamentos_cliente_nome",
        ),
        sa.CheckConstraint(
            "observacoes IS NULL OR length(btrim(observacoes)) <= 2000",
            name="ck_orcamentos_observacoes",
        ),
        sa.CheckConstraint(
            "status IN ('rascunho','enviado','aprovado','cancelado')",
            name="ck_orcamentos_status",
        ),
        sa.CheckConstraint("versao >= 1", name="ck_orcamentos_versao"),
    )
    op.create_index("ix_orcamentos_status", "orcamentos", ["status"])
    op.create_index("ix_orcamentos_criado_em", "orcamentos", ["criado_em"])
    op.create_index("ix_orcamentos_usuario_id", "orcamentos", ["usuario_id"])

    # 10. Itens de orcamento.
    op.create_table(
        "orcamento_itens",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("orcamento_id", sa.BigInteger(), nullable=False),
        sa.Column("produto_id", sa.BigInteger(), nullable=False),
        sa.Column("produto_nome", sa.String(length=150), nullable=False),
        sa.Column("produto_sku", sa.String(length=40), nullable=False),
        sa.Column("descricao", sa.Text(), nullable=True),
        sa.Column("quantidade", sa.Integer(), nullable=False),
        sa.Column("preco_unitario", sa.Numeric(12, 2), nullable=False),
        sa.Column("subtotal", sa.Numeric(18, 2), nullable=False),
        sa.ForeignKeyConstraint(
            ["orcamento_id"],
            ["orcamentos.id"],
            name="fk_orcamento_itens_orcamento_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_orcamento_itens_produto_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "quantidade > 0 AND quantidade <= 1000000",
            name="ck_orcamento_itens_quantidade",
        ),
        sa.CheckConstraint(
            "preco_unitario >= 0 AND preco_unitario <= 9999999.99",
            name="ck_orcamento_itens_preco",
        ),
        sa.CheckConstraint(
            "subtotal >= 0 AND subtotal = quantidade * preco_unitario",
            name="ck_orcamento_itens_subtotal",
        ),
        sa.CheckConstraint(
            "descricao IS NULL OR length(btrim(descricao)) <= 2000",
            name="ck_orcamento_itens_descricao",
        ),
    )
    op.create_index(
        "ix_orcamento_itens_orcamento_id",
        "orcamento_itens",
        ["orcamento_id"],
    )

    # 11. Historico de orcamento.
    op.create_table(
        "orcamento_historico",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("orcamento_id", sa.BigInteger(), nullable=False),
        sa.Column("acao", sa.String(length=30), nullable=False),
        sa.Column("versao", sa.Integer(), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["orcamento_id"],
            ["orcamentos.id"],
            name="fk_orcamento_historico_orcamento_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_orcamento_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "acao IN ('criado','atualizado','status_alterado','versao_gerada','cancelado')",
            name="ck_orcamento_historico_acao",
        ),
        sa.CheckConstraint(
            "versao >= 1", name="ck_orcamento_historico_versao"
        ),
        sa.CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_orcamento_historico_observacao",
        ),
        sa.CheckConstraint(
            "acao <> 'cancelado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_orcamento_historico_cancelamento_motivo",
        ),
    )
    op.create_index(
        "ix_orcamento_historico_orcamento_id",
        "orcamento_historico",
        ["orcamento_id"],
    )

    # 12. Versoes de orcamento.
    op.create_table(
        "orcamento_versoes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("orcamento_id", sa.BigInteger(), nullable=False),
        sa.Column("versao", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("motivo", sa.Text(), nullable=False),
        sa.Column("conteudo", postgresql.JSONB(), nullable=False),
        sa.ForeignKeyConstraint(
            ["orcamento_id"],
            ["orcamentos.id"],
            name="fk_orcamento_versoes_orcamento_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_orcamento_versoes_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("versao >= 1", name="ck_orcamento_versoes_versao"),
        sa.CheckConstraint(
            "status IN ('rascunho','enviado','aprovado','cancelado')",
            name="ck_orcamento_versoes_status",
        ),
        sa.CheckConstraint(
            "length(btrim(motivo)) BETWEEN 3 AND 500",
            name="ck_orcamento_versoes_motivo",
        ),
        sa.UniqueConstraint(
            "orcamento_id", "versao", name="uq_orcamento_versoes_numero"
        ),
    )
    op.create_index(
        "ix_orcamento_versoes_orcamento_id",
        "orcamento_versoes",
        ["orcamento_id"],
    )

    # 13. Historico de produto.
    op.create_table(
        "produto_historico",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("produto_id", sa.BigInteger(), nullable=False),
        sa.Column("acao", sa.String(length=30), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["produto_id"],
            ["produtos.id"],
            name="fk_produto_historico_produto_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_produto_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "acao IN ('criado','atualizado','desativado','reativado')",
            name="ck_produto_historico_acao",
        ),
        sa.CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_produto_historico_observacao",
        ),
        sa.CheckConstraint(
            "acao <> 'desativado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_produto_historico_desativacao_motivo",
        ),
    )
    op.create_index(
        "ix_produto_historico_produto_id",
        "produto_historico",
        ["produto_id"],
    )

    # 14. Historico de referencias.
    op.create_table(
        "referencia_historico",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("entidade", sa.String(length=20), nullable=False),
        sa.Column("registro_id", sa.BigInteger(), nullable=False),
        sa.Column("acao", sa.String(length=30), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("observacao", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_referencia_historico_usuario_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "entidade IN ('categorias','marcas','fabricantes','fornecedores')",
            name="ck_referencia_historico_entidade",
        ),
        sa.CheckConstraint(
            "acao IN ('criado','atualizado','desativado','reativado')",
            name="ck_referencia_historico_acao",
        ),
        sa.CheckConstraint(
            "observacao IS NULL OR length(btrim(observacao)) <= 2000",
            name="ck_referencia_historico_observacao",
        ),
        sa.CheckConstraint(
            "acao <> 'desativado' OR (observacao IS NOT NULL AND "
            "length(btrim(observacao)) BETWEEN 3 AND 500)",
            name="ck_referencia_historico_desativacao_motivo",
        ),
    )
    op.create_index(
        "ix_referencia_historico_registro",
        "referencia_historico",
        ["entidade", "registro_id"],
    )

    # 15. Permissoes novas e vinculos por papel.
    valores = ", ".join(f"('{codigo}')" for codigo in NOVAS_PERMISSOES)
    operador = ", ".join(f"'{codigo}'" for codigo in PERMISSOES_OPERADOR)
    op.execute(sa.text(f"""
        INSERT INTO permissoes (codigo) VALUES {valores}
        ON CONFLICT (codigo) DO NOTHING;

        INSERT INTO papel_permissao (papel_id, permissao_id)
        SELECT p.id, q.id
        FROM papeis p
        CROSS JOIN permissoes q
        WHERE p.codigo = 'administrador'
        ON CONFLICT DO NOTHING;

        INSERT INTO papel_permissao (papel_id, permissao_id)
        SELECT p.id, q.id
        FROM papeis p
        CROSS JOIN permissoes q
        WHERE p.codigo = 'operador'
          AND q.codigo IN ({operador})
        ON CONFLICT DO NOTHING;
    """))

    # 16. Imutabilidade dos historicos.
    _criar_triggers_imutabilidade()


def downgrade() -> None:
    # 1. Triggers de imutabilidade.
    for tabela in TABELAS_HISTORICAS:
        op.execute(sa.text(
            f"DROP TRIGGER IF EXISTS tg_{tabela}_sem_truncate ON {tabela}"
        ))
        op.execute(sa.text(
            f"DROP TRIGGER IF EXISTS tg_{tabela}_somente_insert ON {tabela}"
        ))

    # 2. Funcao.
    op.execute(sa.text("DROP FUNCTION IF EXISTS fn_bloquear_alteracao_historico()"))

    # 3. Indices criados pela 0003.
    indices = (
        ("ix_produtos_ativo", "produtos"),
        ("ix_movimentacoes_produto_id", "movimentacoes_estoque"),
        ("ix_movimentacoes_tipo", "movimentacoes_estoque"),
        ("ix_movimentacoes_criado_em", "movimentacoes_estoque"),
        ("ix_movimentacoes_usuario_id", "movimentacoes_estoque"),
        ("ux_veiculos_chave", "veiculos"),
        ("ix_veiculos_modelo", "veiculos"),
        ("ix_veiculo_historico_veiculo_id", "veiculo_historico"),
        ("uq_compatibilidades_ativas", "compatibilidades"),
        ("ix_compatibilidades_produto_id", "compatibilidades"),
        ("ix_compatibilidades_veiculo_id", "compatibilidades"),
        (
            "ix_compatibilidade_historico_compatibilidade_id",
            "compatibilidade_historico",
        ),
        ("ix_orcamentos_status", "orcamentos"),
        ("ix_orcamentos_criado_em", "orcamentos"),
        ("ix_orcamentos_usuario_id", "orcamentos"),
        ("ix_orcamento_itens_orcamento_id", "orcamento_itens"),
        ("ix_orcamento_historico_orcamento_id", "orcamento_historico"),
        ("ix_orcamento_versoes_orcamento_id", "orcamento_versoes"),
        ("ix_produto_historico_produto_id", "produto_historico"),
        ("ix_referencia_historico_registro", "referencia_historico"),
    )
    for nome, tabela in indices:
        op.drop_index(nome, table_name=tabela)

    # 4. Vinculos das permissoes novas.
    valores = ", ".join(f"'{codigo}'" for codigo in NOVAS_PERMISSOES)
    op.execute(sa.text(f"""
        DELETE FROM papel_permissao
        WHERE permissao_id IN (
            SELECT id FROM permissoes WHERE codigo IN ({valores})
        );
    """))

    # 5. Permissoes novas.
    op.execute(sa.text(f"""
        DELETE FROM permissoes WHERE codigo IN ({valores});
    """))

    # 6. Tabelas novas na ordem inversa das dependencias.
    for tabela in (
        "referencia_historico",
        "produto_historico",
        "orcamento_versoes",
        "orcamento_historico",
        "orcamento_itens",
        "orcamentos",
        "compatibilidade_historico",
        "compatibilidades",
        "veiculo_historico",
        "veiculos",
        "movimentacoes_estoque",
        "estoques",
        "fornecedores",
    ):
        op.drop_table(tabela)

    # 7. Constraints, FKs e colunas aditivas.
    for tabela in TABELAS_COM_DESATIVACAO:
        op.drop_constraint(f"ck_{tabela}_desativacao", tabela, type_="check")
        op.drop_constraint(
            f"fk_{tabela}_desativado_por_usuario_id",
            tabela,
            type_="foreignkey",
        )
        op.drop_column(tabela, "motivo_desativacao")
        op.drop_column(tabela, "desativado_em")
        op.drop_column(tabela, "desativado_por_usuario_id")
        op.drop_column(tabela, "ativo")
