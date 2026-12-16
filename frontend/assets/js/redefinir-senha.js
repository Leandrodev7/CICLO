import {
  api,
  descreverErro,
  mostrarAviso,
  esconderAviso,
  ocuparBotao,
  parametroUrl,
} from "./api.js";

const blocoSolicitar = document.getElementById("bloco-solicitar");
const blocoRedefinir = document.getElementById("bloco-redefinir");
const blocoSemToken = document.getElementById("bloco-sem-token");
const formSolicitar = document.getElementById("form-solicitar");
const formRedefinir = document.getElementById("form-redefinir");
const avisoSolicitar = document.getElementById("aviso-solicitar");
const avisoRedefinir = document.getElementById("aviso-redefinir");
const atalhoLocal = document.getElementById("atalho-local");
const botaoSolicitar = document.getElementById("botao-solicitar");
const botaoRedefinir = document.getElementById("botao-redefinir");
const campoSenha = document.getElementById("senha");
const campoConfirmacao = document.getElementById("confirmacao");
const campoEmail = document.getElementById("email-solicitar");
const token = parametroUrl("token");

function modoSolicitar() {
  blocoRedefinir.classList.add("oculto");
  blocoSemToken?.classList.add("oculto");
  blocoSolicitar.classList.remove("oculto");
  campoEmail.focus();
}

function modoRedefinir() {
  blocoSolicitar.classList.add("oculto");
  blocoSemToken?.classList.add("oculto");
  blocoRedefinir.classList.remove("oculto");
  campoSenha.focus();
}

function modoSemToken() {
  blocoSolicitar.classList.add("oculto");
  blocoRedefinir.classList.add("oculto");
  blocoSemToken?.classList.remove("oculto");
}

async function solicitar() {
  esconderAviso(avisoSolicitar);
  atalhoLocal.classList.add("oculto");
  atalhoLocal.replaceChildren();
  const email = campoEmail.value.trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    mostrarAviso(avisoSolicitar, "Informe um e-mail válido.", "erro");
    campoEmail.focus();
    return;
  }

  ocuparBotao(botaoSolicitar, true, "Enviando…");
  try {
    const resposta = await api("/api/auth/senha/solicitar", {
      metodo: "POST",
      corpo: { email },
    });
    mostrarAviso(avisoSolicitar, resposta.mensagem, "sucesso");

    // Demonstração pública: envio real de e-mail não está disponível.
    atalhoLocal.dataset.tipo = "atencao";
    atalhoLocal.textContent =
      "Demonstração pública: o envio real de e-mail não está disponível neste ambiente. " +
      "A solicitação foi registrada com resposta genérica por segurança; nenhum e-mail será enviado automaticamente.";
    atalhoLocal.classList.remove("oculto");
  } catch (erro) {
    mostrarAviso(avisoSolicitar, descreverErro(erro), "erro");
  } finally {
    ocuparBotao(botaoSolicitar, false);
  }
}

async function redefinir() {
  esconderAviso(avisoRedefinir);
  const senha = campoSenha.value;
  const confirmacao = campoConfirmacao.value;

  if (senha.length < 12) {
    mostrarAviso(avisoRedefinir, "A senha deve ter entre 12 e 128 caracteres.", "erro");
    campoSenha.focus();
    return;
  }
  if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) {
    mostrarAviso(avisoRedefinir, "A senha deve conter letras e números.", "erro");
    campoSenha.focus();
    return;
  }
  if (senha !== confirmacao) {
    mostrarAviso(avisoRedefinir, "As senhas não conferem.", "erro");
    campoConfirmacao.focus();
    return;
  }

  ocuparBotao(botaoRedefinir, true, "Salvando…");
  try {
    await api("/api/auth/senha/redefinir", {
      metodo: "POST",
      corpo: { token, senha },
    });
    formRedefinir.reset();
    mostrarAviso(
      avisoRedefinir,
      "Senha alterada. Todas as sessões antigas foram encerradas. Você já pode entrar.",
      "sucesso"
    );
  } catch (erro) {
    mostrarAviso(avisoRedefinir, descreverErro(erro), "erro");
  } finally {
    ocuparBotao(botaoRedefinir, false);
  }
}

formSolicitar.addEventListener("submit", (evento) => {
  evento.preventDefault();
  solicitar();
});

formRedefinir.addEventListener("submit", (evento) => {
  evento.preventDefault();
  redefinir();
});

if (token && token.length >= 20) {
  modoRedefinir();
} else if (token) {
  modoSemToken();
} else {
  modoSolicitar();
}
