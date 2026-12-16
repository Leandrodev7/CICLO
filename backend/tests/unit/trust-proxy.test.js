import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test";
process.env.SESSION_SECRET = "s".repeat(32);
process.env.WEBHOOK_SECRET = "w".repeat(32);
process.env.PAYMENT_PROVIDER = "simulator";

const { normalizarTrustProxy } = await import("../../src/config/index.js");

test("trust proxy fica desabilitado por padrao", () => {
  assert.equal(normalizarTrustProxy(""), false);
  assert.equal(normalizarTrustProxy("   "), false);
  assert.equal(normalizarTrustProxy(undefined), false);
});

test("trust proxy aceita IPs e CIDRs explicitos", () => {
  assert.deepEqual(normalizarTrustProxy("127.0.0.1"), ["127.0.0.1"]);
  assert.deepEqual(normalizarTrustProxy("127.0.0.1, 10.0.0.0/8"), ["127.0.0.1", "10.0.0.0/8"]);
  assert.deepEqual(normalizarTrustProxy("::1,2001:db8::/32"), ["::1", "2001:db8::/32"]);
});

test("trust proxy rejeita valores permissivos ou invalidos", () => {
  for (const valor of ["true", "false", "1", "*", "0.0.0.0/0", "meu-proxy", "127.0.0.1/99"]) {
    assert.throws(() => normalizarTrustProxy(valor), /TRUST_PROXY invalido/);
  }
});

