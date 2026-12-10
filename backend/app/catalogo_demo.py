import json
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import create_engine, func, select, text
from sqlalchemy.exc import ArgumentError
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.models.identidade import Papel, Usuario
from app.models.operacoes import Estoque, MovimentacaoEstoque, ProdutoHistorico
from app.models.produto import Produto
from app.schemas.estoque import MovimentacaoCriacao
from app.schemas.produto import ProdutoCriacao
from app.services.estoque_service import calcular_dados_hash, normalizar_motivo
from app.services.produto_service import normalizar_sku


DATABASE_URL_ESPERADA = (
    "postgresql+psycopg://macchina_teste@127.0.0.1:55432/"
    "macchina_engine_teste"
)
SKU_PREFIX = "DEMO-ME26-"
CHAVE_PREFIX = "demo-catalogo-v1-"
QUANTIDADE_INICIAL = 10
MOTIVO_INVENTARIO = (
    "Inventário inicial do catálogo de demonstração MACCHINA ENGINE."
)
DESCRICAO_DEMO = (
    "Peça de demonstração local. Código de barras e aplicação veicular "
    "não informados."
)
_LOCK_CARGA_DEMO = 1296127044


@dataclass(frozen=True)
class ItemCatalogoDemo:
    sku: str
    nome: str


_NOMES = (
    "Filtro de óleo",
    "Filtro de ar",
    "Filtro de combustível",
    "Filtro de cabine",
    "Óleo para motor 5W-30",
    "Óleo para motor 10W-40",
    "Fluido de freio DOT 4",
    "Fluido de arrefecimento",
    "Pastilha de freio dianteira",
    "Pastilha de freio traseira",
    "Disco de freio ventilado",
    "Sapata de freio",
    "Pistão de motor",
    "Jogo de anéis de pistão",
    "Biela de motor",
    "Bronzina de mancal",
    "Bronzina de biela",
    "Junta de cabeçote",
    "Jogo de juntas de motor",
    "Retentor de virabrequim",
    "Vela de ignição",
    "Jogo de velas de ignição",
    "Cabo de vela",
    "Correia dentada",
    "Correia do alternador",
    "Tensor da correia dentada",
    "Rolamento de roda",
    "Rolamento de alternador",
    "Bomba d'água",
    "Bomba de óleo",
    "Amortecedor dianteiro",
    "Amortecedor traseiro",
    "Bandeja de suspensão",
    "Bucha de bandeja",
    "Pivô de suspensão",
    "Terminal de direção",
    "Barra axial de direção",
    "Bieleta da barra estabilizadora",
    "Coxim de amortecedor",
    "Mola de suspensão",
    "Junta homocinética",
    "Coifa homocinética",
    "Disco de embreagem",
    "Platô de embreagem",
    "Rolamento de embreagem",
    "Radiador",
    "Válvula termostática",
    "Bomba de combustível",
    "Sensor de temperatura",
    "Bobina de ignição",
)

CATALOGO_DEMONSTRACAO = tuple(
    ItemCatalogoDemo(sku=f"{SKU_PREFIX}{indice:04d}", nome=nome)
    for indice, nome in enumerate(_NOMES, start=1)
)


def validar_url_banco_demo(url: str):
    try:
        endereco = make_url(url)
    except ArgumentError:
        raise RuntimeError("A URL do banco de demonstração é inválida.") from None

    if (
        endereco.drivername != "postgresql+psycopg"
        or endereco.host != "127.0.0.1"
        or endereco.port != 55432
        or endereco.database != "macchina_engine_teste"
        or endereco.username != "macchina_teste"
        or endereco.password is not None
        or endereco.query
    ):
        raise RuntimeError(
            "A carga só pode usar o banco local de testes autorizado."
        )
    return endereco


def validar_identidade_banco(identidade: tuple) -> None:
    if identidade != (
        "macchina_engine_teste",
        "macchina_teste",
        55432,
        "127.0.0.1",
    ):
        raise RuntimeError(
            "A conexão não corresponde ao banco local de testes autorizado."
        )


def dados_produto_demo(item: ItemCatalogoDemo) -> dict:
    dados = ProdutoCriacao.model_validate({
        "nome": item.nome,
        "sku": normalizar_sku(item.sku),
        "codigo_barras": None,
        "descricao": DESCRICAO_DEMO,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    })
    return dados.model_dump()


def chave_inventario_demo(item: ItemCatalogoDemo) -> str:
    return f"{CHAVE_PREFIX}{item.sku.lower()}"


def _criar_evento_inventario(
    item: ItemCatalogoDemo,
    produto_id: int,
    usuario_id: int,
    agora: datetime,
) -> tuple[MovimentacaoEstoque, Estoque]:
    chave = chave_inventario_demo(item)
    dados = MovimentacaoCriacao.model_validate({
        "produto_id": produto_id,
        "tipo": "inventario",
        "quantidade": QUANTIDADE_INICIAL,
        "motivo": MOTIVO_INVENTARIO,
        "chave_operacao": chave,
        "movimentacao_origem_id": None,
    })
    motivo = normalizar_motivo(dados.motivo)
    movimento = MovimentacaoEstoque(
        produto_id=produto_id,
        tipo=dados.tipo,
        quantidade=dados.quantidade,
        saldo_anterior=0,
        saldo_posterior=dados.quantidade,
        motivo=motivo,
        usuario_id=usuario_id,
        criado_em=agora,
        chave_operacao=dados.chave_operacao,
        dados_hash=calcular_dados_hash(
            produto_id,
            dados.tipo,
            dados.quantidade,
            motivo,
            dados.movimentacao_origem_id,
            usuario_id,
        ),
        movimentacao_origem_id=None,
    )
    estoque = Estoque(
        produto_id=produto_id,
        saldo=dados.quantidade,
        atualizado_em=agora,
    )
    return movimento, estoque


def _produto_corresponde(produto: Produto, item: ItemCatalogoDemo) -> bool:
    return (
        produto.nome == item.nome
        and produto.sku == item.sku
        and produto.codigo_barras is None
        and produto.descricao == DESCRICAO_DEMO
        and produto.categoria_id is None
        and produto.marca_id is None
        and produto.fabricante_id is None
        and produto.ativo
        and produto.desativado_por_usuario_id is None
        and produto.desativado_em is None
        and produto.motivo_desativacao is None
    )


def _movimento_corresponde(
    movimento: MovimentacaoEstoque,
    produto_id: int,
    item: ItemCatalogoDemo,
) -> bool:
    return (
        movimento.produto_id == produto_id
        and movimento.tipo == "inventario"
        and movimento.quantidade == QUANTIDADE_INICIAL
        and movimento.saldo_anterior == 0
        and movimento.saldo_posterior == QUANTIDADE_INICIAL
        and movimento.motivo == MOTIVO_INVENTARIO
        and movimento.chave_operacao == chave_inventario_demo(item)
        and movimento.movimentacao_origem_id is None
        and movimento.dados_hash
        == calcular_dados_hash(
            produto_id,
            "inventario",
            QUANTIDADE_INICIAL,
            MOTIVO_INVENTARIO,
            None,
            movimento.usuario_id,
        )
    )


def carregar_catalogo_demo() -> dict:
    url = os.environ.get("MACCHINA_LOCAL_DATABASE_URL", "")
    endereco = validar_url_banco_demo(url)
    pgpass = os.environ.get("PGPASSFILE", "")
    if not pgpass or not Path(pgpass).is_file():
        raise RuntimeError("O arquivo local de autenticação PostgreSQL não existe.")

    engine = create_engine(endereco, pool_pre_ping=True)
    criados = 0
    movimentos_criados = 0
    existentes = 0
    movimentos_existentes = 0
    skus_esperados = {item.sku: item for item in CATALOGO_DEMONSTRACAO}
    chaves_esperadas = {
        chave_inventario_demo(item): item for item in CATALOGO_DEMONSTRACAO
    }

    try:
        with Session(engine) as sessao:
            with sessao.begin():
                identidade = tuple(sessao.execute(text(
                    "SELECT current_database(), current_user, "
                    "inet_server_port(), host(inet_server_addr())"
                )).one())
                validar_identidade_banco(identidade)
                sessao.execute(
                    text("SELECT pg_advisory_xact_lock(CAST(:chave AS bigint))"),
                    {"chave": _LOCK_CARGA_DEMO},
                )

                usuario_id = sessao.scalar(
                    select(Usuario.id)
                    .join(Papel, Usuario.papel_id == Papel.id)
                    .where(
                        Usuario.ativo.is_(True),
                        Papel.codigo == "administrador",
                    )
                    .order_by(Usuario.id.asc())
                    .limit(1)
                )
                if usuario_id is None:
                    raise RuntimeError(
                        "A carga exige um administrador ativo para auditoria."
                    )

                produtos_existentes = sessao.scalars(
                    select(Produto)
                    .where(Produto.sku.like(f"{SKU_PREFIX}%"))
                    .order_by(Produto.sku.asc())
                    .with_for_update()
                ).all()
                por_sku = {}
                for produto in produtos_existentes:
                    item = skus_esperados.get(produto.sku)
                    if item is None or not _produto_corresponde(produto, item):
                        raise RuntimeError(
                            "Há SKU reservado para demonstração com dados "
                            "inesperados; nenhuma alteração foi aplicada."
                        )
                    por_sku[produto.sku] = produto

                movimentos_existentes_por_chave = {
                    movimento.chave_operacao: movimento
                    for movimento in sessao.scalars(
                        select(MovimentacaoEstoque)
                        .where(
                            MovimentacaoEstoque.chave_operacao.like(
                                f"{CHAVE_PREFIX}%"
                            )
                        )
                        .order_by(MovimentacaoEstoque.id.asc())
                        .with_for_update()
                    ).all()
                }
                if set(movimentos_existentes_por_chave) - set(chaves_esperadas):
                    raise RuntimeError(
                        "Há chaves de inventário de demonstração inesperadas; "
                        "nenhuma alteração foi aplicada."
                    )

                for chave, movimento in movimentos_existentes_por_chave.items():
                    item = chaves_esperadas[chave]
                    produto = por_sku.get(item.sku)
                    if (
                        produto is None
                        or not _movimento_corresponde(
                            movimento, produto.id, item
                        )
                    ):
                        raise RuntimeError(
                            "Há movimentação em conflito com o catálogo "
                            "de demonstração; nenhuma alteração foi aplicada."
                        )
                    if sessao.get(Estoque, produto.id) is None:
                        raise RuntimeError(
                            "O inventário inicial existente não tem saldo "
                            "correspondente; nenhuma alteração foi aplicada."
                        )

                for item in CATALOGO_DEMONSTRACAO:
                    produto = por_sku.get(item.sku)
                    chave = chave_inventario_demo(item)
                    movimento_inicial = movimentos_existentes_por_chave.get(chave)

                    if produto is None:
                        produto = Produto(**dados_produto_demo(item))
                        sessao.add(produto)
                        sessao.flush()
                        sessao.add(ProdutoHistorico(
                            produto_id=produto.id,
                            acao="criado",
                            usuario_id=usuario_id,
                            criado_em=datetime.now(timezone.utc),
                            observacao=(
                                "Cadastro do catálogo local de demonstração."
                            ),
                        ))
                        criados += 1
                    else:
                        existentes += 1

                    if movimento_inicial is not None:
                        movimentos_existentes += 1
                        continue

                    total_movimentos = sessao.scalar(
                        select(func.count())
                        .select_from(MovimentacaoEstoque)
                        .where(
                            MovimentacaoEstoque.produto_id == produto.id
                        )
                    )
                    estoque_existente = sessao.get(Estoque, produto.id)
                    if total_movimentos or estoque_existente is not None:
                        raise RuntimeError(
                            "Um SKU de demonstração já tem estoque ou "
                            "movimentações sem o inventário inicial reservado; "
                            "nenhuma alteração foi aplicada."
                        )

                    agora = datetime.now(timezone.utc)
                    movimento, estoque = _criar_evento_inventario(
                        item, produto.id, usuario_id, agora
                    )
                    sessao.add_all((movimento, estoque))
                    movimentos_criados += 1

                sessao.flush()
                total_catalogo = sessao.scalar(
                    select(func.count())
                    .select_from(Produto)
                    .where(Produto.sku.like(f"{SKU_PREFIX}%"))
                )
                total_inventarios = sessao.scalar(
                    select(func.count())
                    .select_from(MovimentacaoEstoque)
                    .where(
                        MovimentacaoEstoque.chave_operacao.like(
                            f"{CHAVE_PREFIX}%"
                        )
                    )
                )
                if (
                    total_catalogo != len(CATALOGO_DEMONSTRACAO)
                    or total_inventarios != len(CATALOGO_DEMONSTRACAO)
                ):
                    raise RuntimeError(
                        "A conferência da carga não atingiu os totais "
                        "esperados; a transação foi cancelada."
                    )
    finally:
        engine.dispose()

    return {
        "database": "macchina_engine_teste",
        "role": "macchina_teste",
        "port": 55432,
        "catalog_total": len(CATALOGO_DEMONSTRACAO),
        "products_created": criados,
        "products_already_present": existentes,
        "initial_inventories_created": movimentos_criados,
        "initial_inventories_already_present": movimentos_existentes,
        "sku_prefix": SKU_PREFIX,
        "initial_quantity_each": QUANTIDADE_INICIAL,
    }


def main() -> None:
    resultado = carregar_catalogo_demo()
    print(json.dumps(resultado, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
