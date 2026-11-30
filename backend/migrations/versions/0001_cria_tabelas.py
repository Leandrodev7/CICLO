"""Cria tabelas de produtos e entidades de referência.

Revision ID: 0001
Revises:
Create Date: 2026-11-29

"""
from alembic import op
import sqlalchemy as sa


revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "categorias",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("nome", sa.String(length=120), nullable=False),
        sa.UniqueConstraint("nome", name="uq_categorias_nome"),
    )

    op.create_table(
        "marcas",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("nome", sa.String(length=120), nullable=False),
        sa.UniqueConstraint("nome", name="uq_marcas_nome"),
    )

    op.create_table(
        "fabricantes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("nome", sa.String(length=120), nullable=False),
        sa.UniqueConstraint("nome", name="uq_fabricantes_nome"),
    )

    op.create_table(
        "produtos",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("nome", sa.String(length=150), nullable=False),
        sa.Column("sku", sa.String(length=40), nullable=False),
        sa.Column("codigo_barras", sa.String(length=50), nullable=True),
        sa.Column("descricao", sa.Text(), nullable=True),
        sa.Column("categoria_id", sa.BigInteger(), nullable=True),
        sa.Column("marca_id", sa.BigInteger(), nullable=True),
        sa.Column("fabricante_id", sa.BigInteger(), nullable=True),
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
            ["categoria_id"], ["categorias.id"],
            name="fk_produtos_categoria_id", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["marca_id"], ["marcas.id"],
            name="fk_produtos_marca_id", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["fabricante_id"], ["fabricantes.id"],
            name="fk_produtos_fabricante_id", ondelete="RESTRICT"
        ),
        sa.CheckConstraint(
            "categoria_id IS NULL OR categoria_id > 0",
            name="ck_produtos_categoria_id_positivo"
        ),
        sa.CheckConstraint(
            "marca_id IS NULL OR marca_id > 0",
            name="ck_produtos_marca_id_positivo"
        ),
        sa.CheckConstraint(
            "fabricante_id IS NULL OR fabricante_id > 0",
            name="ck_produtos_fabricante_id_positivo"
        ),
        sa.UniqueConstraint("sku", name="uq_produtos_sku"),
    )

    op.create_index(
        "ix_produtos_codigo_barras", "produtos", ["codigo_barras"]
    )
    op.create_index(
        "ix_produtos_categoria_id", "produtos", ["categoria_id"]
    )
    op.create_index("ix_produtos_marca_id", "produtos", ["marca_id"])
    op.create_index(
        "ix_produtos_fabricante_id", "produtos", ["fabricante_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_produtos_fabricante_id", table_name="produtos")
    op.drop_index("ix_produtos_marca_id", table_name="produtos")
    op.drop_index("ix_produtos_categoria_id", table_name="produtos")
    op.drop_index("ix_produtos_codigo_barras", table_name="produtos")
    op.drop_table("produtos")
    op.drop_table("fabricantes")
    op.drop_table("marcas")
    op.drop_table("categorias")
