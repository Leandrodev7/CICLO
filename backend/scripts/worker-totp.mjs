const segredo = "JBSWY3DPEHPK3PXP";
const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let bits = 0;
let valor = 0;
const saida = [];
for (const caractere of segredo) {
  valor = (valor << 5) | alfabeto.indexOf(caractere);
  bits += 5;
  if (bits >= 8) {
    bits -= 8;
    saida.push((valor >>> bits) & 0xff);
  }
}
const chave = Uint8Array.from(saida);
const dados = new Uint8Array(8);
new DataView(dados.buffer).setBigUint64(0, BigInt(Math.floor(Date.now() / 30000)));
const importada = await crypto.subtle.importKey("raw", chave, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
const digest = new Uint8Array(await crypto.subtle.sign("HMAC", importada, dados));
const offset = digest[digest.length - 1] & 0x0f;
const codigo = (
  ((digest[offset] & 0x7f) << 24) |
  (digest[offset + 1] << 16) |
  (digest[offset + 2] << 8) |
  digest[offset + 3]
) % 1_000_000;
console.log(String(codigo).padStart(6, "0"));
