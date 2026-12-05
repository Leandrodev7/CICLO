import threading


# Repositórios em memória compartilham um único lock reentrante. Isso mantém
# a paridade com o PostgreSQL: operações de produto, estoque, veículo e
# referência são serializadas como se estivessem na mesma transação.
LOCK_MEMORIA = threading.RLock()
