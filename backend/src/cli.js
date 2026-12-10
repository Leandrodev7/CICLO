import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { comTransacao, fecharPool } from "./shared/db.js";
import { gerarSegredoTotp, hashSenha, urlOtpauth } from "./shared/security.js";
import { auditar } from "./modules/audit/audit.js";
import { logger } from "./shared/logger.js";
import { config } from "./config/index.js";

function argumento(nome) {
  const indice = process.argv.indexOf(nome);
  return indice >= 0 ? process.argv[indice + 1] : undefined;
}

async function perguntarOculto(rotulo) {
  if (!stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout });
    const valor = await rl.question(rotulo);
    rl.close();
    return valor;
  }

  return new Promise((resolve) => {
    stdout.write(rotulo);
    const eraRaw = stdin.isRaw;
    let buffer = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const limpar = () => {
      stdin.setRawMode(Boolean(eraRaw));
      stdin.pause();
      stdin.off("data", aoDigitar);
    };

    const aoDigitar = (entrada) => {
      for (const caractere of entrada) {
        if (caractere === "\r" || caractere === "\n") {
          limpar();
          stdout.write("\n");
          resolve(buffer);
          return;
        }
        if (caractere === "\u0003") {
          limpar();
          process.exit(130);
        }
        if (caractere === "\u007f" || caractere === "\b") {
          if (buffer.length) {
            buffer = buffer.slice(0, -1);
            stdout.write("\b \b");
          }
        } else {
          buffer += caractere;
          stdout.write("*");
        }
      }
    };

    stdin.on("data", aoDigitar);
  });
}

function validarSenha(valor) {
  if (valor.length < 12 || valor.length > 128) {
    throw new Error("A senha deve ter entre 12 e 128 caracteres.");
  }
  if (!/[a-zA-Z]/.test(valor) || !/\d/.test(valor)) {
    throw new Error("A senha deve conter letras e numeros.");
  }
}

async function criarAdmin() {
  const email = (argumento("--email") ?? (await (async () => {
    const rl = createInterface({ input: stdin, output: stdout });
    const valor = await rl.question("E-mail do administrador: ");
    rl.close();
    return valor;
  })())).trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new Error("E-mail invalido.");
  }

  let senha = process.env.CICLO_ADMIN_PASSWORD ?? "";
  if (!senha) {
    senha = await perguntarOculto("Senha do administrador: ");
    const confirmacao = await perguntarOculto("Confirme a senha: ");
    if (senha !== confirmacao) throw new Error("As senhas nao coincidem.");
  }
  validarSenha(senha);

  const segredo = process.env.CICLO_ADMIN_MFA_SECRET || gerarSegredoTotp();
  const hash = await hashSenha(senha);

  await comTransacao(async (client) => {
    const existente = await client.query("SELECT id FROM usuarios WHERE lower(email) = $1", [
      email,
    ]);
    if (existente.rowCount > 0) {
      throw new Error("Ja existe usuario com este e-mail.");
    }

    const { rows } = await client.query(
      `INSERT INTO usuarios
         (email, senha_hash, papel, email_verificado_em, mfa_segredo, mfa_habilitado)
       VALUES ($1, $2, 'admin', now(), $3, true)
       RETURNING id`,
      [email, hash, segredo]
    );

    await auditar(client, {
      atorUsuarioId: rows[0].id,
      atorPapel: "admin",
      acao: "admin.criado_por_cli",
      entidadeTipo: "usuario",
      entidadeId: rows[0].id,
      metadados: { email, mfa: true },
    });
  });

  logger.info("Administrador criado", { email });
  console.log("");
  console.log("Guarde o segredo MFA agora. Ele nao sera exibido novamente.");
  console.log(`Segredo TOTP: ${segredo}`);
  console.log(`URI otpauth: ${urlOtpauth(segredo, email)}`);
  console.log("");
  console.log("No proximo login sera exigido um codigo de 6 digitos do autenticador.");
}

async function executar() {
  const comando = process.argv[2];
  if (comando === "criar-admin") {
    await criarAdmin();
    return;
  }
  console.log("Uso: node src/cli.js criar-admin --email admin@exemplo.local");
  console.log("Senha: informada no terminal (ou CICLO_ADMIN_PASSWORD em automacao).");
  console.log(`Ambiente atual: ${config.ambiente}`);
}

try {
  await executar();
} catch (erro) {
  logger.error("Falha no comando", { erro: erro.message });
  process.exitCode = 1;
} finally {
  await fecharPool();
}
