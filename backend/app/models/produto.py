from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


EXPRESSAO_DESATIVACAO = (
    "(ativo = true AND desativado_por_usuario_id IS NULL "
    "AND desativado_em IS NULL AND motivo_desativacao IS NULL) OR "
    "(ativo = false AND desativado_por_usuario_id IS NOT NULL "
    "AND desativado_em IS NOT NULL AND motivo_desativacao IS NOT NULL "
    "AND length(btrim(motivo_desativacao)) BETWEEN 3 AND 500)"
)


class Categoria(Base):
    __tablename__ = "categorias"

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

    __table_args__ = (
        UniqueConstraint("nome", name="uq_categorias_nome"),
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_categorias_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            EXPRESSAO_DESATIVACAO, name="ck_categorias_desativacao"
        ),
    )


class Marca(Base):
    __tablename__ = "marcas"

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

    __table_args__ = (
        UniqueConstraint("nome", name="uq_marcas_nome"),
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_marcas_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(EXPRESSAO_DESATIVACAO, name="ck_marcas_desativacao"),
    )


class Fabricante(Base):
    __tablename__ = "fabricantes"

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

    __table_args__ = (
        UniqueConstraint("nome", name="uq_fabricantes_nome"),
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"],
            ["usuarios.id"],
            name="fk_fabricantes_desativado_por_usuario_id",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            EXPRESSAO_DESATIVACAO, name="ck_fabricantes_desativacao"
        ),
    )


class Produto(Base):
    __tablename__ = "produtos"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(150), nullable=False)
    sku: Mapped[str] = mapped_column(String(40), nullable=False)
    codigo_barras: Mapped[str | None] = mapped_column(String(50), nullable=True)
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True)
    categoria_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    marca_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    fabricante_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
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
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["categoria_id"], ["categorias.id"],
            name="fk_produtos_categoria_id", ondelete="RESTRICT"
        ),
        ForeignKeyConstraint(
            ["marca_id"], ["marcas.id"],
            name="fk_produtos_marca_id", ondelete="RESTRICT"
        ),
        ForeignKeyConstraint(
            ["fabricante_id"], ["fabricantes.id"],
            name="fk_produtos_fabricante_id", ondelete="RESTRICT"
        ),
        ForeignKeyConstraint(
            ["desativado_por_usuario_id"], ["usuarios.id"],
            name="fk_produtos_desativado_por_usuario_id",
            ondelete="RESTRICT"
        ),
        UniqueConstraint("sku", name="uq_produtos_sku"),
        CheckConstraint(
            "categoria_id IS NULL OR categoria_id > 0",
            name="ck_produtos_categoria_id_positivo"
        ),
        CheckConstraint(
            "marca_id IS NULL OR marca_id > 0",
            name="ck_produtos_marca_id_positivo"
        ),
        CheckConstraint(
            "fabricante_id IS NULL OR fabricante_id > 0",
            name="ck_produtos_fabricante_id_positivo"
        ),
        CheckConstraint(
            EXPRESSAO_DESATIVACAO, name="ck_produtos_desativacao"
        ),
        Index("ix_produtos_codigo_barras", "codigo_barras"),
        Index(
            "uq_produtos_codigo_barras",
            "codigo_barras",
            unique=True,
            postgresql_where=text(
                "codigo_barras IS NOT NULL AND btrim(codigo_barras) <> ''"
            ),
        ),
        Index("ix_produtos_categoria_id", "categoria_id"),
        Index("ix_produtos_marca_id", "marca_id"),
        Index("ix_produtos_fabricante_id", "fabricante_id"),
        Index("ix_produtos_ativo", "ativo"),
    )
