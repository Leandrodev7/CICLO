import test from "node:test";
import assert from "node:assert/strict";
import {
  consultaFinanceira,
  descreverPeriodoFinanceiro,
  estadoInicialFinanceiro,
  formatarValorEixo,
  rotuloMesFinanceiro,
} from "../../../frontend/assets/js/financeiro.js";

test("monta consulta conforme o filtro selecionado", () => {
  assert.equal(
    consultaFinanceira({ tipo: "mes", mes: "2026-12" }),
    "/api/admin/financeiro?periodo=mes&mes=2026-12"
  );
  assert.equal(
    consultaFinanceira({ tipo: "trimestre", ano: "2026", trimestre: "2" }),
    "/api/admin/financeiro?periodo=trimestre&ano=2026&trimestre=2"
  );
  assert.equal(
    consultaFinanceira({ tipo: "ano", ano: "2026" }),
    "/api/admin/financeiro?periodo=ano&ano=2026"
  );
  assert.equal(
    consultaFinanceira({
      tipo: "personalizado",
      inicio: "2026-01-10",
      fim: "2026-02-10",
    }),
    "/api/admin/financeiro?periodo=personalizado&inicio=2026-01-10&fim=2026-02-10"
  );
});

test("descreve o periodo sem depender do fuso local", () => {
  assert.equal(
    descreverPeriodoFinanceiro({ tipo: "mes", inicio: "2026-12-01", fim: "2026-12-31" }),
    "dezembro de 2026"
  );
  assert.equal(
    descreverPeriodoFinanceiro({ tipo: "trimestre", inicio: "2026-04-01", fim: "2026-06-30" }),
    "2º trimestre de 2026"
  );
  assert.equal(
    descreverPeriodoFinanceiro({ tipo: "ano", inicio: "2026-01-01", fim: "2026-12-31" }),
    "2026"
  );
  assert.match(
    descreverPeriodoFinanceiro({
      tipo: "personalizado",
      inicio: "2026-01-10",
      fim: "2026-02-10",
    }),
    /10\/01\/2026 a 10\/02\/2026/
  );
});

test("formata rotulos e eixo em reais", () => {
  assert.match(rotuloMesFinanceiro("2026-12"), /dez.*26/i);
  assert.match(formatarValorEixo(150000), /R\$\s?1,5\s?mil/);
  assert.equal(formatarValorEixo(-1), "—");
});

test("estado inicial usa o fuso de Sao Paulo", () => {
  const estado = estadoInicialFinanceiro(new Date("2026-01-01T02:30:00Z"));
  assert.deepEqual(estado, {
    tipo: "mes",
    mes: "2025-12",
    trimestre: "4",
    ano: "2025",
    inicio: "2025-12-01",
    fim: "2025-12-31",
  });
});
