import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.repositories.produto_repository import (
    ProdutoCodigoBarrasDuplicadoError,
    ProdutoDuplicadoError,
    ProdutoReferenciaInativaError,
    ProdutoReferenciaInvalidaError,
    RepositorioProdutoEmMemoria,
    RepositorioReferenciaAusenteError,
    classificar_integridade,
)
from app.repositories.referencia_repository import (
    RepositorioReferenciaEmMemoria,
)


class TestRepositorioProdutoEmMemoria(unittest.TestCase):

    def setUp(self):
        self.repositorio = RepositorioProdutoEmMemoria()
        self.referencias = RepositorioReferenciaEmMemoria(
            produtos=self.repositorio
        )
        self.categoria = self.referencias.criar("categorias", "Categoria", 1)
        self.marca = self.referencias.criar("marcas", "Marca", 1)
        self.fabricante = self.referencias.criar(
            "fabricantes", "Fabricante", 1
        )
        self.dados = {
            "nome": "Farol dianteiro",
            "sku": "FAROL-001",
            "codigo_barras": None,
            "descricao": "Farol LED",
            "categoria_id": self.categoria["id"],
            "marca_id": self.marca["id"],
            "fabricante_id": self.fabricante["id"],
        }

    def test_criar_atribui_id_e_persiste_valores(self):
        criado = self.repositorio.criar(self.dados)

        self.assertEqual(criado["id"], 1)
        self.assertEqual(criado["sku"], "FAROL-001")
        self.assertEqual(criado["descricao"], "Farol LED")
        self.assertEqual(criado["categoria_id"], self.categoria["id"])

    def test_criar_rejeita_sku_duplicado(self):
        self.repositorio.criar(self.dados)

        with self.assertRaises(ProdutoDuplicadoError) as contexto:
            self.repositorio.criar(self.dados)

        self.assertEqual(str(contexto.exception), "SKU já cadastrado.")

    def test_buscar_por_sku_inexistente_retorna_none(self):
        self.assertIsNone(self.repositorio.buscar_por_sku("FAROL-999"))

    def test_buscar_nao_devolve_referencia_interna(self):
        self.repositorio.criar(self.dados)

        encontrado = self.repositorio.buscar_por_sku("FAROL-001")
        encontrado["nome"] = "Nome alterado fora do repositorio"

        self.assertEqual(
            self.repositorio.buscar_por_sku("FAROL-001")["nome"],
            "Farol dianteiro"
        )

    def test_criar_nao_guarda_referencia_do_chamador(self):
        self.repositorio.criar(self.dados)
        self.dados["nome"] = "Nome alterado depois do cadastro"

        self.assertEqual(
            self.repositorio.buscar_por_sku("FAROL-001")["nome"],
            "Farol dianteiro"
        )

    def test_criar_rejeita_referencia_inexistente(self):
        dados = {**self.dados, "marca_id": 999}

        with self.assertRaises(ProdutoReferenciaInvalidaError) as contexto:
            self.repositorio.criar(dados)

        self.assertEqual(contexto.exception.campo, "marca_id")

    def test_criar_rejeita_referencia_inativa(self):
        self.referencias.desativar(
            "categorias", self.categoria["id"], "teste", 1
        )

        with self.assertRaises(ProdutoReferenciaInativaError) as contexto:
            self.repositorio.criar(self.dados)

        self.assertEqual(contexto.exception.campo, "categoria_id")

    def test_atualizar_rejeita_nova_referencia_inativa(self):
        self.repositorio.criar(self.dados)
        outra = self.referencias.criar("marcas", "Outra marca", 1)
        self.referencias.desativar("marcas", outra["id"], "teste", 1)

        with self.assertRaises(ProdutoReferenciaInativaError):
            self.repositorio.atualizar(
                1, {**self.dados, "marca_id": outra["id"]}, 1
            )

    def test_atualizar_preserva_referencia_inativa_nao_alterada(self):
        criado = self.repositorio.criar(self.dados)
        # Estado legado: referencia desativada depois do vinculo existente.
        self.referencias._registros["marcas"][self.marca["id"]]["ativo"] = False

        atualizado = self.repositorio.atualizar(
            criado["id"], {**self.dados, "nome": "Farol revisado"}, 1
        )

        self.assertEqual(atualizado["nome"], "Farol revisado")
        self.assertEqual(atualizado["marca_id"], self.marca["id"])

    def test_criar_rejeita_codigo_barras_duplicado(self):
        self.repositorio.criar({
            **self.dados, "sku": "FAROL-001", "codigo_barras": "789123"
        })

        with self.assertRaises(ProdutoCodigoBarrasDuplicadoError) as contexto:
            self.repositorio.criar({
                **self.dados, "sku": "FAROL-002", "codigo_barras": "789123"
            })

        self.assertEqual(contexto.exception.codigo_barras, "789123")

    def test_atualizar_rejeita_codigo_barras_duplicado(self):
        self.repositorio.criar({
            **self.dados, "sku": "FAROL-001", "codigo_barras": "789123"
        })
        self.repositorio.criar({
            **self.dados, "sku": "FAROL-002", "codigo_barras": "789456"
        })

        with self.assertRaises(ProdutoCodigoBarrasDuplicadoError):
            self.repositorio.atualizar(
                2, {**self.dados, "sku": "FAROL-002",
                    "codigo_barras": "789123"}, 1
            )

    def test_codigo_barras_vazio_nao_colide(self):
        self.repositorio.criar({
            **self.dados, "sku": "FAROL-001", "codigo_barras": None
        })
        segundo = self.repositorio.criar({
            **self.dados, "sku": "FAROL-002", "codigo_barras": "   "
        })

        self.assertIsNone(segundo["codigo_barras"])


class TestDependenciasObrigatoriasEmMemoria(unittest.TestCase):
    """Cobre o wiring e as falhas explicitas das dependencias obrigatorias."""

    def test_criar_sem_repositorio_de_referencias_falha_explicitamente(self):
        repositorio = RepositorioProdutoEmMemoria()

        with self.assertRaises(RepositorioReferenciaAusenteError) as contexto:
            repositorio.criar({
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "categoria_id": 1,
            })

        mensagem = str(contexto.exception)
        self.assertIn("Repositório de referências não vinculado", mensagem)
        self.assertIn("categoria", mensagem)

    def test_atualizar_com_nova_referencia_sem_repositorio_falha(self):
        repositorio = RepositorioProdutoEmMemoria()
        criado = repositorio.criar({
            "nome": "Farol dianteiro",
            "sku": "FAROL-001",
        })

        with self.assertRaises(RepositorioReferenciaAusenteError):
            repositorio.atualizar(
                criado["id"],
                {
                    "nome": "Farol dianteiro",
                    "sku": "FAROL-001",
                    "marca_id": 1,
                },
                1,
            )

    def test_construtor_de_referencia_vincula_os_dois_repositorios(self):
        produtos = RepositorioProdutoEmMemoria()
        referencias = RepositorioReferenciaEmMemoria(produtos=produtos)

        self.assertIs(produtos._referencias, referencias)
        self.assertIs(referencias._produtos, produtos)

    def test_construtor_de_produto_vincula_os_dois_repositorios(self):
        referencias = RepositorioReferenciaEmMemoria()
        produtos = RepositorioProdutoEmMemoria(referencias=referencias)

        self.assertIs(produtos._referencias, referencias)
        self.assertIs(referencias._produtos, produtos)

    def test_contar_produtos_ativos_sem_produtos_falha_explicitamente(self):
        referencias = RepositorioReferenciaEmMemoria()
        categoria = referencias.criar("categorias", "Categoria", 1)

        with self.assertRaises(RuntimeError) as contexto:
            referencias.contar_produtos_ativos(
                "categorias", categoria["id"]
            )

        mensagem = str(contexto.exception)
        self.assertIn("Repositório de produtos não vinculado", mensagem)
        self.assertIn("em uso", mensagem)

    def test_desativar_sem_produtos_nao_altera_o_registro(self):
        referencias = RepositorioReferenciaEmMemoria()
        categoria = referencias.criar("categorias", "Categoria", 1)

        with self.assertRaises(RuntimeError):
            referencias.desativar(
                "categorias", categoria["id"], "Sem uso", 1
            )

        self.assertTrue(
            referencias.buscar("categorias", categoria["id"])["ativo"]
        )

    def test_vincular_produtos_habilita_contagem_de_vinculos(self):
        produtos = RepositorioProdutoEmMemoria()
        referencias = RepositorioReferenciaEmMemoria()
        referencias.vincular_produtos(produtos)
        produtos.vincular_referencias(referencias)
        categoria = referencias.criar("categorias", "Categoria", 1)

        self.assertEqual(
            referencias.contar_produtos_ativos(
                "categorias", categoria["id"]
            ),
            0,
        )

        produtos.criar({
            "nome": "Farol dianteiro",
            "sku": "FAROL-001",
            "categoria_id": categoria["id"],
        })

        self.assertEqual(
            referencias.contar_produtos_ativos(
                "categorias", categoria["id"]
            ),
            1,
        )


class TestClassificacaoDeIntegridade(unittest.TestCase):

    def test_unica_constraint_de_sku_gera_duplicado(self):
        erro = classificar_integridade("uq_produtos_sku", "FAROL-001")

        self.assertIsInstance(erro, ProdutoDuplicadoError)
        self.assertEqual(erro.sku, "FAROL-001")

    def test_fk_gera_referencia_invalida_com_campo(self):
        erro = classificar_integridade("fk_produtos_marca_id", "FAROL-001")

        self.assertIsInstance(erro, ProdutoReferenciaInvalidaError)
        self.assertEqual(erro.campo, "marca_id")

    def test_unica_constraint_de_codigo_barras_gera_duplicado(self):
        erro = classificar_integridade(
            "uq_produtos_codigo_barras", "FAROL-001", "789123"
        )

        self.assertIsInstance(erro, ProdutoCodigoBarrasDuplicadoError)
        self.assertEqual(erro.codigo_barras, "789123")

    def test_check_de_id_positivo_gera_referencia_invalida(self):
        erro = classificar_integridade(
            "ck_produtos_categoria_id_positivo", "FAROL-001"
        )

        self.assertIsInstance(erro, ProdutoReferenciaInvalidaError)
        self.assertEqual(erro.campo, "categoria_id")

    def test_constraint_desconhecida_nao_e_reclassificada(self):
        self.assertIsNone(classificar_integridade("outra_constraint", "FAROL-001"))


if __name__ == "__main__":
    unittest.main()
