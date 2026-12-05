"""Unicidade de codigo de barras nao vazio.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-05

Aplica um indice unico parcial em produtos.codigo_barras. Codigos nulos ou
vazios continuam permitidos e nao colidem entre si.

A migration aborta com mensagem explicita quando ja existem codigos de
barras repetidos. Nenhum dado e apagado ou alterado automaticamente.
"""
from alembic import op
import sqlalchemy as sa


revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

CONDICAO_PARCIAL = (
    "codigo_barras IS NOT NULL AND btrim(codigo_barras) <> ''"
)

MENSAGEM_DUPLICADOS = (
    "Migration 0004 abortada: existem codigos de barras repetidos "
    "em produtos. Resolva manualmente antes de aplicar a unicidade, "
    "sem perda de dados. Codigos: "
)

# Em modo offline nao existe conexao para consultar duplicidades. O bloco
# abaixo preserva a mesma validacao no proprio SQL gerado: se executado em
# um banco com codigos repetidos, aborta antes de criar o indice unico.
SQL_GUARDA_DUPLICADOS = f"""
DO $$
DECLARE
    total_duplicados integer;
    amostra text;
BEGIN
    SELECT count(*)
    INTO total_duplicados
    FROM (
        SELECT codigo_barras
        FROM produtos
        WHERE codigo_barras IS NOT NULL AND btrim(codigo_barras) <> ''
        GROUP BY codigo_barras
        HAVING count(*) > 1
    ) AS duplicados;

    IF total_duplicados > 0 THEN
        SELECT string_agg(
            quote_literal(codigo) || ' (' || total::text || 'x)',
            '; ' ORDER BY codigo
        )
        INTO amostra
        FROM (
            SELECT codigo_barras AS codigo, count(*) AS total
            FROM produtos
            WHERE codigo_barras IS NOT NULL
              AND btrim(codigo_barras) <> ''
            GROUP BY codigo_barras
            HAVING count(*) > 1
            ORDER BY codigo_barras
            LIMIT 10
        ) AS amostra_duplicados;

        IF total_duplicados > 10 THEN
            amostra := amostra || '; ... mais '
                || (total_duplicados - 10)::text || ' codigo(s)';
        END IF;

        RAISE EXCEPTION '{MENSAGEM_DUPLICADOS}%', amostra;
    END IF;
END $$;
"""


def _duplicados(conexao):
    return conexao.execute(sa.text("""
        SELECT codigo_barras, count(*) AS total
        FROM produtos
        WHERE codigo_barras IS NOT NULL AND btrim(codigo_barras) <> ''
        GROUP BY codigo_barras
        HAVING count(*) > 1
        ORDER BY codigo_barras
    """)).all()


def upgrade() -> None:
    if op.get_context().as_sql:
        op.execute(sa.text(SQL_GUARDA_DUPLICADOS))
    else:
        conexao = op.get_bind()
        duplicados = _duplicados(conexao)
        if duplicados:
            amostra = "; ".join(
                f"{codigo!r} ({total}x)" for codigo, total in duplicados[:10]
            )
            restantes = len(duplicados) - 10
            if restantes > 0:
                amostra += f"; ... mais {restantes} codigo(s)"
            raise RuntimeError(MENSAGEM_DUPLICADOS + amostra)

    op.create_index(
        "uq_produtos_codigo_barras",
        "produtos",
        ["codigo_barras"],
        unique=True,
        postgresql_where=sa.text(CONDICAO_PARCIAL),
    )


def downgrade() -> None:
    op.drop_index("uq_produtos_codigo_barras", table_name="produtos")
