// Configuracao de TLS para o PostgreSQL.
//
// Em producao a identidade do servidor precisa ser validada por completo
// (certificado + hostname). O driver `pg` historicamente trata
// require/prefer/verify-ca como verify-full, mas esse comportamento depende da
// versao do `pg-connection-string` e pode mudar. Por isso a aplicacao exige o
// modo explicito `sslmode=verify-full` e passa o objeto `ssl` diretamente,
// sem depender da interpretacao implicita do driver.

const PROTOCOLOS_POSTGRES = new Set(["postgres:", "postgresql:"]);
const MODOS_SSL_ACEITOS = new Set(["verify-full"]);

// Parametros que poderiam alterar/rebaixar a verificacao de TLS se ficassem na
// connection string. Em producao eles sao removidos e o `ssl` e definido
// exclusivamente pelo objeto retornado aqui.
const PARAMETROS_SSL = [
  "sslmode",
  "ssl",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "uselibpqcompat",
];

export function exigirSslVerificado(databaseUrl, ambiente) {
  if (ambiente !== "production") return null;

  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error(
      "DATABASE_URL invalida: em producao informe uma URL PostgreSQL valida."
    );
  }

  if (!PROTOCOLOS_POSTGRES.has(url.protocol)) {
    throw new Error(
      "DATABASE_URL de producao deve usar o protocolo postgres ou postgresql."
    );
  }

  const modos = url.searchParams.getAll("sslmode");
  if (modos.length === 0) {
    throw new Error(
      "Em producao, DATABASE_URL deve incluir sslmode=verify-full para validar " +
        "o certificado e o host do PostgreSQL."
    );
  }
  if (modos.length > 1) {
    throw new Error("DATABASE_URL nao pode repetir o parametro sslmode.");
  }
  if (!MODOS_SSL_ACEITOS.has(modos[0])) {
    throw new Error(
      `sslmode "${modos[0]}" nao e aceito em producao. Use sslmode=verify-full ` +
        "(validacao de certificado e hostname)."
    );
  }

  return Object.freeze({ rejectUnauthorized: true });
}

// Monta as opcoes do Pool/Client. Em producao remove os parametros de SSL da
// URL e injeta ssl estrito; fora de producao mantem a URL intacta (o cluster
// local de testes nao usa TLS).
//
// A rejeicao de sslmode inseguro acontece em validarConfiguracao(), que aborta
// a inicializacao. Aqui o objetivo e defender em profundidade: mesmo que a URL
// traga disable/prefer/require (ou `ssl=no-verify`), o driver nunca recebe uma
// configuracao que desligue a verificacao do certificado.
export function montarConfiguracaoBanco(databaseUrl, ambiente) {
  if (ambiente !== "production") {
    return { connectionString: databaseUrl };
  }

  const ssl = Object.freeze({ rejectUnauthorized: true });
  try {
    const url = new URL(databaseUrl);
    for (const parametro of PARAMETROS_SSL) {
      url.searchParams.delete(parametro);
    }
    return { connectionString: url.toString(), ssl };
  } catch {
    // URL invalida: validarConfiguracao() impede a inicializacao. Ainda assim
    // o driver recebe verificacao estrita, nunca um modo inseguro.
    return { connectionString: databaseUrl, ssl };
  }
}
