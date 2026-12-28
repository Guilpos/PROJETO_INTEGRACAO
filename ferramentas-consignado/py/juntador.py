"""Juntador de arquivos (origem: Juntador.py)."""
import os
import pandas as pd
from comum import ErroUsuario, ler_csv

LIMITE_EXCEL = 1000000


def executar(entradas, opcoes, saida, avisar):
    nome_final = (opcoes.get('nome') or '').strip() or 'ARQUIVOS JUNTADOS'
    if any(c in nome_final for c in '\\/:*?"<>|'):
        raise ErroUsuario('O nome do arquivo final não pode ter \\ / : * ? " < > |')

    dados, falhas, extensoes, ext_saida = [], 0, set(), ''
    for caminho in entradas['arquivos']:
        arquivo = os.path.basename(caminho)
        ext = os.path.splitext(arquivo)[1].lower()
        try:
            if ext in ('.xlsx', '.xls'):
                try:
                    df = pd.read_excel(caminho, sheet_name='ARQUIVO LANÇAMENTO', header=None, dtype=str)
                except Exception:
                    df = pd.read_excel(caminho, header=None, dtype=str)
                ext_saida = '.xlsx'
            elif ext == '.csv':
                df = ler_csv(caminho, header=None)
                ext_saida = '.csv'
            elif ext == '.txt':
                try:
                    df = pd.read_fwf(caminho, header=None, dtype=str, encoding='utf-8')
                except UnicodeDecodeError:
                    df = pd.read_fwf(caminho, header=None, dtype=str, encoding='latin1')
                ext_saida = '.txt'
            else:
                raise ValueError('formato não aceito')
            if ext_saida != '.txt':
                df['ARQUIVO_ORIGEM'] = arquivo
            dados.append(df)
            extensoes.add(ext_saida)
            print(f'Lido: {arquivo} ({len(df)} linhas)')
        except Exception as e:
            falhas += 1
            avisar(f'{arquivo} ficou de fora: {e}')

    if not dados:
        raise ErroUsuario('Nenhum arquivo pôde ser lido.')
    if len(extensoes) > 1:
        avisar(f'Há formatos misturados; o resultado sai em {ext_saida}, o formato do último arquivo lido.')

    completo = pd.concat(dados, ignore_index=True)
    total = len(completo)
    if total > LIMITE_EXCEL:
        for i in range(0, total, LIMITE_EXCEL):
            n = i // LIMITE_EXCEL + 1
            completo.iloc[i:i + LIMITE_EXCEL].to_excel(f'{saida}/{nome_final}_parte_{n}.xlsx', index=False)
            print(f'Parte {n} salva')
    elif ext_saida == '.xlsx':
        completo.to_excel(f'{saida}/{nome_final}.xlsx', index=False)
    else:
        completo.to_csv(f'{saida}/{nome_final}{ext_saida}', sep=';', index=False, encoding='utf-8-sig', decimal=',')
    return {'Arquivos juntados': len(dados), 'Arquivos com erro': falhas, 'Linhas no total': total}
