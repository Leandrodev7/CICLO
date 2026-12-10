import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    obter_repositorio,
    obter_repositorio_identidade,
    obter_repositorio_orcamento,
    obter_repositorio_veiculo,
)
from app.main import CSP, app
from app.repositories.identidade_repository import RepositorioIdentidadeEmMemoria
from app.repositories.orcamento_repository import RepositorioOrcamentoEmMemoria
from app.repositories.produto_repository import RepositorioProdutoEmMemoria
from app.repositories.veiculo_repository import RepositorioVeiculoEmMemoria


client = TestClient(app)

RAIZ = Path(__file__).resolve().parents[2]
FRONTEND = RAIZ / "frontend"


def _ler(nome):
    return (FRONTEND / nome).read_text(encoding="utf-8")


def _luminancia(hexadecimal):
    canais = [
        int(hexadecimal[inicio:inicio + 2], 16) / 255
        for inicio in (1, 3, 5)
    ]
    lineares = [
        canal / 12.92
        if canal <= 0.03928
        else ((canal + 0.055) / 1.055) ** 2.4
        for canal in canais
    ]
    return 0.2126 * lineares[0] + 0.7152 * lineares[1] + 0.0722 * lineares[2]


def _contraste(cor_a, cor_b):
    clara, escura = sorted(
        (_luminancia(cor_a), _luminancia(cor_b)), reverse=True
    )
    return (clara + 0.05) / (escura + 0.05)


class TestArquivosFrontend(unittest.TestCase):

    def test_html_declara_descricao_para_mecanismos_de_busca(self):
        html = _ler("index.html")
        encontrada = re.search(
            r'<meta\s+name="description"\s+content="([^"]+)"',
            html,
            re.IGNORECASE,
        )

        self.assertIsNotNone(encontrada)
        descricao = encontrada.group(1).strip()
        self.assertGreaterEqual(len(descricao), 40)
        self.assertLessEqual(len(descricao), 160)

    def test_texto_fraco_atende_contraste_aa_nos_fundos_do_tema(self):
        css = _ler("styles.css")
        encontrada = re.search(
            r"--texto-fraco:\s*(#[0-9a-fA-F]{6})", css
        )

        self.assertIsNotNone(encontrada)
        cor = encontrada.group(1)
        for fundo in ("#f5f2ea", "#fffdf8", "#f2eee4"):
            with self.subTest(fundo=fundo):
                self.assertGreaterEqual(_contraste(cor, fundo), 4.5)

    def test_conteudo_recolhe_para_evitar_overflow_no_mobile(self):
        css = _ler("styles.css")
        bloco = css.split(".conteudo {", 1)[1].split("}", 1)[0]

        self.assertIn("min-width: 0;", bloco)

    def test_visao_nao_mostra_total_de_veiculos_no_painel_de_orcamentos(self):
        js = _ler("app.js")
        bloco = js.split("async function renderVisao", 1)[1].split(
            "/* Produtos", 1
        )[0]

        self.assertNotIn("veículo(s) cadastrado(s)", bloco)
        self.assertNotIn("resumoVeiculos", bloco)

    def test_confirmacao_de_compatibilidade_recarrega_uma_vez(self):
        js = _ler("app.js")
        bloco = js.split(
            'formularioCompat.addEventListener("submit"', 1
        )[1].split("function recarregarTudo", 1)[0]

        self.assertEqual(bloco.count("carregarCompatibilidades()"), 1)
        self.assertLess(
            bloco.index(
                "selectProdutoCompat.value = selectProdutoConfirmar.value"
            ),
            bloco.index("carregarCompatibilidades()"),
        )

    def test_formulario_de_orcamento_nao_anexa_texto_null(self):
        js = _ler("app.js")
        bloco = js.split("function abrirFormularioOrcamento", 1)[1].split(
            'const cancelar = botao("Cancelar"', 1
        )[0]

        self.assertIn("anexarFilhos(formulario, [", bloco)
        self.assertNotIn("formulario.append(", bloco)

    def test_lista_de_compatibilidade_exibe_observacao(self):
        js = _ler("app.js")
        bloco = js.split(
            "const dados = await api(`/compatibilidade/produtos/${produtoId}`);",
            1,
        )[1].split("selectProdutoCompat.addEventListener", 1)[0]

        self.assertIn('registro.observacao || "—"', bloco)
        self.assertIn('"Observação"', bloco)

    def test_valores_monetarios_usam_real_brasileiro(self):
        js = _ler("app.js")
        bloco = js.split("function formatarValor", 1)[1].split(
            "function decimalTexto", 1
        )[0]

        self.assertIn('style: "currency"', js)
        self.assertIn('currency: "BRL"', js)
        self.assertIn("FORMATADOR_MOEDA.format(numero)", bloco)
        self.assertNotIn("toLocaleString", bloco)
        self.assertNotIn(
            "moeda e precisão permanecem pendentes de decisão", js
        )

    def test_troca_de_senha_obrigatoria_tem_tela_e_fluxo(self):
        html = _ler("index.html")
        js = _ler("app.js")

        self.assertIn('id="tela-troca-senha"', html)
        self.assertIn('id="form-troca-senha"', html)
        self.assertIn('"/auth/trocar-senha"', js)
        self.assertIn("deve_trocar_senha", js)
        self.assertIn("password_change_required", js)
        self.assertIn("mostrarTrocaSenha()", js)

    def test_arquivos_obrigatorios_existem(self):
        for nome in ("index.html", "styles.css", "app.js"):
            with self.subTest(nome=nome):
                self.assertTrue((FRONTEND / nome).is_file())

    def test_html_sem_recursos_externos_ou_scripts_inline(self):
        html = _ler("index.html")

        self.assertNotIn("http://", html)
        self.assertNotIn("https://", html)
        self.assertIsNone(
            re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html, re.IGNORECASE)
        )
        self.assertIsNone(re.search(r"\son[a-z]+\s*=", html, re.IGNORECASE))
        self.assertIn('src="app.js"', html)
        self.assertIn('href="styles.css"', html)

    def test_css_sem_importacao_externa_ou_gradiente(self):
        css = _ler("styles.css").lower()

        self.assertNotIn("@import", css)
        self.assertNotIn("http://", css)
        self.assertNotIn("https://", css)
        self.assertNotIn("gradient", css)

    def test_javascript_sem_html_inseguro_ou_armazenamento_persistente(self):
        js = _ler("app.js")

        for proibido in (
            "innerHTML",
            "outerHTML",
            "insertAdjacentHTML",
            "document.write",
            "eval(",
            "new Function",
            "localStorage",
            "sessionStorage",
            "indexedDB",
            "http://",
            "https://",
        ):
            with self.subTest(proibido=proibido):
                self.assertNotIn(proibido, js)

    def test_javascript_cria_dom_com_createelement_e_textcontent(self):
        js = _ler("app.js")

        self.assertIn("document.createElement", js)
        self.assertIn("textContent", js)
        self.assertIn("createElement", js)

    def test_javascript_usa_bearer_e_cache_no_store(self):
        js = _ler("app.js")

        self.assertIn("Bearer ${estado.token}", js)
        self.assertIn('cache: "no-store"', js)
        self.assertIn("cabecalhos.Authorization", js)


class TestCabecalhosDeSeguranca(unittest.TestCase):

    def setUp(self):
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_raiz_preserva_resposta_json(self):
        resposta = client.get("/")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(
            resposta.json(),
            {"sistema": "MACCHINA ENGINE", "mensagem": "API em funcionamento"},
        )

    def test_health_e_json_e_tem_cabecalhos_de_api(self):
        resposta = client.get("/api/health")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json(), {"status": "online"})
        self.assertEqual(resposta.headers["cache-control"], "no-store")
        self.assertEqual(resposta.headers["pragma"], "no-cache")
        self.assertIn("Authorization", resposta.headers["vary"])

    def test_csp_sem_origens_externas_ou_inline(self):
        conteudo = client.get("/api/health").headers[
            "content-security-policy"
        ]

        self.assertEqual(conteudo, CSP)
        self.assertIn("default-src 'self'", conteudo)
        self.assertIn("script-src 'self'", conteudo)
        self.assertIn("object-src 'none'", conteudo)
        self.assertIn("base-uri 'none'", conteudo)
        self.assertIn("frame-ancestors 'none'", conteudo)
        self.assertNotIn("unsafe-inline", conteudo)
        self.assertNotIn("unsafe-eval", conteudo)

    def test_cabecalhos_complementares(self):
        resposta = client.get("/api/health")

        self.assertEqual(
            resposta.headers["x-content-type-options"], "nosniff"
        )
        self.assertEqual(resposta.headers["x-frame-options"], "DENY")
        self.assertEqual(resposta.headers["referrer-policy"], "no-referrer")
        self.assertIn(
            "camera=()", resposta.headers["permissions-policy"]
        )
        self.assertIn(
            "microphone=()", resposta.headers["permissions-policy"]
        )

    def test_erro_de_api_tambem_recebe_cabecalhos(self):
        resposta = client.get("/api/usuarios/1")

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["cache-control"], "no-store")
        self.assertEqual(resposta.headers["x-frame-options"], "DENY")

    def test_app_estatico_tem_no_cache(self):
        resposta = client.get("/app/")

        self.assertEqual(resposta.status_code, 200)
        self.assertIn("text/html", resposta.headers["content-type"])
        self.assertEqual(resposta.headers["cache-control"], "no-cache")
        self.assertEqual(resposta.headers["x-frame-options"], "DENY")

    def test_asset_javascript_e_servido(self):
        resposta = client.get("/app/app.js")

        self.assertEqual(resposta.status_code, 200)
        self.assertIn("javascript", resposta.headers["content-type"])
        self.assertEqual(resposta.headers["cache-control"], "no-cache")
        self.assertIn("Bearer", resposta.text)

    def test_static_inexistente_nao_expoe_listagem(self):
        resposta = client.get("/app/nao-existe.js")

        self.assertEqual(resposta.status_code, 404)
        self.assertNotIn("index of", resposta.text.lower())


class TestPrecedenciaDeRotas(unittest.TestCase):

    def setUp(self):
        app.dependency_overrides[obter_repositorio] = (
            lambda: RepositorioProdutoEmMemoria()
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )
        app.dependency_overrides[obter_repositorio_veiculo] = (
            lambda: RepositorioVeiculoEmMemoria()
        )
        app.dependency_overrides[obter_repositorio_orcamento] = (
            lambda: RepositorioOrcamentoEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_health_nao_e_capturado_por_referencias(self):
        resposta = client.get("/api/health")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json(), {"status": "online"})

    def test_usuarios_nao_e_capturado_por_referencias(self):
        resposta = client.get("/api/usuarios/1")

        self.assertEqual(resposta.status_code, 401)

    def test_veiculos_e_orcamentos_nao_sao_capturados_por_referencias(self):
        veiculos = client.get("/api/veiculos/1")
        orcamentos = client.get("/api/orcamentos/1")

        self.assertEqual(veiculos.status_code, 401)
        self.assertEqual(orcamentos.status_code, 401)


if __name__ == "__main__":
    unittest.main()
