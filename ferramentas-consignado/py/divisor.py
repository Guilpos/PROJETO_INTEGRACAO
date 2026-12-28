"""Divisor de arquivos (origem: divisor_arquivos.py)."""
import re
from datetime import datetime
import pandas as pd
from comum import ErroUsuario, exigir_colunas, ler_csv

COLUNAS_INSS = ['NR. OPER.', 'CPF', 'CLIENTE', 'VLR.PARC', 'EMPREGADOR',
                'PROPOSTA', 'MATRICULA/BENEFÍCIO', 'PRAZO']


def linhas_excel(mascara):
    """Número da linha como aparece no Excel (cabeçalho = linha 1)."""
    numeros = [i + 2 for i, v in enumerate(mascara) if v]
    texto = ', '.join(map(str, numeros[:20]))
    return texto + (f' e mais {len(numeros) - 20}' if len(numeros) > 20 else '')


def nome_base(texto):
    """Nome digitado na tela, sem extensão e sem caracteres que o Windows não aceita."""
    nome = re.sub(r'\.(xlsx|xls|csv)$', '', str(texto or '').strip(), flags=re.IGNORECASE)
    nome = re.sub(r'[\\/:*?"<>|\x00-\x1f]', '-', nome).strip(' .')
    if not nome.strip('-_ .'):
        raise ErroUsuario('Informe o nome dos arquivos gerados.')
    return nome


def executar(entradas, opcoes, saida, avisar):
    caminho = entradas['arquivo'][0]
    base = nome_base(opcoes.get('nome'))
    partes = int(opcoes.get('partes') or 38)
    if partes < 1:
        raise ErroUsuario('A quantidade de partes precisa ser 1 ou mais.')

    df = ler_csv(caminho) if caminho.lower().endswith('.csv') else pd.read_excel(caminho)
    print(f'{len(df)} linhas lidas.')

    if opcoes.get('inss') == 'sim' or list(df.columns) == COLUNAS_INSS:
        exigir_colunas(df, ['VLR.PARC'], 'no arquivo de INSS')
        limpo = df.apply(lambda col: col.astype(str).str.strip().replace({'': None, 'nan': None}))
        zerada = limpo['VLR.PARC'].isna() | (pd.to_numeric(limpo['VLR.PARC'], errors='coerce') == 0)
        if zerada.any():
            avisar(f"VLR.PARC zerado ou vazio nas linhas: {linhas_excel(zerada)}.")
        vazias = [f"{c} (linhas {linhas_excel(limpo[c].isna())})" for c in limpo.columns if limpo[c].isna().any()]
        if vazias:
            raise ErroUsuario('Arquivo de INSS com células vazias; nada foi dividido. Preencha: ' + '; '.join(vazias) + '.')

    if len(df) < partes:
        raise ErroUsuario(f'O arquivo tem {len(df)} linhas, menos que as {partes} partes pedidas. Diminua a quantidade de partes.')

    # Mesma regra do script: partes iguais e a sobra fica na última.
    por_parte = len(df) // partes
    carimbo = datetime.now().strftime('%m-%Y')
    for i in range(partes):
        inicio = i * por_parte
        parte = df[inicio:] if i == partes - 1 else df[inicio:inicio + por_parte]
        nome = f'{base}_{carimbo}_{str(i + 1).zfill(2)}.xlsx'
        parte.to_excel(f'{saida}/{nome}', index=False)
        print(f'{nome}: {len(parte)} casos')
    return {'Linhas lidas': len(df), 'Arquivos gerados': partes,
            'Casos por arquivo': por_parte, 'Casos no último': len(parte)}
