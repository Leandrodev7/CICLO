# Catálogo de demonstração

O catálogo local contém 50 peças comuns para testar busca, consulta de saldo e
movimentações. Os produtos usam SKUs reservados no formato `DEMO-ME26-NNNN`,
descrição identificando a demonstração, sem código de barras, categoria, marca,
fabricante ou compatibilidade de veículo inventados.

Cada peça recebe um inventário inicial de 10 unidades. A carga registra essa
quantidade como a primeira movimentação `inventario`, com chave idempotente e
usuário administrador para auditoria. As saídas continuam usando o endpoint e
as validações normais de saldo do sistema.

## Carregar

No PowerShell, a partir da raiz do projeto:

```powershell
.\backend\seed_catalogo_demo_local.ps1
```

O script fixa a conexão em `127.0.0.1:55432`, banco
`macchina_engine_teste` e role `macchina_teste`, usando o `pgpass.conf` do
perfil local. O carregador valida novamente a identidade da conexão antes de
escrever. Ele cria somente SKUs do espaço reservado; não atualiza nem exclui
produtos existentes. Se encontrar colisão ou estado inconsistente, cancela a
transação em vez de alterar dados.

Execuções repetidas reconhecem os mesmos SKUs e as chaves dos inventários
iniciais, sem duplicá-los ou redefinir saldos que já tenham sido movimentados.
