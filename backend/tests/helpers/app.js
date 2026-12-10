import { criarApp } from "../../src/app.js";
import { fecharPool } from "../../src/shared/db.js";

export async function iniciarServidor() {
  const app = criarApp();
  const servidor = app.listen(0, "127.0.0.1");
  await new Promise((resolver, rejeitar) => {
    servidor.once("listening", resolver);
    servidor.once("error", rejeitar);
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return {
    base,
    app,
    async fechar() {
      await new Promise((resolver) => servidor.close(resolver));
      await fecharPool();
    },
  };
}
