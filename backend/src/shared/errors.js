export class AppError extends Error {
  constructor(status, codigo, mensagem, campos = null) {
    super(mensagem);
    this.name = "AppError";
    this.status = status;
    this.codigo = codigo;
    this.campos = campos;
  }
}

export const erroValidacao = (mensagem, campos) =>
  new AppError(422, "validacao", mensagem, campos);

export const erroNaoAutenticado = (mensagem = "Autenticacao necessaria.") =>
  new AppError(401, "nao_autenticado", mensagem);

export const erroProibido = (mensagem = "Acesso negado.") =>
  new AppError(403, "proibido", mensagem);

export const erroNaoEncontrado = (mensagem = "Recurso nao encontrado.") =>
  new AppError(404, "nao_encontrado", mensagem);

export const erroConflito = (mensagem) =>
  new AppError(409, "conflito", mensagem);

export const erroRegra = (mensagem, codigo = "regra_violada") =>
  new AppError(409, codigo, mensagem);

// Erro de regra de negocio ao processar evento: nao deve ser reprocessado.
export class ErroNegocio extends Error {
  constructor(codigo, mensagem = codigo) {
    super(mensagem);
    this.name = "ErroNegocio";
    this.codigo = codigo;
  }
}

export function serializarErro(erro) {
  if (erro instanceof AppError) {
    const corpo = { erro: { codigo: erro.codigo, mensagem: erro.message } };
    if (erro.campos) corpo.erro.campos = erro.campos;
    return { status: erro.status, corpo };
  }
  return {
    status: 500,
    corpo: {
      erro: {
        codigo: "erro_interno",
        mensagem: "Nao foi possivel concluir a operacao.",
      },
    },
  };
}
