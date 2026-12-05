"""Cria identidade, autenticação e permissões.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-01

"""
from alembic import op
import sqlalchemy as sa


revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "papeis",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("codigo", sa.String(length=40), nullable=False),
        sa.UniqueConstraint("codigo", name="uq_papeis_codigo"),
    )

    op.create_table(
        "permissoes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("codigo", sa.String(length=80), nullable=False),
        sa.UniqueConstraint("codigo", name="uq_permissoes_codigo"),
    )

    op.create_table(
        "papel_permissao",
        sa.Column("papel_id", sa.BigInteger(), nullable=False),
        sa.Column("permissao_id", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(
            ["papel_id"], ["papeis.id"],
            name="fk_papel_permissao_papel_id", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["permissao_id"], ["permissoes.id"],
            name="fk_papel_permissao_permissao_id", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("papel_id", "permissao_id"),
    )

    op.create_table(
        "usuarios",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("login", sa.String(length=80), nullable=False),
        sa.Column("senha_hash", sa.Text(), nullable=False),
        sa.Column(
            "ativo", sa.Boolean(), server_default=sa.text("true"), nullable=False
        ),
        sa.Column("papel_id", sa.BigInteger(), nullable=False),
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
            ["papel_id"], ["papeis.id"],
            name="fk_usuarios_papel_id", ondelete="RESTRICT"
        ),
        sa.UniqueConstraint("login", name="uq_usuarios_login"),
    )

    op.create_table(
        "sessoes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "criado_em",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("expira_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revogada_em", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["usuario_id"], ["usuarios.id"],
            name="fk_sessoes_usuario_id", ondelete="CASCADE"
        ),
    )
    op.create_index(
        "ix_sessoes_token_hash", "sessoes", ["token_hash"], unique=True
    )
    op.create_index("ix_sessoes_usuario_id", "sessoes", ["usuario_id"])

    op.execute(sa.text("""
        INSERT INTO papeis (codigo) VALUES ('administrador'), ('operador');
        INSERT INTO permissoes (codigo) VALUES
            ('produto:ler'), ('produto:criar'), ('usuario:gerenciar');

        INSERT INTO papel_permissao (papel_id, permissao_id)
        SELECT p.id, q.id
        FROM papeis p
        CROSS JOIN permissoes q
        WHERE p.codigo = 'administrador';

        INSERT INTO papel_permissao (papel_id, permissao_id)
        SELECT p.id, q.id
        FROM papeis p
        CROSS JOIN permissoes q
        WHERE p.codigo = 'operador'
          AND q.codigo IN ('produto:ler', 'produto:criar');
    """))


def downgrade() -> None:
    op.drop_index("ix_sessoes_usuario_id", table_name="sessoes")
    op.drop_index("ix_sessoes_token_hash", table_name="sessoes")
    op.drop_table("sessoes")
    op.drop_table("usuarios")
    op.drop_table("papel_permissao")
    op.drop_table("permissoes")
    op.drop_table("papeis")
