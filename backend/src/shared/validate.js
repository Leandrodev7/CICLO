import { erroValidacao } from "./errors.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function objeto(valor) {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) {
    throw erroValidacao("Envie um objeto JSON valido.", { corpo: "objeto" });
  }
  return valor;
}

export function texto(valor, campo, { min = 1, max = 255, padrao } = {}) {
  if ((valor === undefined || valor === null || valor === "") && padrao !== undefined) {
    return padrao;
  }
  if (typeof valor !== "string") {
    throw erroValidacao("Campo invalido.", { [campo]: "texto" });
  }
  const limpo = valor.trim();
  if (limpo.length < min) {
    throw erroValidacao("Campo invalido.", { [campo]: `minimo ${min}` });
  }
  if (limpo.length > max) {
    throw erroValidacao("Campo invalido.", { [campo]: `maximo ${max}` });
  }
  return limpo;
}

export function email(valor, campo = "email") {
  const limpo = texto(valor, campo, { max: 254 }).toLowerCase();
  if (!EMAIL.test(limpo)) {
    throw erroValidacao("E-mail invalido.", { [campo]: "formato" });
  }
  return limpo;
}

export function uuid(valor, campo = "id") {
  const limpo = typeof valor === "string" ? valor.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(limpo)) {
    throw erroValidacao("Identificador invalido.", { [campo]: "uuid" });
  }
  return limpo;
}

export function inteiroPositivo(valor, campo) {
  const numero = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isSafeInteger(numero) || numero <= 0) {
    throw erroValidacao("Campo invalido.", { [campo]: "inteiro positivo" });
  }
  return numero;
}

export function enumerado(valor, campo, opcoes) {
  if (!opcoes.includes(valor)) {
    throw erroValidacao("Campo invalido.", { [campo]: opcoes.join("|") });
  }
  return valor;
}

export function booleano(valor, campo) {
  if (typeof valor !== "boolean") {
    throw erroValidacao("Campo invalido.", { [campo]: "booleano" });
  }
  return valor;
}

export function senha(valor) {
  if (typeof valor !== "string" || valor.length < 12 || valor.length > 128) {
    throw erroValidacao("Senha invalida.", {
      senha: "entre 12 e 128 caracteres",
    });
  }
  if (!/[a-zA-Z]/.test(valor) || !/\d/.test(valor)) {
    throw erroValidacao("Senha invalida.", {
      senha: "use letras e numeros",
    });
  }
  return valor;
}

export function limitarTexto(valor, max) {
  if (valor === null || valor === undefined) return null;
  const limpo = String(valor).trim();
  return limpo === "" ? null : limpo.slice(0, max);
}
