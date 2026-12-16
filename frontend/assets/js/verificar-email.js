import { api, descreverErro, mostrarAviso, parametroUrl } from "./api.js";

const aviso = document.getElementById("aviso");
const token = parametroUrl("token");

async function confirmar() {
  if (!token) {
    mostrarAviso(
      aviso,
      "Link de verificação incompleto. Se um link de demonstração foi disponibilizado por este ambiente, abra-o; esta demonstração não envia e-mails automaticamente.",
      "erro"
    );
    return;
  }

  if (token === "exemplo-local") {
    mostrarAviso(
      aviso,
      "Este é um link ilustrativo e não confirma o e-mail. Nesta demonstração o sistema não envia e-mails automaticamente: a confirmação depende de um link de demonstração disponibilizado por este ambiente. Sem esse link, a contratação de planos permanece bloqueada.",
      "atencao"
    );
    return;
  }

  try {
    await api("/api/auth/email/verificar", {
      metodo: "POST",
      corpo: { token },
    });
    mostrarAviso(
      aviso,
      "E-mail confirmado. Você já pode contratar um plano e concluir pagamentos.",
      "sucesso"
    );
  } catch (erro) {
    mostrarAviso(aviso, descreverErro(erro), "erro");
  }
}

confirmar();
