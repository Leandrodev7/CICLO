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
  blocoSolicitar.classList.remove("oculto");
  campoEmail.focus();
}

function modoRedefinir() {
  blocoSolicitar.classList.add("oculto");
  blocoRedefinir.classList.remove("oculto");
  campoSenha.focus();
}

async function solicitar() {
  esconderAviso(avisoSolicitar);
  atalhoLocal.classList.add("oculto");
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

    // Atalho exclusivo do ambiente local: abre o link gerado pela outbox.
    const outbox = await api("/api/auth/dev/outbox");
    const mensagem = outbox.mensagens
      .filter((m) => m.para === email.toLowerCase())
      .at(-1);
    const link = mensagem?.link;
    if (link) {
      const url = new URL(link);
      const tokenGerado = url.searchParams.get("token");
      if (tokenGerado) {
        const ancora = document.createElement("a");
        ancora.href = `/redefinir-senha?token=${encodeURIComponent(tokenGerado)}`;
        ancora.textContent = "Abrir link de redefinição (simulado)";
        atalhoLocal.replaceChildren(
          document.createTextNode("Ambiente local: "),
          ancora
        );
        atalhoLocal.classList.remove("oculto");
      }
    }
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

if (token) {
  modoRedefinir();
} else {
  modoSolicitar();
}
