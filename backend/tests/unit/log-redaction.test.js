import test from "node:test";
import assert from "node:assert/strict";
import { rotaSeguraParaLog } from "../../src/shared/logger.js";

test("log nao expoe token de checkout no caminho", () => {
  assert.equal(
    rotaSeguraParaLog("/api/checkout/abc123tokenXYZ/simular"),
    "/api/checkout/[tokem]/simular"
  );
  assert.equal(
    rotaSeguraParaLog("/api/checkout/abc123tokenXYZ"),
    "/api/checkout/[tokem]"
  );
});

test("log preserva rotas que nao sao de checkout", () => {
  assert.equal(
    rotaSeguraParaLog("/api/pagamentos/123/checkout"),
    "/api/pagamentos/123/checkout"
  );
  assert.equal(rotaSeguraParaLog("/api/health"), "/api/health");
});
