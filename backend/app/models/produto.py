from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Categoria(Base):
    __tablename__ = "categorias"
    __table_args__ = (
        UniqueConstraint("nome", name="uq_categorias_nome"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(120), nullable=False)


class Marca(Base):
    __tablename__ = "marcas"
    __table_args__ = (
        UniqueConstraint("nome", name="uq_marcas_nome"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(120), nullable=False)


class Fabricante(Base):
    __tablename__ = "fabricantes"
    __table_args__ = (
        UniqueConstraint("nome", name="uq_fabricantes_nome"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(120), nullable=False)


class Produto(Base):
    __tablename__ = "produtos"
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
        Index("ix_produtos_codigo_barras", "codigo_barras"),
        Index("ix_produtos_categoria_id", "categoria_id"),
        Index("ix_produtos_marca_id", "marca_id"),
        Index("ix_produtos_fabricante_id", "fabricante_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    nome: Mapped[str] = mapped_column(String(150), nullable=False)
    sku: Mapped[str] = mapped_column(String(40), nullable=False)
    codigo_barras: Mapped[str | None] = mapped_column(String(50), nullable=True)
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True)
    categoria_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    marca_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    fabricante_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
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
