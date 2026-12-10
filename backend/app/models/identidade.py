from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    Table,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


papel_permissao = Table(
    "papel_permissao",
    Base.metadata,
    Column("papel_id", BigInteger, primary_key=True),
    Column("permissao_id", BigInteger, primary_key=True),
    ForeignKeyConstraint(
        ["papel_id"],
        ["papeis.id"],
        name="fk_papel_permissao_papel_id",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["permissao_id"],
        ["permissoes.id"],
        name="fk_papel_permissao_permissao_id",
        ondelete="RESTRICT",
    ),
)


class Papel(Base):
    __tablename__ = "papeis"
    __table_args__ = (UniqueConstraint("codigo", name="uq_papeis_codigo"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(40), nullable=False)

    permissoes: Mapped[list["Permissao"]] = relationship(
        secondary=papel_permissao, lazy="selectin"
    )


class Permissao(Base):
    __tablename__ = "permissoes"
    __table_args__ = (
        UniqueConstraint("codigo", name="uq_permissoes_codigo"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    codigo: Mapped[str] = mapped_column(String(80), nullable=False)


class Usuario(Base):
    __tablename__ = "usuarios"
    __table_args__ = (
        UniqueConstraint("login", name="uq_usuarios_login"),
        ForeignKeyConstraint(
            ["papel_id"],
            ["papeis.id"],
            name="fk_usuarios_papel_id",
            ondelete="RESTRICT",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    login: Mapped[str] = mapped_column(String(80), nullable=False)
    senha_hash: Mapped[str] = mapped_column(Text, nullable=False)
    ativo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    deve_trocar_senha: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    papel_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    papel: Mapped[Papel] = relationship(lazy="selectin")


class Sessao(Base):
    __tablename__ = "sessoes"
    __table_args__ = (
        Index("ix_sessoes_token_hash", "token_hash", unique=True),
        Index("ix_sessoes_usuario_id", "usuario_id"),
        ForeignKeyConstraint(
            ["usuario_id"],
            ["usuarios.id"],
            name="fk_sessoes_usuario_id",
            ondelete="CASCADE",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    usuario_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    criado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expira_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    revogada_em: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    usuario: Mapped[Usuario] = relationship(lazy="selectin")


class TentativaLogin(Base):
    __tablename__ = "tentativas_login"
    __table_args__ = (
        Index(
            "ix_tentativas_login_chave_instante", "chave_hash", "instante"
        ),
        Index("ix_tentativas_login_instante", "instante"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    chave_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    instante: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

