"""Peças usadas por todas as ferramentas."""
import pandas as pd


class ErroUsuario(Exception):
    """Problema no arquivo ou nas opções; a mensagem aparece na tela."""


def exigir_colunas(df, colunas, onde):
    faltando = [c for c in colunas if c not in df.columns]
    if faltando:
        raise ErroUsuario(
            f"Faltam colunas em {onde}: {', '.join(faltando)}. "
            f"Colunas encontradas: {', '.join(map(str, df.columns))}.")


def ler_csv(caminho, **opcoes):
    try:
        return pd.read_csv(caminho, sep=';', encoding='utf-8', dtype=str, **opcoes)
    except UnicodeDecodeError:
        return pd.read_csv(caminho, sep=';', encoding='latin1', dtype=str, **opcoes)
