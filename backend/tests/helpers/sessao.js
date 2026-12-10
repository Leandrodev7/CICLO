import { totp } from "../../src/shared/security.js";

export async function loginAdmin(http, admin) {
  const login = await http.post("/api/auth/login", {
    email: admin.email,
    senha: admin.senha,
  });
  if (login.status !== 200) throw new Error(`Login admin falhou: ${login.status}`);
  const mfa = await http.post("/api/auth/mfa", { codigo: totp(admin.segredo) });
  if (mfa.status !== 200) throw new Error(`MFA admin falhou: ${mfa.status}`);
  return { login, mfa };
}

export async function loginCliente(http, cliente) {
  return http.post("/api/auth/login", {
    email: cliente.email,
    senha: cliente.senha,
  });
}
