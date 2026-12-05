import sys
import threading
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_produto_sql import (
    MOTIVO_PENDENTE,
    TEM_PSYCOPG,
    TEM_SQLALCHEMY,
    TESTES_BANCO_HABILITADOS,
    URL_TESTE,
    validar_identidade_banco,
    validar_url_de_teste,
)

from app.config import carregar_configuracao

if TEM_SQLALCHEMY:
    from sqlalchemy import create_engine, func, select
    from sqlalchemy.orm import Session

    from app.db.base import Base
    from app.models import identidade as _modelos_identidade  # noqa: F401
    from app.models import operacoes as _modelos_operacoes  # noqa: F401
    from app.models import produto as _modelos_produto  # noqa: F401
    from app.models.identidade import Papel, Usuario
    from app.models.operacoes import (
        Compatibilidade,
        CompatibilidadeHistorico,
        Estoque,
        Orcamento,
        ProdutoHistorico,
        Veiculo,
    )
    from app.models.produto import Categoria, Produto
    from app.repositories.estoque_repository import (
        ChaveOperacaoReutilizadaError,
        FiltrosMovimentacao,
        InventarioNaoInicialError,
        MovimentacaoOrigemInvalidaError,
        ProdutoInativoError as EstoqueProdutoInativoError,
        ProdutoNaoEncontradoError as EstoqueProdutoNaoEncontradoError,
        SaldoInsuficienteError,
    )
    from app.repositories.estoque_sql import RepositorioEstoqueSQL
    from app.repositories.produto_repository import (
        ProdutoComSaldoError,
        ProdutoJaAtivoError,
        ProdutoJaInativoError,
    )
    from app.repositories.produto_sql import RepositorioProdutoSQL
    from app.repositories.orcamento_repository import (
        FiltrosOrcamento,
        MotivoRevisaoObrigatorioError,
        OrcamentoImutavelError,
        OrcamentoJaCanceladoError,
        ProdutoInvalidoError,
        TransicaoStatusInvalidaError,
    )
    from app.repositories.orcamento_sql import RepositorioOrcamentoSQL
    from app.repositories.referencia_repository import (
        ReferenciaDuplicadaError,
        ReferenciaEmUsoError,
        ReferenciaJaAtivaError,
        ReferenciaJaInativaError,
    )
    from app.repositories.referencia_sql import RepositorioReferenciaSQL
    from app.repositories.veiculo_repository import (
        CompatibilidadeDuplicadaError,
        CompatibilidadeJaInativaError,
        ProdutoInativoError as VeiculoProdutoInativoError,
        ProdutoNaoEncontradoError as VeiculoProdutoNaoEncontradoError,
        VeiculoDuplicadoError,
        VeiculoInativoError,
        VeiculoJaAtivoError,
        VeiculoJaInativoError,
        VeiculoNaoEncontradoError,
    )
    from app.repositories.veiculo_sql import RepositorioVeiculoSQL

TEM_BANCO = (
    TEM_SQLALCHEMY
    and TEM_PSYCOPG
    and bool(URL_TESTE)
    and TESTES_BANCO_HABILITADOS
)


@unittest.skipUnless(TEM_BANCO, MOTIVO_PENDENTE)
class _BaseOperacoesSQL(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.url_teste_validada = validar_url_de_teste(
            URL_TESTE, carregar_configuracao().url or ""
        )
        validar_identidade_banco(cls.url_teste_validada)

    def setUp(self):
        self.engine = create_engine(self.url_teste_validada)
        Base.metadata.drop_all(self.engine)
        Base.metadata.create_all(self.engine)
        self.sessao = Session(self.engine)
        self.usuario_id = self._criar_usuario()

    def tearDown(self):
        self.sessao.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def _criar_usuario(self) -> int:
        papel = Papel(codigo="administrador")
        self.sessao.add(papel)
        self.sessao.flush()
        usuario = Usuario(
            login="operador-teste",
            senha_hash="hash-de-teste",
            papel_id=papel.id,
        )
        self.sessao.add(usuario)
        self.sessao.commit()
        return usuario.id

    def criar_produto(
        self,
        sku: str = "SKU-001",
        nome: str = "Produto teste",
        ativo: bool = True,
        categoria_id=None,
    ) -> int:
        if ativo:
            produto = Produto(
                nome=nome, sku=sku, categoria_id=categoria_id
            )
        else:
            produto = Produto(
                nome=nome,
                sku=sku,
                categoria_id=categoria_id,
                ativo=False,
                desativado_por_usuario_id=self.usuario_id,
                desativado_em=datetime.now(timezone.utc),
                motivo_desativacao="Desativado em teste",
            )
        self.sessao.add(produto)
        self.sessao.commit()
        self.sessao.refresh(produto)
        return produto.id


class TestReferenciaSQL(_BaseOperacoesSQL):

    def setUp(self):
        super().setUp()
        self.repositorio = RepositorioReferenciaSQL(self.sessao)

    def test_criar_entidades_com_e_sem_timestamps(self):
        for entidade in ("categorias", "marcas", "fabricantes"):
            nome = f"Nome {entidade}"
            criado = self.repositorio.criar(
                entidade, nome, self.usuario_id
            )
            self.assertNotIn("criado_em", criado)
            self.assertNotIn("atualizado_em", criado)
            self.assertTrue(criado["ativo"])
            encontrado = self.repositorio.buscar(
                entidade, criado["id"]
            )
            self.assertEqual(encontrado["nome"], nome)

        fornecedor = self.repositorio.criar(
            "fornecedores", "Fornecedor Alfa", self.usuario_id
        )
        self.assertIsNotNone(fornecedor["criado_em"])
        self.assertIsNotNone(fornecedor["atualizado_em"])

    def test_nome_duplicado_levanta_erro(self):
        self.repositorio.criar("marcas", "Marca X", self.usuario_id)

        with self.assertRaises(ReferenciaDuplicadaError):
            self.repositorio.criar("marcas", "Marca X", self.usuario_id)

    def test_ciclo_de_vida_e_historico(self):
        criado = self.repositorio.criar(
            "categorias", "Freios", self.usuario_id
        )
        atualizado = self.repositorio.atualizar(
            "categorias", criado["id"], "Freios e discos", self.usuario_id
        )
        self.assertEqual(atualizado["nome"], "Freios e discos")

        desativado = self.repositorio.desativar(
            "categorias",
            criado["id"],
            "Categoria sem uso",
            self.usuario_id,
        )
        self.assertFalse(desativado["ativo"])
        self.assertEqual(
            desativado["motivo_desativacao"], "Categoria sem uso"
        )
        self.assertIsNotNone(desativado["desativado_em"])

        reativado = self.repositorio.reativar(
            "categorias", criado["id"], self.usuario_id
        )
        self.assertTrue(reativado["ativo"])
        self.assertIsNone(reativado["motivo_desativacao"])

        acoes = [
            evento["acao"]
            for evento in self.repositorio.historico(
                "categorias", criado["id"]
            )
        ]
        self.assertEqual(
            acoes, ["criado", "atualizado", "desativado", "reativado"]
        )

    def test_listar_filtra_nome_e_inativos(self):
        self.repositorio.criar("marcas", "Freio Forte", self.usuario_id)
        outra = self.repositorio.criar(
            "marcas", "Farol Claro", self.usuario_id
        )
        self.repositorio.desativar(
            "marcas", outra["id"], "Marca descontinuada", self.usuario_id
        )

        self.assertEqual(
            self.repositorio.contar("marcas", "fre", False), 1
        )
        self.assertEqual(
            self.repositorio.contar("marcas", None, False), 1
        )
        self.assertEqual(
            self.repositorio.contar("marcas", None, True), 2
        )
        self.assertEqual(
            len(self.repositorio.listar("marcas", None, True, 10, 0)), 2
        )

    def test_contar_produtos_ativos(self):
        categoria = self.repositorio.criar(
            "categorias", "Suspensão", self.usuario_id
        )
        self.criar_produto(
            sku="SUSP-ATIVO",
            ativo=True,
            categoria_id=categoria["id"],
        )
        self.criar_produto(
            sku="SUSP-INATIVO",
            ativo=False,
            categoria_id=categoria["id"],
        )

        self.assertEqual(
            self.repositorio.contar_produtos_ativos(
                "categorias", categoria["id"]
            ),
            1,
        )


class TestEstoqueSQL(_BaseOperacoesSQL):

    def setUp(self):
        super().setUp()
        self.produto_id = self.criar_produto()
        self.repositorio = RepositorioEstoqueSQL(self.sessao)

    def _movimentar(self, **alteracoes):
        dados = {
            "produto_id": self.produto_id,
            "tipo": "entrada",
            "quantidade": 1,
            "motivo": "Operacao de teste",
            "chave_operacao": "chave-0001",
            "usuario_id": self.usuario_id,
            "movimentacao_origem_id": None,
        }
        dados.update(alteracoes)
        return self.repositorio.registrar_movimentacao(dados)

    def test_entrada_e_saida_atualizam_saldo(self):
        entrada, replay = self._movimentar(
            quantidade=10, chave_operacao="chave-0001"
        )
        self.assertFalse(replay)
        self.assertEqual(entrada["saldo_anterior"], 0)
        self.assertEqual(entrada["saldo_posterior"], 10)

        saida, replay = self._movimentar(
            tipo="saida",
            quantidade=4,
            chave_operacao="chave-0002",
        )
        self.assertFalse(replay)
        self.assertEqual(saida["saldo_anterior"], 10)
        self.assertEqual(saida["saldo_posterior"], 6)

        self.assertEqual(
            self.repositorio.obter_saldo(self.produto_id)["saldo"], 6
        )
        conferencia = self.repositorio.conferencia(self.produto_id)
        self.assertTrue(conferencia["consistente"])
        self.assertTrue(conferencia["cadeia_consistente"])
        self.assertEqual(conferencia["total_movimentacoes"], 2)

        filtros = FiltrosMovimentacao(produto_id=self.produto_id)
        self.assertEqual(self.repositorio.contar_movimentacoes(filtros), 2)
        self.assertEqual(len(self.repositorio.listar_movimentacoes(filtros)), 2)

    def test_saldo_insuficiente_nao_altera_estado(self):
        self._movimentar(quantidade=5, chave_operacao="chave-0001")

        with self.assertRaises(SaldoInsuficienteError):
            self._movimentar(
                tipo="saida",
                quantidade=6,
                chave_operacao="chave-0002",
            )

        self.assertEqual(
            self.repositorio.obter_saldo(self.produto_id)["saldo"], 5
        )
        self.assertEqual(
            self.repositorio.contar_movimentacoes(
                FiltrosMovimentacao(produto_id=self.produto_id)
            ),
            1,
        )

    def test_idempotencia_replay_devolve_mesma_movimentacao(self):
        primeira, replay_primeira = self._movimentar(
            quantidade=10, chave_operacao="chave-0001"
        )
        segunda, replay_segunda = self._movimentar(
            quantidade=10, chave_operacao="chave-0001"
        )

        self.assertFalse(replay_primeira)
        self.assertTrue(replay_segunda)
        self.assertEqual(primeira["id"], segunda["id"])
        self.assertEqual(
            self.repositorio.obter_saldo(self.produto_id)["saldo"], 10
        )
        self.assertEqual(
            self.repositorio.contar_movimentacoes(
                FiltrosMovimentacao(produto_id=self.produto_id)
            ),
            1,
        )

    def test_chave_reutilizada_com_dados_diferentes(self):
        self._movimentar(quantidade=10, chave_operacao="chave-0001")

        with self.assertRaises(ChaveOperacaoReutilizadaError):
            self._movimentar(quantidade=11, chave_operacao="chave-0001")

        self.assertEqual(
            self.repositorio.obter_saldo(self.produto_id)["saldo"], 10
        )

    def test_inventario_apenas_na_primeira_movimentacao(self):
        inventario, _ = self._movimentar(
            tipo="inventario",
            quantidade=7,
            chave_operacao="chave-0001",
        )
        self.assertEqual(inventario["saldo_posterior"], 7)

        with self.assertRaises(InventarioNaoInicialError):
            self._movimentar(
                tipo="inventario",
                quantidade=9,
                chave_operacao="chave-0002",
            )

        self.assertEqual(
            self.repositorio.obter_saldo(self.produto_id)["saldo"], 7
        )

    def test_ajuste_substitui_saldo(self):
        self._movimentar(quantidade=10, chave_operacao="chave-0001")
        ajuste, _ = self._movimentar(
            tipo="ajuste",
            quantidade=3,
            chave_operacao="chave-0002",
        )

        self.assertEqual(ajuste["saldo_anterior"], 10)
        self.assertEqual(ajuste["saldo_posterior"], 3)

    def test_movimentacao_origem_invalida(self):
        with self.assertRaises(MovimentacaoOrigemInvalidaError):
            self._movimentar(
                chave_operacao="chave-0001",
                movimentacao_origem_id=999999,
            )

        outro_produto = self.criar_produto(sku="SKU-002")
        origem, _ = self._movimentar(
            quantidade=2, chave_operacao="chave-0002"
        )
        with self.assertRaises(MovimentacaoOrigemInvalidaError):
            self._movimentar(
                produto_id=outro_produto,
                chave_operacao="chave-0003",
                movimentacao_origem_id=origem["id"],
            )

    def test_produto_inativo_e_inexistente(self):
        inativo = self.criar_produto(sku="SKU-INATIVO", ativo=False)
        with self.assertRaises(EstoqueProdutoInativoError):
            self._movimentar(
                produto_id=inativo, chave_operacao="chave-0001"
            )

        with self.assertRaises(EstoqueProdutoNaoEncontradoError):
            self._movimentar(
                produto_id=999999, chave_operacao="chave-0002"
            )

    def test_releitura_apos_lock_ignora_identity_map_estale(self):
        sessao_longa = Session(self.engine)
        try:
            produto = sessao_longa.get(Produto, self.produto_id)
            self.assertTrue(produto.ativo)

            desativador = Session(self.engine)
            try:
                RepositorioProdutoSQL(desativador).desativar(
                    self.produto_id, "Fim de linha", self.usuario_id
                )
            finally:
                desativador.close()

            with self.assertRaises(EstoqueProdutoInativoError):
                RepositorioEstoqueSQL(
                    sessao_longa
                ).registrar_movimentacao({
                    "produto_id": self.produto_id,
                    "tipo": "entrada",
                    "quantidade": 1,
                    "motivo": "Movimento tardio",
                    "chave_operacao": "chave-estale",
                    "usuario_id": self.usuario_id,
                    "movimentacao_origem_id": None,
                })
        finally:
            sessao_longa.close()

    def test_concorrencia_impede_saldo_negativo(self):
        self._movimentar(quantidade=10, chave_operacao="chave-base")

        barreira = threading.Barrier(2)
        sucessos: list[str] = []
        falhas: list[str] = []
        erros: list[str] = []

        def tentar_saida(chave: str) -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioEstoqueSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.registrar_movimentacao({
                    "produto_id": self.produto_id,
                    "tipo": "saida",
                    "quantidade": 8,
                    "motivo": "Saida concorrente",
                    "chave_operacao": chave,
                    "usuario_id": self.usuario_id,
                    "movimentacao_origem_id": None,
                })
                sucessos.append(chave)
            except SaldoInsuficienteError:
                falhas.append(chave)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append(repr(erro))
            finally:
                sessao.close()

        threads = [
            threading.Thread(
                target=tentar_saida, args=("chave-conc-1",)
            ),
            threading.Thread(
                target=tentar_saida, args=("chave-conc-2",)
            ),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(erros, [])
        self.assertEqual(len(sucessos), 1)
        self.assertEqual(len(falhas), 1)
        self.assertEqual(
            self.repositorio.obter_saldo(self.produto_id)["saldo"], 2
        )
        self.assertEqual(
            self.repositorio.contar_movimentacoes(
                FiltrosMovimentacao(produto_id=self.produto_id)
            ),
            2,
        )


class TestOrcamentoSQL(_BaseOperacoesSQL):

    def setUp(self):
        super().setUp()
        self.produto_id = self.criar_produto(sku="ORC-001")
        self.repositorio = RepositorioOrcamentoSQL(self.sessao)

    def _dados(self, itens=None, cliente="Cliente Teste"):
        return {
            "cliente_nome": cliente,
            "observacoes": "Observacao do orcamento",
            "itens": itens
            or [
                {
                    "produto_id": self.produto_id,
                    "quantidade": 2,
                    "preco_unitario": Decimal("10.50"),
                    "descricao": None,
                }
            ],
        }

    def test_criar_calcula_total_e_snapshot_do_produto(self):
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )

        self.assertEqual(orcamento["status"], "rascunho")
        self.assertEqual(orcamento["versao"], 1)
        self.assertEqual(orcamento["total"], Decimal("21.00"))
        self.assertEqual(orcamento["itens"][0]["produto_nome"], "Produto teste")
        self.assertEqual(orcamento["itens"][0]["produto_sku"], "ORC-001")
        self.assertEqual(
            [evento["acao"] for evento in self.repositorio.historico(
                orcamento["id"]
            )],
            ["criado"],
        )

    def test_atualizar_rascunho_nao_gera_versao(self):
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )
        atualizado = self.repositorio.atualizar(
            orcamento["id"],
            self._dados(
                itens=[
                    {
                        "produto_id": self.produto_id,
                        "quantidade": 1,
                        "preco_unitario": Decimal("7.00"),
                        "descricao": "Item revisado",
                    }
                ]
            ),
            None,
            self.usuario_id,
        )

        self.assertEqual(atualizado["versao"], 1)
        self.assertEqual(atualizado["total"], Decimal("7.00"))
        self.assertEqual(self.repositorio.versoes(orcamento["id"]), [])
        acoes = [
            evento["acao"] for evento in self.repositorio.historico(
                orcamento["id"]
            )
        ]
        self.assertEqual(acoes, ["criado", "atualizado"])

    def test_editar_enviado_exige_motivo_e_gera_versao(self):
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )
        self.repositorio.alterar_status(
            orcamento["id"], "enviado", None, self.usuario_id
        )

        with self.assertRaises(MotivoRevisaoObrigatorioError):
            self.repositorio.atualizar(
                orcamento["id"], self._dados(), None, self.usuario_id
            )

        revisado = self.repositorio.atualizar(
            orcamento["id"],
            self._dados(
                itens=[
                    {
                        "produto_id": self.produto_id,
                        "quantidade": 3,
                        "preco_unitario": Decimal("9.99"),
                        "descricao": None,
                    }
                ]
            ),
            "Revisao solicitada pelo cliente",
            self.usuario_id,
        )

        self.assertEqual(revisado["versao"], 2)
        self.assertEqual(revisado["total"], Decimal("29.97"))
        versoes = self.repositorio.versoes(orcamento["id"])
        self.assertEqual(len(versoes), 1)
        self.assertEqual(versoes[0]["versao"], 1)
        self.assertEqual(versoes[0]["status"], "enviado")
        self.assertEqual(
            versoes[0]["motivo"], "Revisao solicitada pelo cliente"
        )

        detalhe = self.repositorio.buscar_versao(orcamento["id"], 1)
        self.assertEqual(detalhe["conteudo"]["total"], "21.00")
        self.assertEqual(
            detalhe["conteudo"]["itens"][0]["produto_sku"], "ORC-001"
        )

    def test_status_final_bloqueia_alteracoes(self):
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )
        self.repositorio.alterar_status(
            orcamento["id"], "enviado", None, self.usuario_id
        )
        self.repositorio.alterar_status(
            orcamento["id"], "aprovado", None, self.usuario_id
        )

        with self.assertRaises(OrcamentoImutavelError):
            self.repositorio.atualizar(
                orcamento["id"], self._dados(), None, self.usuario_id
            )

        with self.assertRaises(OrcamentoImutavelError):
            self.repositorio.alterar_status(
                orcamento["id"], "cancelado", "Motivo", self.usuario_id
            )

        with self.assertRaises(OrcamentoImutavelError):
            self.repositorio.cancelar(
                orcamento["id"], "Motivo", self.usuario_id
            )

    def test_cancelar_e_protegido_contra_duplicidade(self):
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )
        cancelado = self.repositorio.cancelar(
            orcamento["id"], "Cliente desistiu", self.usuario_id
        )
        self.assertEqual(cancelado["status"], "cancelado")

        with self.assertRaises(OrcamentoJaCanceladoError):
            self.repositorio.cancelar(
                orcamento["id"], "Cliente desistiu", self.usuario_id
            )

        with self.assertRaises(OrcamentoImutavelError):
            self.repositorio.atualizar(
                orcamento["id"], self._dados(), None, self.usuario_id
            )

    def test_transicoes_invalidas(self):
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )

        with self.assertRaises(TransicaoStatusInvalidaError):
            self.repositorio.alterar_status(
                orcamento["id"], "aprovado", None, self.usuario_id
            )

        self.repositorio.alterar_status(
            orcamento["id"], "enviado", None, self.usuario_id
        )
        with self.assertRaises(MotivoRevisaoObrigatorioError):
            self.repositorio.alterar_status(
                orcamento["id"], "rascunho", None, self.usuario_id
            )

        voltou = self.repositorio.alterar_status(
            orcamento["id"],
            "rascunho",
            "Cliente pediu ajuste",
            self.usuario_id,
        )
        self.assertEqual(voltou["status"], "rascunho")
        self.assertEqual(voltou["versao"], 2)

    def test_produto_inativo_e_invalido(self):
        inativo = self.criar_produto(sku="ORC-INATIVO", ativo=False)

        with self.assertRaises(ProdutoInvalidoError):
            self.repositorio.criar(
                self._dados(
                    itens=[
                        {
                            "produto_id": inativo,
                            "quantidade": 1,
                            "preco_unitario": Decimal("1.00"),
                            "descricao": None,
                        }
                    ]
                ),
                self.usuario_id,
            )

    def test_listar_e_contar_com_filtros(self):
        self.repositorio.criar(
            self._dados(cliente="Alfa Pecas"), self.usuario_id
        )
        segundo = self.repositorio.criar(
            self._dados(cliente="Beta Pecas"), self.usuario_id
        )
        self.repositorio.alterar_status(
            segundo["id"], "enviado", None, self.usuario_id
        )

        filtro_cliente = FiltrosOrcamento(cliente_nome="alfa")
        self.assertEqual(self.repositorio.contar(filtro_cliente), 1)
        self.assertEqual(
            self.repositorio.listar(filtro_cliente)[0]["cliente_nome"],
            "Alfa Pecas",
        )

        filtro_status = FiltrosOrcamento(status="enviado")
        self.assertEqual(self.repositorio.contar(filtro_status), 1)
        self.assertEqual(
            self.repositorio.listar(filtro_status)[0]["id"], segundo["id"]
        )

    def test_identity_map_estale_e_releitura_com_populate_existing(self):
        """Sem populate_existing o status estale permite editar enviado."""
        orcamento = self.repositorio.criar(
            self._dados(), self.usuario_id
        )

        sessao_leitura = Session(self.engine)
        sessao_repositorio = Session(self.engine)
        try:
            estale = sessao_leitura.get(Orcamento, orcamento["id"])
            estale_repositorio = sessao_repositorio.get(
                Orcamento, orcamento["id"]
            )
            self.assertEqual(estale.status, "rascunho")
            self.assertEqual(estale_repositorio.status, "rascunho")

            outra = Session(self.engine)
            try:
                RepositorioOrcamentoSQL(outra).alterar_status(
                    orcamento["id"], "enviado", None, self.usuario_id
                )
            finally:
                outra.close()

            # A consulta comum reutiliza o objeto do identity map (estale).
            reutilizado = sessao_leitura.scalar(
                select(Orcamento).where(Orcamento.id == orcamento["id"])
            )
            self.assertIs(reutilizado, estale)
            self.assertEqual(reutilizado.status, "rascunho")
            self.assertEqual(reutilizado.versao, 1)

            # populate_existing forca a releitura da linha atualizada.
            fresco = sessao_leitura.scalar(
                select(Orcamento)
                .where(Orcamento.id == orcamento["id"])
                .execution_options(populate_existing=True)
            )
            self.assertEqual(fresco.status, "enviado")

            # O repositorio precisa enxergar o status atual e exigir motivo.
            with self.assertRaises(MotivoRevisaoObrigatorioError):
                RepositorioOrcamentoSQL(sessao_repositorio).atualizar(
                    orcamento["id"], self._dados(), None, self.usuario_id
                )
        finally:
            sessao_leitura.close()
            sessao_repositorio.close()

        persistido = Session(self.engine)
        try:
            atual = persistido.get(Orcamento, orcamento["id"])
            self.assertEqual(atual.status, "enviado")
            self.assertEqual(atual.versao, 1)
        finally:
            persistido.close()


class TestVeiculoSQL(_BaseOperacoesSQL):

    def setUp(self):
        super().setUp()
        self.produto_id = self.criar_produto(sku="VEIC-001")
        self.repositorio = RepositorioVeiculoSQL(self.sessao)
        self.dados_veiculo = {
            "marca": "Volkswagen",
            "modelo": "Gol",
            "versao": "1.0",
            "ano_inicio": 2010,
            "ano_fim": 2015,
        }

    def test_criar_buscar_listar_e_contar(self):
        criado = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        self.assertTrue(criado["ativo"])

        encontrado = self.repositorio.buscar_veiculo(criado["id"])
        self.assertEqual(encontrado["modelo"], "Gol")
        self.assertEqual(
            self.repositorio.contar_veiculos("volks", "gol", False), 1
        )
        self.assertEqual(
            len(
                self.repositorio.listar_veiculos(
                    None, "GOL", False, 10, 0
                )
            ),
            1,
        )

    def test_veiculo_duplicado_normalizado(self):
        self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )

        with self.assertRaises(VeiculoDuplicadoError):
            self.repositorio.criar_veiculo(
                {
                    **self.dados_veiculo,
                    "marca": "  VOLKSWAGEN ",
                    "modelo": " gol ",
                },
                self.usuario_id,
            )

    def test_atualizar_e_desativar_reativar_com_historico(self):
        criado = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        atualizado = self.repositorio.atualizar_veiculo(
            criado["id"],
            {"versao": "1.6", "ano_fim": 2016},
            self.usuario_id,
        )
        self.assertEqual(atualizado["versao"], "1.6")
        self.assertEqual(atualizado["ano_fim"], 2016)

        desativado = self.repositorio.desativar_veiculo(
            criado["id"], "Modelo fora de linha", self.usuario_id
        )
        self.assertFalse(desativado["ativo"])
        self.assertEqual(
            desativado["motivo_desativacao"], "Modelo fora de linha"
        )

        reativado = self.repositorio.reativar_veiculo(
            criado["id"], self.usuario_id
        )
        self.assertTrue(reativado["ativo"])

        acoes = [
            evento["acao"]
            for evento in self.repositorio.historico_veiculo(
                criado["id"]
            )
        ]
        self.assertEqual(
            acoes, ["criado", "atualizado", "desativado", "reativado"]
        )

    def test_compatibilidade_duplicada_e_reativacao(self):
        veiculo = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        compatibilidade = self.repositorio.confirmar_compatibilidade(
            self.produto_id,
            veiculo["id"],
            {"fonte": "Catalogo do fabricante", "observacao": None},
            self.usuario_id,
        )
        self.assertTrue(compatibilidade["ativo"])

        with self.assertRaises(CompatibilidadeDuplicadaError):
            self.repositorio.confirmar_compatibilidade(
                self.produto_id,
                veiculo["id"],
                {"fonte": "Catalogo do fabricante", "observacao": None},
                self.usuario_id,
            )

        desativada = self.repositorio.desativar_compatibilidade(
            compatibilidade["id"],
            "Compatibilidade incorreta",
            self.usuario_id,
        )
        self.assertFalse(desativada["ativo"])
        self.assertEqual(
            self.repositorio.listar_compatibilidades_produto(
                self.produto_id
            ),
            [],
        )

        nova = self.repositorio.confirmar_compatibilidade(
            self.produto_id,
            veiculo["id"],
            {"fonte": "Confirmacao revisada", "observacao": "Revisado"},
            self.usuario_id,
        )
        self.assertNotEqual(nova["id"], compatibilidade["id"])
        self.assertEqual(
            len(
                self.repositorio.listar_compatibilidades_produto(
                    self.produto_id
                )
            ),
            1,
        )

        acoes = [
            evento["acao"]
            for evento in self.repositorio.historico_compatibilidade(
                compatibilidade["id"]
            )
        ]
        self.assertEqual(acoes, ["confirmada", "desativada"])

    def test_desativar_veiculo_desativa_compatibilidades(self):
        veiculo = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        compatibilidade = self.repositorio.confirmar_compatibilidade(
            self.produto_id,
            veiculo["id"],
            {"fonte": "Catalogo do fabricante", "observacao": None},
            self.usuario_id,
        )

        self.repositorio.desativar_veiculo(
            veiculo["id"], "Veiculo descontinuado", self.usuario_id
        )

        atual = self.repositorio.buscar_compatibilidade(
            compatibilidade["id"]
        )
        self.assertFalse(atual["ativo"])
        self.assertIsNotNone(atual["desativado_em"])
        self.assertEqual(
            self.repositorio.listar_compatibilidades_produto(
                self.produto_id
            ),
            [],
        )

    def test_desativar_por_produto(self):
        veiculo_a = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        veiculo_b = self.repositorio.criar_veiculo(
            {
                **self.dados_veiculo,
                "modelo": "Polo",
                "ano_inicio": 2018,
                "ano_fim": 2022,
            },
            self.usuario_id,
        )
        for veiculo_id in (veiculo_a["id"], veiculo_b["id"]):
            self.repositorio.confirmar_compatibilidade(
                self.produto_id,
                veiculo_id,
                {"fonte": "Catalogo", "observacao": None},
                self.usuario_id,
            )

        self.repositorio.desativar_por_produto(
            self.produto_id, "Produto descontinuado", self.usuario_id
        )

        self.assertEqual(
            self.repositorio.listar_compatibilidades_produto(
                self.produto_id
            ),
            [],
        )

    def test_validacoes_de_produto_e_veiculo(self):
        veiculo = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        inativo = self.criar_produto(sku="VEIC-INATIVO", ativo=False)

        with self.assertRaises(VeiculoProdutoNaoEncontradoError):
            self.repositorio.confirmar_compatibilidade(
                999999,
                veiculo["id"],
                {"fonte": "Catalogo", "observacao": None},
                self.usuario_id,
            )

        with self.assertRaises(VeiculoProdutoInativoError):
            self.repositorio.confirmar_compatibilidade(
                inativo,
                veiculo["id"],
                {"fonte": "Catalogo", "observacao": None},
                self.usuario_id,
            )

        with self.assertRaises(VeiculoNaoEncontradoError):
            self.repositorio.confirmar_compatibilidade(
                self.produto_id,
                999999,
                {"fonte": "Catalogo", "observacao": None},
                self.usuario_id,
            )

        self.repositorio.desativar_veiculo(
            veiculo["id"], "Veiculo inativo", self.usuario_id
        )
        with self.assertRaises(VeiculoInativoError):
            self.repositorio.confirmar_compatibilidade(
                self.produto_id,
                veiculo["id"],
                {"fonte": "Catalogo", "observacao": None},
                self.usuario_id,
            )

        self.assertEqual(
            self.repositorio.listar_compatibilidades_produto(
                self.criar_produto(sku="VEIC-INATIVO-2", ativo=False)
            ),
            [],
        )


class TestProdutoDesativacaoSQL(_BaseOperacoesSQL):
    """Prova real (PostgreSQL) de B1/B2 na desativação de produto."""

    def setUp(self):
        super().setUp()
        self.produto_id = self.criar_produto(sku="DESAT-001")
        self.produto_repo = RepositorioProdutoSQL(self.sessao)
        self.estoque_repo = RepositorioEstoqueSQL(self.sessao)
        self.veiculo_repo = RepositorioVeiculoSQL(self.sessao)

    def _criar_compatibilidade(self) -> dict:
        veiculo = self.veiculo_repo.criar_veiculo(
            {
                "marca": "Volkswagen",
                "modelo": "Gol",
                "versao": "1.0",
                "ano_inicio": 2010,
                "ano_fim": 2015,
            },
            self.usuario_id,
        )
        return self.veiculo_repo.confirmar_compatibilidade(
            self.produto_id,
            veiculo["id"],
            {"fonte": "Catalogo", "observacao": None},
            self.usuario_id,
        )

    def _entrada(self, quantidade: int = 5, chave: str = "desat-estoque"):
        return self.estoque_repo.registrar_movimentacao(
            {
                "produto_id": self.produto_id,
                "tipo": "entrada",
                "quantidade": quantidade,
                "motivo": "Carga inicial",
                "chave_operacao": chave,
                "usuario_id": self.usuario_id,
                "movimentacao_origem_id": None,
            }
        )

    def _ler_estado(self):
        sessao = Session(self.engine)
        try:
            produto = sessao.get(Produto, self.produto_id)
            compatibilidades = list(
                sessao.scalars(
                    select(Compatibilidade).where(
                        Compatibilidade.produto_id == self.produto_id
                    )
                ).all()
            )
            desativacoes = sessao.scalar(
                select(func.count())
                .select_from(ProdutoHistorico)
                .where(
                    ProdutoHistorico.produto_id == self.produto_id,
                    ProdutoHistorico.acao == "desativado",
                )
            )
            return produto, compatibilidades, desativacoes
        finally:
            sessao.close()

    def _saldo(self) -> Decimal:
        sessao = Session(self.engine)
        try:
            return RepositorioEstoqueSQL(sessao).obter_saldo(
                self.produto_id
            )["saldo"]
        finally:
            sessao.close()

    def test_desativacao_atomica_com_cascata(self):
        compatibilidade = self._criar_compatibilidade()

        resultado = self.produto_repo.desativar(
            self.produto_id, "Fim de linha", self.usuario_id
        )

        self.assertFalse(resultado["ativo"])
        produto, compatibilidades, desativacoes = self._ler_estado()
        self.assertFalse(produto.ativo)
        self.assertEqual(len(compatibilidades), 1)
        self.assertFalse(compatibilidades[0].ativo)
        self.assertEqual(compatibilidades[0].id, compatibilidade["id"])
        self.assertEqual(desativacoes, 1)

    def test_saldo_positivo_impede_desativacao_sem_alterar_estado(self):
        self._entrada()
        self._criar_compatibilidade()

        with self.assertRaises(ProdutoComSaldoError):
            self.produto_repo.desativar(
                self.produto_id, "Fim de linha", self.usuario_id
            )

        produto, compatibilidades, desativacoes = self._ler_estado()
        self.assertTrue(produto.ativo)
        self.assertTrue(compatibilidades[0].ativo)
        self.assertEqual(desativacoes, 0)
        self.assertEqual(self._saldo(), 5)

    def test_falha_intermediaria_faz_rollback_integral(self):
        self._criar_compatibilidade()

        with patch.object(
            RepositorioProdutoSQL,
            "_desativar_compatibilidades_ativas",
            side_effect=RuntimeError("falha simulada"),
        ):
            with self.assertRaises(RuntimeError):
                self.produto_repo.desativar(
                    self.produto_id, "Fim de linha", self.usuario_id
                )

        produto, compatibilidades, desativacoes = self._ler_estado()
        self.assertTrue(produto.ativo)
        self.assertTrue(compatibilidades[0].ativo)
        self.assertEqual(desativacoes, 0)

    def test_duas_desativacoes_simultaneas(self):
        self._criar_compatibilidade()
        barreira = threading.Barrier(2)
        sucessos: list[int] = []
        ja_inativos: list[int] = []
        erros: list[str] = []

        def tentar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioProdutoSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.desativar(
                    self.produto_id, "Fim concorrente", self.usuario_id
                )
                sucessos.append(1)
            except ProdutoJaInativoError:
                ja_inativos.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append(repr(erro))
            finally:
                sessao.close()

        threads = [threading.Thread(target=tentar) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(erros, [])
        self.assertEqual(len(sucessos), 1)
        self.assertEqual(len(ja_inativos), 1)
        produto, compatibilidades, desativacoes = self._ler_estado()
        self.assertFalse(produto.ativo)
        self.assertFalse(compatibilidades[0].ativo)
        self.assertEqual(desativacoes, 1)

    def test_movimentacao_concorrente_vs_desativacao(self):
        barreira = threading.Barrier(2)
        movimentos: list[int] = []
        desativacoes: list[int] = []
        bloqueios: list[str] = []
        erros: list[str] = []

        def movimentar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioEstoqueSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.registrar_movimentacao(
                    {
                        "produto_id": self.produto_id,
                        "tipo": "entrada",
                        "quantidade": 5,
                        "motivo": "Entrada concorrente",
                        "chave_operacao": "conc-mov-001",
                        "usuario_id": self.usuario_id,
                        "movimentacao_origem_id": None,
                    }
                )
                movimentos.append(1)
            except EstoqueProdutoInativoError:
                bloqueios.append("movimento-bloqueado")
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append("movimento:" + repr(erro))
            finally:
                sessao.close()

        def desativar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioProdutoSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.desativar(
                    self.produto_id, "Fim concorrente", self.usuario_id
                )
                desativacoes.append(1)
            except ProdutoComSaldoError:
                bloqueios.append("desativacao-bloqueada")
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append("desativacao:" + repr(erro))
            finally:
                sessao.close()

        threads = [
            threading.Thread(target=movimentar),
            threading.Thread(target=desativar),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(erros, [])
        self.assertEqual(len(movimentos) + len(desativacoes), 1)
        self.assertEqual(len(bloqueios), 1)

        produto, _, _ = self._ler_estado()
        if desativacoes:
            self.assertFalse(produto.ativo)
            self.assertEqual(self._saldo(), 0)
            self.assertIn("movimento-bloqueado", bloqueios)
        else:
            self.assertTrue(produto.ativo)
            self.assertEqual(self._saldo(), 5)
            self.assertIn("desativacao-bloqueada", bloqueios)

    def test_reativacao_simultanea_respeita_estado(self):
        produto_id = self.criar_produto(sku="REAT-001", ativo=False)
        barreira = threading.Barrier(2)
        sucessos: list[int] = []
        ja_ativos: list[int] = []
        erros: list[str] = []

        def tentar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioProdutoSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.reativar(produto_id, self.usuario_id)
                sucessos.append(1)
            except ProdutoJaAtivoError:
                ja_ativos.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append(repr(erro))
            finally:
                sessao.close()

        threads = [threading.Thread(target=tentar) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(erros, [])
        self.assertEqual(len(sucessos), 1)
        self.assertEqual(len(ja_ativos), 1)

        sessao = Session(self.engine)
        try:
            self.assertTrue(sessao.get(Produto, produto_id).ativo)
            reativacoes = sessao.scalar(
                select(func.count())
                .select_from(ProdutoHistorico)
                .where(
                    ProdutoHistorico.produto_id == produto_id,
                    ProdutoHistorico.acao == "reativado",
                )
            )
            self.assertEqual(reativacoes, 1)
        finally:
            sessao.close()


class TestReferenciaI3SQL(_BaseOperacoesSQL):
    """Prova real (PostgreSQL) de que associação e desativação são serializadas.

    Estes testes corrigem apenas a corrida (I3). A regra de rejeitar produto
    que referencia registro inativo (I2) continua pendente de decisão humana e
    portanto não é implementada aqui.
    """

    def setUp(self):
        super().setUp()
        self.referencia_repo = RepositorioReferenciaSQL(self.sessao)
        self.categoria = self.referencia_repo.criar(
            "categorias", "Freios", self.usuario_id
        )

    def _categoria_ativa(self) -> bool:
        sessao = Session(self.engine)
        try:
            return sessao.get(Categoria, self.categoria["id"]).ativo
        finally:
            sessao.close()

    def _produto_por_sku(self, sku: str) -> Produto | None:
        sessao = Session(self.engine)
        try:
            return sessao.scalar(select(Produto).where(Produto.sku == sku))
        finally:
            sessao.close()

    def test_desativacao_espera_criacao_em_andamento(self):
        bloqueado = threading.Event()
        liberar = threading.Event()
        resultado: dict = {}
        original = RepositorioProdutoSQL._bloquear_referencias

        def bloquear_e_esperar(repo_self, dados):
            original(repo_self, dados)
            bloqueado.set()
            liberar.wait(timeout=15)

        def criar() -> None:
            sessao = Session(self.engine)
            try:
                RepositorioProdutoSQL(sessao).criar(
                    {
                        "nome": "Produto em criacao",
                        "sku": "I3-001",
                        "categoria_id": self.categoria["id"],
                    },
                    self.usuario_id,
                )
                resultado["criado"] = True
            except Exception as erro:  # noqa: BLE001 - registra falha real
                resultado["erro_criacao"] = repr(erro)
                sessao.rollback()
            finally:
                sessao.close()

        desativou: list[int] = []
        falhou_em_uso: list[int] = []
        erros: list[str] = []

        def desativar() -> None:
            sessao = Session(self.engine)
            try:
                RepositorioReferenciaSQL(sessao).desativar(
                    "categorias",
                    self.categoria["id"],
                    "Sem uso",
                    self.usuario_id,
                )
                desativou.append(1)
            except ReferenciaEmUsoError:
                falhou_em_uso.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append(repr(erro))
            finally:
                sessao.close()

        with patch.object(
            RepositorioProdutoSQL,
            "_bloquear_referencias",
            bloquear_e_esperar,
        ):
            criador = threading.Thread(target=criar)
            criador.start()
            self.assertTrue(bloqueado.wait(timeout=15))

            desativador = threading.Thread(target=desativar)
            desativador.start()
            desativador.join(timeout=0.75)
            self.assertTrue(
                desativador.is_alive(),
                "desativação deveria aguardar a criação em andamento",
            )
            liberar.set()
            criador.join(timeout=30)
            desativador.join(timeout=30)

        self.assertIsNone(resultado.get("erro_criacao"))
        self.assertTrue(resultado.get("criado"))
        self.assertEqual(erros, [])
        self.assertEqual(desativou, [])
        self.assertEqual(len(falhou_em_uso), 1)
        self.assertTrue(self._categoria_ativa())
        self.assertIsNotNone(self._produto_por_sku("I3-001"))

    def test_criacao_espera_desativacao_e_rejeita_referencia_inativa(self):
        bloqueado = threading.Event()
        liberar = threading.Event()
        resultado: dict = {}

        def desativar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioReferenciaSQL(sessao)
                registro = repositorio._bloquear(
                    "categorias", self.categoria["id"]
                )
                registro.ativo = False
                registro.desativado_por_usuario_id = self.usuario_id
                registro.desativado_em = datetime.now(timezone.utc)
                registro.motivo_desativacao = "Sem uso"
                repositorio._registrar_historico(
                    "categorias",
                    self.categoria["id"],
                    "desativado",
                    self.usuario_id,
                    "Sem uso",
                )
                sessao.flush()
                bloqueado.set()
                liberar.wait(timeout=15)
                sessao.commit()
                resultado["desativado"] = True
            except Exception as erro:  # noqa: BLE001 - registra falha real
                resultado["erro_desativacao"] = repr(erro)
                sessao.rollback()
            finally:
                sessao.close()

        criou: list[int] = []
        erros: list[str] = []

        def criar() -> None:
            sessao = Session(self.engine)
            try:
                RepositorioProdutoSQL(sessao).criar(
                    {
                        "nome": "Produto concorrente",
                        "sku": "I3-002",
                        "categoria_id": self.categoria["id"],
                    },
                    self.usuario_id,
                )
                criou.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append(repr(erro))
            finally:
                sessao.close()

        desativador = threading.Thread(target=desativar)
        desativador.start()
        self.assertTrue(bloqueado.wait(timeout=15))

        criador = threading.Thread(target=criar)
        criador.start()
        criador.join(timeout=0.75)
        self.assertTrue(
            criador.is_alive(),
            "criação deveria aguardar a desativação em andamento",
        )
        liberar.set()
        desativador.join(timeout=30)
        criador.join(timeout=30)

        self.assertIsNone(resultado.get("erro_desativacao"))
        self.assertTrue(resultado.get("desativado"))
        self.assertEqual(criou, [])
        self.assertEqual(len(erros), 1)
        self.assertIn("ProdutoReferenciaInativaError", erros[0])
        self.assertFalse(self._categoria_ativa())
        self.assertIsNone(self._produto_por_sku("I3-002"))

    def test_criacao_e_desativacao_simultaneas_mantem_invariante(self):
        barreira = threading.Barrier(2)
        criou: list[int] = []
        desativou: list[int] = []
        em_uso: list[int] = []
        erros: list[str] = []

        def criar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioProdutoSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.criar(
                    {
                        "nome": "Produto corrida",
                        "sku": "I3-003",
                        "categoria_id": self.categoria["id"],
                    },
                    self.usuario_id,
                )
                criou.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append("criacao:" + repr(erro))
            finally:
                sessao.close()

        def desativar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioReferenciaSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.desativar(
                    "categorias",
                    self.categoria["id"],
                    "Sem uso",
                    self.usuario_id,
                )
                desativou.append(1)
            except ReferenciaEmUsoError:
                em_uso.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append("desativacao:" + repr(erro))
            finally:
                sessao.close()

        threads = [
            threading.Thread(target=criar),
            threading.Thread(target=desativar),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(len(criou) + len(erros), 1)
        self.assertEqual(len(desativou) + len(em_uso), 1)
        produto = self._produto_por_sku("I3-003")

        if criou:
            self.assertEqual(erros, [])
            self.assertEqual(desativou, [])
            self.assertEqual(em_uso, [1])
            self.assertTrue(self._categoria_ativa())
            self.assertIsNotNone(produto)
            self.assertTrue(produto.ativo)
            self.assertEqual(produto.categoria_id, self.categoria["id"])
        else:
            self.assertEqual(len(erros), 1)
            self.assertIn("ProdutoReferenciaInativaError", erros[0])
            self.assertEqual(desativou, [1])
            self.assertFalse(self._categoria_ativa())
            self.assertIsNone(produto)


class TestVeiculoConcorrenciaSQL(_BaseOperacoesSQL):
    """Prova real (PostgreSQL) de confirmação de compatibilidade vs desativação."""

    def setUp(self):
        super().setUp()
        self.produto_id = self.criar_produto(sku="VEIC-CONC")
        self.repositorio = RepositorioVeiculoSQL(self.sessao)
        self.dados_veiculo = {
            "marca": "Volkswagen",
            "modelo": "Gol",
            "versao": "1.0",
            "ano_inicio": 2010,
            "ano_fim": 2015,
        }

    def test_confirmacao_concorrente_com_desativacao_do_veiculo(self):
        veiculo = self.repositorio.criar_veiculo(
            self.dados_veiculo, self.usuario_id
        )
        barreira = threading.Barrier(2)
        confirmou: list[int] = []
        recusou: list[int] = []
        desativou: list[int] = []
        erros: list[str] = []

        def confirmar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioVeiculoSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.confirmar_compatibilidade(
                    self.produto_id,
                    veiculo["id"],
                    {"fonte": "Catalogo", "observacao": None},
                    self.usuario_id,
                )
                confirmou.append(1)
            except VeiculoInativoError:
                recusou.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append("confirmar:" + repr(erro))
            finally:
                sessao.close()

        def desativar() -> None:
            sessao = Session(self.engine)
            try:
                repositorio = RepositorioVeiculoSQL(sessao)
                barreira.wait(timeout=15)
                repositorio.desativar_veiculo(
                    veiculo["id"], "Fim de linha", self.usuario_id
                )
                desativou.append(1)
            except Exception as erro:  # noqa: BLE001 - registra falha real
                erros.append("desativar:" + repr(erro))
            finally:
                sessao.close()

        threads = [
            threading.Thread(target=confirmar),
            threading.Thread(target=desativar),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(erros, [])
        self.assertEqual(desativou, [1])
        self.assertEqual(len(confirmou) + len(recusou), 1)

        sessao = Session(self.engine)
        try:
            self.assertFalse(sessao.get(Veiculo, veiculo["id"]).ativo)
            ativas = sessao.scalar(
                select(func.count())
                .select_from(Compatibilidade)
                .where(
                    Compatibilidade.veiculo_id == veiculo["id"],
                    Compatibilidade.ativo.is_(True),
                )
            )
            self.assertEqual(ativas, 0)
        finally:
            sessao.close()


if __name__ == "__main__":
    unittest.main()
