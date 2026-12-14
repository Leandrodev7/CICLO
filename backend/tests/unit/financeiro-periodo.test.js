import test from "node:test";
import assert from "node:assert/strict";
import { resolverPeriodo } from "../../src/modules/finance/periodo.js";

function codigoDoErro(fn) {
  try {
    fn();
  } catch (erro) {
    return erro.codigo ?? erro.name;
  }
  return null;
}

test("resolve mes explicito como janela fechada do mes", () => {
  assert.deepEqual(resolverPeriodo({ periodo: "mes", mes: "2026-12" }), {
    tipo: "mes",
    inicio: "2026-12-01",
    fim: "2026-12-31",
    meses: 1,
  });
});

test("resolve trimestre e ano", () => {
  assert.deepEqual(
    resolverPeriodo({ periodo: "trimestre", ano: "2026", trimestre: "2" }),
    { tipo: "trimestre", inicio: "2026-04-01", fim: "2026-06-30", meses: 3 }
  );
  assert.deepEqual(resolverPeriodo({ periodo: "ano", ano: "2025" }), {
    tipo: "ano",
    inicio: "2025-01-01",
    fim: "2025-12-31",
    meses: 12,
  });
});

test("resolve periodo personalizado valido", () => {
  assert.deepEqual(
    resolverPeriodo({ periodo: "personalizado", inicio: "2026-02-10", fim: "2026-04-05" }),
    { tipo: "personalizado", inicio: "2026-02-10", fim: "2026-04-05", meses: 3 }
  );
});

test("usa o dia atual no fuso de Sao Paulo quando o mes nao e informado", () => {
  // 2026-01-01 02:30Z ainda e 2025-12-31 em America/Sao_Paulo.
  const agora = new Date("2026-01-01T02:30:00Z");
  assert.deepEqual(resolverPeriodo({}, agora), {
    tipo: "mes",
    inicio: "2025-12-01",
    fim: "2025-12-31",
    meses: 1,
  });
});

test("recusa filtros invalidos", () => {
  const invalidos = [
    [{ periodo: "mes", mes: "2026-13" }, "mes"],
    [{ periodo: "mes", mes: "2026-00" }, "mes"],
    [{ periodo: "mes", mes: "202612" }, "mes"],
    [{ periodo: "trimestre", ano: "2026", trimestre: "5" }, "trimestre"],
    [{ periodo: "ano", ano: "26" }, "ano"],
    [{ periodo: "personalizado", inicio: "2026-02-30", fim: "2026-03-01" }, "inicio"],
    [{ periodo: "personalizado", inicio: "2026-03-10", fim: "2026-03-01" }, "fim"],
    [{ periodo: "semana" }, "periodo"],
  ];

  for (const [query, campo] of invalidos) {
    assert.throws(
      () => resolverPeriodo(query),
      (erro) => erro.codigo === "validacao" && erro.campos?.[campo] !== undefined,
      `deveria recusar: ${JSON.stringify(query)}`
    );
  }
});

test("recusa janela personalizada maior que 60 meses", () => {
  assert.throws(
    () => resolverPeriodo({ periodo: "personalizado", inicio: "2020-01-01", fim: "2025-01-31" }),
    (erro) => erro.codigo === "validacao" && erro.campos?.periodo === "maximo de 60 meses"
  );
});

test("aceita limite de 60 meses", () => {
  const periodo = resolverPeriodo({
    periodo: "personalizado",
    inicio: "2021-01-01",
    fim: "2025-12-31",
  });
  assert.equal(periodo.meses, 60);
});
