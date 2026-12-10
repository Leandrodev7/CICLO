"""Troca de senha obrigatória no primeiro acesso.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-08

Contas criadas pela API de usuários recebem a marcação e precisam definir uma
nova senha antes de acessar as demais rotas. Contas preexistentes permanecem
com o valor padrão falso, sem bloquear o acesso.
"""
from alembic import op
import sqlalchemy as sa


revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "usuarios",
        sa.Column(
            "deve_trocar_senha",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("usuarios", "deve_trocar_senha")
