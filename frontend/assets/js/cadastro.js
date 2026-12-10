import { api, descreverErro, mostrarAviso, esconderAviso, ocuparBotao } from "./api.js";

const aviso = document.getElementById("aviso");
const formulario = document.getElementById("form-cadastro");
const botaoCriar = document.getElementById("botao-criar");

const campos = {
  nome: document.getElementById("nome"),
  email: document.getElementById("email"),
  telefone: document.getElementById("telefone"),
  senha: document.getElementById("senha"),
  confirmacao: document.getElementById("confirmacao"),
};

function marcarInvalido(campo, invalido) {
  if (!campo) return;
  if (invalido) campo.setAttribute("aria-invalid", "true");
  else campo.removeAttribute("aria-invalid");
}

function validar() {
  Object.values(campos).forEach((campo) => marcarInvalido(campo, false));

  const nome = campos.nome.value.trim();
  const email = campos.email.value.trim();
  const senha = campos.senha.value;
  const confirmacao = campos.confirmacao.value;

  if (nome.length < 3) {
    marcarInvalido(campos.nome, true);
    campos.nome.focus();
    return "Informe seu nome completo (mínimo de 3 caracteres).";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    marcarInvalido(campos.email, true);
    campos.email.focus();
    return "Informe um e-mail válido.";
  }
  if (senha.length < 12) {
    marcarInvalido(campos.senha, true);
    campos.senha.focus();
    return "A senha deve ter entre 12 e 128 caracteres.";
  }
  if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) {
    marcarInvalido(campos.senha, true);
    campos.senha.focus();
    return "A senha deve conter letras e números.";
  }
  if (senha !== confirmacao) {
    marcarInvalido(campos.confirmacao, true);
    campos.confirmacao.focus();
    return "As senhas não conferem.";
  }
  return null;
}

formulario.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  esconderAviso(aviso);

  const problema = validar();
  if (problema) {
    mostrarAviso(aviso, problema, "erro");
    return;
  }

  ocuparBotao(botaoCriar, true, "Criando conta…");
  try {
    await api("/api/auth/registrar", {
      metodo: "POST",
      corpo: {
        nome_completo: campos.nome.value.trim(),
        email: campos.email.value.trim(),
        telefone: campos.telefone.value.trim() || null,
        senha: campos.senha.value,
      },
    });
    window.location.replace("/app?novo=1");
  } catch (erro) {
    if (erro.campos) {
      for (const nomeCampo of Object.keys(erro.campos)) {
        marcarInvalido(campos[nomeCampo], true);
      }
    }
    const mensagem =
      erro.status === 409
        ? "Já existe uma conta com este e-mail."
        : descreverErro(erro);
    mostrarAviso(aviso, mensagem, "erro");
  } finally {
    ocuparBotao(botaoCriar, false);
  }
});
