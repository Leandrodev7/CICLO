// Documento (CPF/CNPJ) — normalizacao, formatacao e mascaramento.
//
// O tipo e decidido apenas pelo tamanho em digitos: 11 = CPF, 14 = CNPJ.
// Nao ha validacao de digitos verificadores aqui porque o produto aceita
// documentos ficticios (a base de exemplo usa "000.000.000-00"); o objetivo e
// nunca aplicar a mascara de CPF a um CNPJ (ou vice-versa).

export function somenteDigitos(valor) {
  return String(valor ?? "").replace(/\D/g, "");
}

export function tipoDocumento(valor) {
  const digitos = somenteDigitos(valor);
  if (digitos.length === 11) return "cpf";
  if (digitos.length === 14) return "cnpj";
  return null;
}

// "12345678901" -> "123.456.789-01"
// "12345678000195" -> "12.345.678/0001-95"
// Qualquer outro tamanho -> null (nao inventa formato).
export function formatarDocumento(valor) {
  const digitos = somenteDigitos(valor);
  if (digitos.length === 11) {
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9)}`;
  }
  if (digitos.length === 14) {
    return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}`;
  }
  return null;
}

// Mascara para exibicao: preserva apenas os dois ultimos digitos, que bastam
// para conferencia sem expor o documento completo. A mascara segue o formato
// do tipo (CPF ou CNPJ), conforme o tamanho.
// CPF  -> "***.***.***-01"
// CNPJ -> "**.***.***/****-95"
// Tamanho invalido -> null (nunca devolve o valor cru).
export function mascararDocumento(valor) {
  const digitos = somenteDigitos(valor);
  if (digitos.length === 11) return `***.***.***-${digitos.slice(9)}`;
  if (digitos.length === 14) return `**.***.***/****-${digitos.slice(12)}`;
  return null;
}
