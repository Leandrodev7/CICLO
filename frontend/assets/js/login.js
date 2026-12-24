import {
  api,
  descreverErro,
  mostrarAviso,
  esconderAviso,
  ocuparBotao,
  parametroUrl,
} from "./api.js";

const aviso = document.getElementById("aviso");
const formulario = document.getElementById("form-login");
const etapaCredenciais = document.getElementById("etapa-credenciais");
const etapaMfa = document.getElementById("etapa-mfa");
const campoEmail = document.getElementById("email");
const campoSenha = document.getElementById("senha");
const campoCodigo = document.getElementById("codigo");
const botaoEntrar = document.getElementById("botao-entrar");
const botaoMfa = document.getElementById("botao-mfa");
const botaoVoltar = document.getElementById("voltar-credenciais");

function destinoSeguro(papel) {
  const padrao = papel === "admin" ? "/admin" : "/app";
  const alvo = parametroUrl("retorno");
  if (!alvo || !alvo.startsWith("/") || alvo.startsWith("//")) return padrao;
  if (alvo === "/" || alvo.startsWith("/entrar")) return padrao;
  if (papel === "admin") return alvo.startsWith("/admin") ? alvo : padrao;
  return alvo.startsWith("/admin") ? padrao : alvo;
}

function irPara(papel) {
  window.location.replace(destinoSeguro(papel));
}

function mostrarEtapaMfa() {
  etapaCredenciais.classList.add("oculto");
  etapaMfa.classList.remove("oculto");
  esconderAviso(aviso);
  window.setTimeout(() => campoCodigo.focus(), 30);
}

function voltarParaCredenciais() {
  etapaMfa.classList.add("oculto");
  etapaCredenciais.classList.remove("oculto");
  campoCodigo.value = "";
  esconderAviso(aviso);
  window.setTimeout(() => campoEmail.focus(), 30);
}

async function verificarSessaoExistente() {
  let perfil;
  try {
    perfil = await api("/api/auth/me");
  } catch (erro) {
    if (erro.status !== 401) {
      mostrarAviso(aviso, "Não foi possível verificar sua sessão. Tente novamente.", "atencao");
    }
    return;
  }

  if (perfil.usuario.papel !== "admin") {
    irPara("cliente");
    return;
  }

  // Admin com sessão aberta: confirma se o segundo fator já foi concluído.
  try {
    await api("/api/admin/pagamentos/indicadores");
    irPara("admin");
  } catch (erro) {
    if (erro.codigo === "mfa_pendente") {
      mostrarEtapaMfa();
      mostrarAviso(aviso, "Conclua a verificação em duas etapas para continuar.", "info");
      return;
    }
    irPara("admin");
  }
}

async function entrar() {
  esconderAviso(aviso);
  const email = campoEmail.value.trim();
  const senha = campoSenha.value;

  if (!email || !senha) {
    mostrarAviso(aviso, "Informe e-mail e senha.", "erro");
    (!email ? campoEmail : campoSenha).focus();
    return;
  }

  ocuparBotao(botaoEntrar, true, "Entrando…");
  try {
    const resposta = await api("/api/auth/login", {
      metodo: "POST",
      corpo: { email, senha },
    });

    if (resposta.mfa_requerido) {
      mostrarEtapaMfa();
      mostrarAviso(
        aviso,
        "Código enviado ao seu autenticador. Ele muda a cada 30 segundos.",
        "info"
      );
      return;
    }

    irPara(resposta.usuario.papel);
  } catch (erro) {
    const mensagem =
      erro.status === 429
        ? "Muitas tentativas de login. Aguarde alguns minutos e tente novamente."
        : descreverErro(erro);
    mostrarAviso(aviso, mensagem, "erro");
    campoSenha.select();
  } finally {
    ocuparBotao(botaoEntrar, false);
  }
}

async function concluirMfa() {
  esconderAviso(aviso);
  const codigo = campoCodigo.value.replace(/\D/g, "");

  if (codigo.length !== 6) {
    mostrarAviso(aviso, "O código deve ter seis dígitos.", "erro");
    campoCodigo.focus();
    return;
  }

  ocuparBotao(botaoMfa, true, "Verificando…");
  try {
    await api("/api/auth/mfa", { metodo: "POST", corpo: { codigo } });
    const perfil = await api("/api/auth/me");
    irPara(perfil.usuario.papel);
  } catch (erro) {
    mostrarAviso(
      aviso,
      erro.codigo === "proibido"
        ? "Código inválido ou já utilizado. Use o código atual do autenticador."
        : descreverErro(erro),
      "erro"
    );
    campoCodigo.select();
  } finally {
    ocuparBotao(botaoMfa, false);
  }
}

formulario.addEventListener("submit", (evento) => {
  evento.preventDefault();
  if (etapaMfa.classList.contains("oculto")) {
    entrar();
  } else {
    concluirMfa();
  }
});

botaoVoltar.addEventListener("click", async () => {
  voltarParaCredenciais();
  try {
    await api("/api/auth/logout", { metodo: "POST" });
  } catch {
    // Sessão pendente pode já ter expirado; nada a fazer.
  }
});

campoCodigo.addEventListener("input", () => {
  campoCodigo.value = campoCodigo.value.replace(/\D/g, "").slice(0, 6);
});

verificarSessaoExistente();
campoEmail.focus();
