import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const moduloWebhooks = pathToFileURL(
  path.join(backendDir, "src", "modules", "webhooks", "service.js")
).href;

test("webhook do simulador e recusado quando o simulador esta desabilitado", () => {
  const script = `import(${JSON.stringify(moduloWebhooks)}).then(async (m) => {
    try {
      await m.receberEvento({ provedor: "simulator", corpoBruto: "{}", cabecalhos: {} });
      console.log("permitido");
    } catch (erro) {
      console.log(erro.codigo ?? "sem_codigo");
    }
  });`;

  const resultado = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_URL: "https://ciclo.example",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:5432/ciclo",
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      PAYMENT_PROVIDER: "simulator",
    },
    encoding: "utf8",
  });

  assert.equal(resultado.status, 0, resultado.stderr);
  assert.equal(resultado.stdout.trim(), "simulador_desabilitado");
});
