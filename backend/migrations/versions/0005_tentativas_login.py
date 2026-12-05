"""Tentativas de login compartilhadas entre processos.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-05

A tabela guarda apenas o hash SHA-256 da chave (login|origem) e o instante
da falha. O limitador de login passa a ser compartilhado por todos os
processos que usam o mesmo banco, em vez de ficar restrito à memória de um
processo.
"""
from alembic import op
import sqlalchemy as sa


revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tentativas_login",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("chave_hash", sa.String(length=64), nullable=False),
        sa.Column("instante", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_tentativas_login_chave_instante",
        "tentativas_login",
        ["chave_hash", "instante"],
    )
    op.create_index(
        "ix_tentativas_login_instante",
        "tentativas_login",
        ["instante"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_tentativas_login_instante", table_name="tentativas_login"
    )
    op.drop_index(
        "ix_tentativas_login_chave_instante", table_name="tentativas_login"
    )
    op.drop_table("tentativas_login")
