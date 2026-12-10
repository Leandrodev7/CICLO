import argparse
from getpass import getpass

from app.repositories.identidade_repository import RepositorioIdentidade
from app.schemas.identidade import CriarAdministradorRequest
from app.services.seguranca import hash_senha


def _senha_informada(login: str) -> str:
    senha = getpass("Senha: ")
    confirmacao = getpass("Repita a senha: ")
    if senha != confirmacao:
        raise ValueError("As senhas informadas não coincidem.")
    CriarAdministradorRequest(login=login, senha=senha)
    return senha


def criar_administrador(
    repositorio: RepositorioIdentidade, login: str
) -> bool:
    if any(
        usuario["papel"] == "administrador"
        for usuario in repositorio.listar_usuarios()
    ):
        print("Já existe um administrador. Use 'recuperar-admin'.")
        return False

    if repositorio.buscar_usuario_por_login(login) is not None:
        print("Esse login já está em uso.")
        return False

    try:
        senha = _senha_informada(login)
    except ValueError as erro:
        print(f"Senha rejeitada: {erro}")
        return False

    repositorio.criar_usuario(login, hash_senha(senha), "administrador")
    print(f"Administrador '{login}' criado.")
    return True


def recuperar_administrativo(
    repositorio: RepositorioIdentidade, login: str
) -> bool:
    usuario = repositorio.buscar_usuario_por_login(login)
    if usuario is None or usuario["papel"] != "administrador":
        print("Administrador não encontrado.")
        return False

    try:
        senha = _senha_informada(login)
    except ValueError as erro:
        print(f"Senha rejeitada: {erro}")
        return False

    repositorio.definir_senha(usuario["id"], hash_senha(senha))
    repositorio.definir_ativo(usuario["id"], True)
    repositorio.revogar_sessoes_usuario(usuario["id"])
    print(f"Acesso administrativo de '{login}' recuperado.")
    return True


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli",
        description="Administração local de identidade do MACCHINA ENGINE.",
    )
    subcomandos = parser.add_subparsers(dest="comando", required=True)

    criar = subcomandos.add_parser("criar-admin")
    criar.add_argument("--login", required=True)

    recuperar = subcomandos.add_parser("recuperar-admin")
    recuperar.add_argument("--login", required=True)

    argumentos = parser.parse_args(argv)

    from app.db.session import criar_sessao
    from app.repositories.identidade_sql import RepositorioIdentidadeSQL

    repositorio = RepositorioIdentidadeSQL(criar_sessao())
    try:
        if argumentos.comando == "criar-admin":
            return 0 if criar_administrador(repositorio, argumentos.login) else 1
        return 0 if recuperar_administrativo(repositorio, argumentos.login) else 1
    finally:
        repositorio.fechar()


if __name__ == "__main__":
    raise SystemExit(main())
