import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import carregar_configuracao
from app.repositories.produto_repository import (
    FiltrosProduto,
    ProdutoCodigoBarrasDuplicadoError,
    RepositorioProdutoEmMemoria,
)
from tests.test_produto_sql import (
    TEM_PSYCOPG,
    TEM_SQLALCHEMY,
    TESTES_BANCO_HABILITADOS,
    URL_TESTE,
    validar_url_de_teste,
)

TEM_BANCO = (
    TEM_SQLALCHEMY
    and TEM_PSYCOPG
    and bool(URL_TESTE)
    and TESTES_BANCO_HABILITADOS
)
MOTIVO_PENDENTE = (
    "Requer SQLAlchemy, psycopg, MACCHINA_TEST_DATABASE_URL e "
    "MACCHINA_TESTES_BANCO=1 no ambiente, apontando para o banco de testes "
    "macchina_engine_teste."
)

CAMPOS_COMPARAVEIS = (
    "id",
    "nome",
    "sku",
    "codigo_barras",
    "descricao",
    "categoria_id",
    "marca_id",
    "fabricante_id",
)


class _ReferenciasAtivas:
    """Stub de referências para isolar a paridade de consulta."""

    def buscar(self, entidade: str, registro_id: int):
        return {"id": registro_id, "ativo": True}


def _repositorio_memoria() -> RepositorioProdutoEmMemoria:
    return RepositorioProdutoEmMemoria(referencias=_ReferenciasAtivas())

PRODUTOS = (
    {
        "nome": "Farol dianteiro",
        "sku": "FAROL-001",
        "codigo_barras": "789001",
        "descricao": None,
        "categoria_id": 1,
        "marca_id": 10,
        "fabricante_id": 100,
    },
    {
        "nome": "Farol traseiro",
        "sku": "FAROL-002",
        "codigo_barras": "789002",
        "descricao": None,
        "categoria_id": 1,
        "marca_id": 10,
        "fabricante_id": 100,
    },
    {
        "nome": "Roda_100",
        "sku": "RODA-100",
        "codigo_barras": "789100",
        "descricao": None,
        "categoria_id": 2,
        "marca_id": 20,
        "fabricante_id": 200,
    },
    {
        "nome": "Freio % especial",
        "sku": "FREIO-001",
        "codigo_barras": None,
        "descricao": None,
        "categoria_id": 2,
        "marca_id": 30,
        "fabricante_id": 200,
    },
    {
        "nome": "Kit \\ reforçado",
        "sku": "KIT-001",
        "codigo_barras": "789005",
        "descricao": None,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    },
    {
        "nome": "Nome duplicado",
        "sku": "DUP-001",
        "codigo_barras": "789006",
        "descricao": None,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    },
    {
        "nome": "Nome duplicado",
        "sku": "DUP-002",
        "codigo_barras": "789007",
        "descricao": None,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    },
)


if TEM_SQLALCHEMY:
    from sqlalchemy import create_engine, func, select
    from sqlalchemy.orm import Session

    from app.db.base import Base
    from app.models import produto as _modelos_produto  # noqa: F401
    from app.models.produto import Categoria, Fabricante, Marca, Produto
    from app.repositories.produto_sql import RepositorioProdutoSQL


@unittest.skipUnless(TEM_BANCO, MOTIVO_PENDENTE)
class TestConsultaProdutoSQL(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        from tests.test_produto_sql import validar_identidade_banco

        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )
        validar_identidade_banco(cls.url_teste_validada)

    def setUp(self):
        self.engine = create_engine(self.url_teste_validada)
        Base.metadata.create_all(self.engine)
        self.sessao = Session(self.engine)
        self.repositorio = RepositorioProdutoSQL(self.sessao)
        self.sessao.add_all([
            Categoria(id=1, nome="Categoria um"),
            Categoria(id=2, nome="Categoria dois"),
            Marca(id=10, nome="Marca dez"),
            Marca(id=20, nome="Marca vinte"),
            Marca(id=30, nome="Marca trinta"),
            Fabricante(id=100, nome="Fabricante cem"),
            Fabricante(id=200, nome="Fabricante duzentos"),
        ])
        self.sessao.commit()
        for dados in PRODUTOS:
            self.repositorio.criar(dict(dados))

    def tearDown(self):
        self.sessao.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def Skus(self, registros):
        return [registro["sku"] for registro in registros]

    def test_metodos_de_consulta_retornam_resultados(self):
        self.assertEqual(
            self.repositorio.buscar_por_id(1)["sku"], "FAROL-001"
        )
        self.assertEqual(
            self.repositorio.buscar_por_codigo_barras("789001")["sku"],
            "FAROL-001",
        )
        self.assertEqual(
            self.Skus(self.repositorio.listar(FiltrosProduto(limit=1))),
            ["FAROL-001"],
        )
        self.assertEqual(self.repositorio.contar(FiltrosProduto()), 7)

    def test_buscar_por_id_existente_e_inexistente(self):
        encontrado = self.repositorio.buscar_por_id(2)
        ausente = self.repositorio.buscar_por_id(999)

        self.assertIsNotNone(encontrado)
        self.assertEqual(encontrado["sku"], "FAROL-002")
        self.assertIsNone(ausente)

    def test_buscar_por_codigo_barras(self):
        encontrado = self.repositorio.buscar_por_codigo_barras("789001")
        ausente = self.repositorio.buscar_por_codigo_barras("789999")

        self.assertEqual(encontrado["sku"], "FAROL-001")
        self.assertIsNone(ausente)

    def test_buscar_por_codigo_barras_vazio_retorna_none(self):
        for valor in (None, "", "   "):
            with self.subTest(valor=repr(valor)):
                self.assertIsNone(
                    self.repositorio.buscar_por_codigo_barras(valor)
                )

    def test_codigo_barras_repetido_e_rejeitado(self):
        base = {
            "nome": "Duplicado barras",
            "codigo_barras": "789999",
            "descricao": None,
            "categoria_id": None,
            "marca_id": None,
            "fabricante_id": None,
        }
        self.repositorio.criar({**base, "sku": "BARRAS-001"})
        with self.assertRaises(ProdutoCodigoBarrasDuplicadoError):
            self.repositorio.criar({**base, "sku": "BARRAS-002"})

        em_memoria = _repositorio_memoria()
        em_memoria.criar({**base, "sku": "BARRAS-001"})
        with self.assertRaises(ProdutoCodigoBarrasDuplicadoError):
            em_memoria.criar({**base, "sku": "BARRAS-002"})

    def test_listar_pagina_e_total_ignora_paginacao(self):
        filtros = FiltrosProduto(limit=2, offset=2)

        itens = self.repositorio.listar(filtros)
        total = self.repositorio.contar(filtros)

        self.assertEqual(self.Skus(itens), ["RODA-100", "FREIO-001"])
        self.assertEqual(total, 7)

    def test_filtros_individuais_e_combinados(self):
        casos = (
            (FiltrosProduto(sku="FAROL-001"), {"FAROL-001"}),
            (FiltrosProduto(codigo_barras="789002"), {"FAROL-002"}),
            (FiltrosProduto(nome="farol"), {"FAROL-001", "FAROL-002"}),
            (FiltrosProduto(categoria_id=1), {"FAROL-001", "FAROL-002"}),
            (FiltrosProduto(marca_id=10), {"FAROL-001", "FAROL-002"}),
            (FiltrosProduto(fabricante_id=200), {"RODA-100", "FREIO-001"}),
            (
                FiltrosProduto(
                    categoria_id=2, marca_id=30, fabricante_id=200, nome="freio"
                ),
                {"FREIO-001"},
            ),
        )

        for filtros, esperado in casos:
            with self.subTest(filtros=filtros):
                self.assertEqual(
                    set(self.Skus(self.repositorio.listar(filtros))), esperado
                )
                self.assertEqual(self.repositorio.contar(filtros), len(esperado))

    def test_caracteres_curinga_sao_literais_no_filtro_por_nome(self):
        casos = (
            ("%", {"FREIO-001"}),
            ("_", {"RODA-100"}),
            ("\\", {"KIT-001"}),
        )

        for termo, esperado in casos:
            with self.subTest(termo=termo):
                filtros = FiltrosProduto(nome=termo)
                self.assertEqual(
                    set(self.Skus(self.repositorio.listar(filtros))), esperado
                )

    def test_ordenacao_ascendente_descendente_e_desempate(self):
        asc = self.repositorio.listar(
            FiltrosProduto(ordenar_por="sku", direcao="asc")
        )
        desc = self.repositorio.listar(
            FiltrosProduto(ordenar_por="sku", direcao="desc")
        )
        nomes = self.repositorio.listar(
            FiltrosProduto(ordenar_por="nome", direcao="desc")
        )

        self.assertEqual(
            self.Skus(asc),
            ["DUP-001", "DUP-002", "FAROL-001", "FAROL-002",
             "FREIO-001", "KIT-001", "RODA-100"],
        )
        self.assertEqual(self.Skus(desc), list(reversed(self.Skus(asc))))
        self.assertEqual(
            self.Skus(nomes)[:3], ["RODA-100", "DUP-001", "DUP-002"]
        )

    def test_ordenacao_por_timestamps_e_aceita(self):
        for campo in ("criado_em", "atualizado_em"):
            with self.subTest(campo=campo):
                itens = self.repositorio.listar(
                    FiltrosProduto(ordenar_por=campo, direcao="desc")
                )
                self.assertEqual(itens[0]["id"], 7)

    def test_ordenacao_fora_da_whitelist_cai_para_id(self):
        filtros = FiltrosProduto(
            ordenar_por="id; DROP TABLE produtos", direcao="desc"
        )

        itens = self.repositorio.listar(filtros)
        total = self.sessao.scalar(
            select(func.count()).select_from(Produto)
        )

        self.assertEqual([item["id"] for item in itens], [7, 6, 5, 4, 3, 2, 1])
        self.assertEqual(total, 7)

    def test_direcao_fora_da_whitelist_cai_para_asc(self):
        itens = self.repositorio.listar(
            FiltrosProduto(ordenar_por="sku", direcao="sideways")
        )

        self.assertEqual(self.Skus(itens)[0], "DUP-001")

    def test_paridade_memoria_sql(self):
        em_memoria = _repositorio_memoria()
        for dados in PRODUTOS:
            em_memoria.criar(dict(dados))

        casos = (
            FiltrosProduto(),
            FiltrosProduto(nome="farol"),
            FiltrosProduto(categoria_id=2),
            FiltrosProduto(marca_id=10, fabricante_id=100),
            FiltrosProduto(codigo_barras="789001"),
            FiltrosProduto(sku="FAROL-001"),
            FiltrosProduto(
                limit=2, offset=2, ordenar_por="sku", direcao="desc"
            ),
            FiltrosProduto(
                limit=3, offset=1, ordenar_por="id", direcao="desc"
            ),
        )

        def projecao(itens):
            return [
                {campo: item[campo] for campo in CAMPOS_COMPARAVEIS}
                for item in itens
            ]

        for filtros in casos:
            with self.subTest(filtros=filtros):
                self.assertEqual(
                    projecao(self.repositorio.listar(filtros)),
                    projecao(em_memoria.listar(filtros)),
                )
                self.assertEqual(
                    self.repositorio.contar(filtros),
                    em_memoria.contar(filtros),
                )


if __name__ == "__main__":
    unittest.main()
