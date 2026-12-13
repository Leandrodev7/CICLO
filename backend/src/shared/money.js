// Conversao estrita de valores monetarios expressos em decimal textual para
// centavos inteiros.
//
// Regras:
// - aceita apenas digitos com no maximo duas casas decimais;
// - aceita "." ou "," como separador decimal, nunca os dois;
// - rejeita sinal, expoente, espacos internos, valores vazios, NaN/Infinity,
//   notacao cientifica e qualquer formato ambiguo (ex.: "1.234" pode ser
//   milhar ou tres casas decimais e por isso e recusado);
// - nunca usa Math.round(numero * 100), que arredonda silenciosamente valores
//   com precisao indevida.

const DECIMAL_VALIDO = /^(\d+)(?:([.,])(\d{1,2}))?$/;

const LIMITE_SEGURO = BigInt(Number.MAX_SAFE_INTEGER);

export function centavosDeDecimal(valor, campo = "valor") {
  let texto;

  if (typeof valor === "string") {
    texto = valor.trim();
  } else if (typeof valor === "number") {
    if (!Number.isFinite(valor)) {
      throw new Error(`Valor monetario invalido em ${campo}: nao finito.`);
    }
    // String() usa a representacao decimal mais curta que reconstroi o
    // numero, sem arredondar. Expoentes (1e-7) sao recusados pelo padrao.
    texto = String(valor);
  } else {
    throw new Error(`Valor monetario invalido em ${campo}: informe texto ou numero.`);
  }

  const partes = DECIMAL_VALIDO.exec(texto);
  if (!partes) {
    throw new Error(
      `Valor monetario invalido em ${campo}: use no maximo duas casas decimais ` +
        'com "." ou "," (ex.: 49.90).'
    );
  }

  const inteiros = BigInt(partes[1]);
  const decimais = (partes[3] ?? "").padEnd(2, "0");
  const centavos = inteiros * 100n + BigInt(decimais || "0");

  if (centavos > LIMITE_SEGURO) {
    throw new Error(`Valor monetario invalido em ${campo}: excede o limite permitido.`);
  }

  return Number(centavos);
}

// Formata centavos inteiros como decimal com duas casas, para logs e payloads
// externos. Nao e usado para interpretar entrada.
export function decimalDeCentavos(centavos, campo = "valor") {
  if (!Number.isSafeInteger(centavos) || centavos < 0) {
    throw new Error(`Valor em centavos invalido em ${campo}: use inteiro nao negativo.`);
  }
  const inteiros = Math.floor(centavos / 100);
  const resto = String(centavos % 100).padStart(2, "0");
  return `${inteiros}.${resto}`;
}
