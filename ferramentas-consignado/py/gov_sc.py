"""Matrículas GOV SC (origem: GOV_SC.py).

As funções de atribuição são as do script. Única mudança de fluxo: quando uma
etapa não encontra nada, a próxima roda mesmo assim e o arquivo é sempre salvo.
"""
from datetime import datetime
from itertools import combinations
import numpy as np
import pandas as pd
from comum import ErroUsuario, exigir_colunas


def executar(entradas, opcoes, saida, avisar):
    caminho = entradas['arquivo'][0]
    abas = pd.ExcelFile(caminho).sheet_names
    faltando = [a for a in ('BASE', 'CAPITAL', 'CLICK') if a not in abas]
    if faltando:
        raise ErroUsuario(f"Faltam abas na planilha: {', '.join(faltando)}. Abas encontradas: {', '.join(abas)}.")

    base = pd.read_excel(caminho, sheet_name='BASE')
    capital = pd.read_excel(caminho, sheet_name='CAPITAL', dtype={'matrícula': str})
    click = pd.read_excel(caminho, sheet_name='CLICK', dtype={'matrícula': str})
    for nome, df in (('BASE', base), ('CAPITAL', capital), ('CLICK', click)):
        df.rename(columns={'cpf': 'CPF'}, inplace=True)
        exigir_colunas(df, ['CPF', 'PARCELA BASE'] if nome == 'BASE' else
                       ['CPF', 'matrícula', 'parcela 100', 'parcela 70', 'parcela 30'], f'na aba {nome}')
        df['CPF'] = df['CPF'].astype(str).str.strip()

    maior = base['CPF'].value_counts().max() if len(base) else 0
    if maior > 18:
        avisar(f'Há CPF com {maior} parcelas na BASE. O teste de combinações pode demorar muito.')

    base['CONT.SE CAPITAL'] = base['CPF'].map(capital['CPF'].value_counts()).fillna(0).astype(int)
    base['CONT.SE CLICK'] = base['CPF'].map(click['CPF'].value_counts()).fillna(0).astype(int)

    hoje = datetime.now()
    destino = f'{saida}/MATRÍCULAS ENCONTRADAS DE GOV SC - {hoje.month:02d}-{hoje.year}.xlsx'
    final = busca_direta(base, capital, click, destino)

    resumo = {'Linhas na BASE': len(final)}
    for metodo, n in final['METODO'].replace('', 'SEM MATRÍCULA').value_counts().items():
        resumo[metodo] = int(n)
    return resumo


def busca_direta(arq_matricula_base, arq_matricula_capital, arq_matricula_click, arquivo_saida):
    # 1. Crie a máscara na base
    mask_capital = (arq_matricula_base['CONT.SE CAPITAL'] == 1) & (arq_matricula_base['CONT.SE CLICK'] == 0)

    # 2. Crie o dicionário de mapeamento: CPF -> matrícula (vindo do outro DF)
    cpf_para_matricula = arq_matricula_capital.set_index('CPF')['matrícula'].to_dict()

    # 3. Aplique somente nas linhas da máscara
    arq_matricula_base.loc[mask_capital, 'MATRÍCULA CAPITAL'] = (
        arq_matricula_base.loc[mask_capital, 'CPF'].map(cpf_para_matricula)
    )

    # 1. Crie a máscara na base
    mask_click = (arq_matricula_base['CONT.SE CLICK'] == 1) & (arq_matricula_base['CONT.SE CAPITAL'] == 0)

    # 2. Crie o dicionário de mapeamento: CPF -> matrícula (vindo do outro DF)
    cpf_para_matricula_click = arq_matricula_click.set_index('CPF')['matrícula'].to_dict()

    # 3. Aplique somente nas linhas da máscara
    arq_matricula_base.loc[mask_click, 'MATRÍCULA CLICK'] = (
        arq_matricula_base.loc[mask_click, 'CPF'].map(cpf_para_matricula_click)
    )

    arq_matricula_base['METODO'] = ''

    # 4. Aplique nas linhas de máscara "BUSCA DIRETA"
    arq_matricula_base.loc[mask_capital, 'METODO'] = "ATRIBUIÇÃO DIRETA CAPITAL"
    arq_matricula_base.loc[mask_click, 'METODO'] = "ATRIBUIÇÃO DIRETA CLICK"

    # print(arq_matricula_base)
    return busca_por_parcela(arq_matricula_base, arq_matricula_capital, arq_matricula_click, arquivo_saida)


def busca_por_parcela(base, capital, click, arquivo_saida):
    df_base = base.copy()
    df_capital = capital.copy()
    df_click = click.copy()

    # Concatena CPF com parcela na base
    base_concat = df_base['CPF'].astype(str) + df_base['PARCELA BASE'].astype(str)
    df_base['CONCAT'] = base_concat

    # Concatena CPF com parcela na capital
    capital_concat = df_capital['CPF'].astype(str) + df_capital['parcela 100'].astype(str)
    df_capital['CONCAT'] = capital_concat

    # Concatena CPF com parcela na capital 70
    capital_concat_70 = df_capital['CPF'].astype(str) + df_capital['parcela 70'].astype(str)
    df_capital['CONCAT 70'] = capital_concat_70

    # Concatena CPF com parcela na capital 30
    capital_concat_30 = df_capital['CPF'].astype(str) + df_capital['parcela 30'].astype(str)
    df_capital['CONCAT 30'] = capital_concat_30

    # Concatena CPF com parcela na click
    click_concat = df_click['CPF'].astype(str) + df_click['parcela 100'].astype(str)
    df_click['CONCAT'] = click_concat

    # Concatena CPF com parcela na click 70
    click_concat_70 = df_click['CPF'].astype(str) + df_click['parcela 70'].astype(str)
    df_click['CONCAT 70'] = click_concat_70

    # Concatena CPF com parcela na click 30
    click_concat_30 = df_click['CPF'].astype(str) + df_click['parcela 30'].astype(str)
    df_click['CONCAT 30'] = click_concat_30


    # =======================================================================
    #                             CRIA DICIONÁRIOS
    # =======================================================================

    # Cria os dicionários de mapeamento por CONCAT
    mapa_capital = df_capital.set_index('CONCAT')['matrícula'].to_dict()
    mapa_click = df_click.set_index('CONCAT')['matrícula'].to_dict()

    # Cria os dicionários de mapeamento por CONCAT 70
    mapa_capital_70 = df_capital.set_index('CONCAT 70')['matrícula'].to_dict()
    mapa_click_70 = df_click.set_index('CONCAT 70')['matrícula'].to_dict()

    # Cria os dicionários de mapeamento por CONCAT 30
    mapa_capital_30 = df_capital.set_index('CONCAT 30')['matrícula'].to_dict()
    mapa_click_30 = df_click.set_index('CONCAT 30')['matrícula'].to_dict()

    # =======================================================================
    #                               MAPEAMENTO
    # =======================================================================

    # Preenche apenas onde MATRÍCULA CAPITAL está vazia
    mask_vazia = df_base['MATRÍCULA CAPITAL'].isna() | (df_base['MATRÍCULA CAPITAL'] == '')

    # Tenta preencher da aba CAPITAL
    df_base.loc[mask_vazia, 'MATRÍCULA CAPITAL'] = (
        df_base.loc[mask_vazia, 'CONCAT'].map(mapa_capital)
    )

    # Mascara para os casos de CAPITAL 70
    mask_vazia_capital_70 = df_base['MATRÍCULA CAPITAL'].isna() | (df_base['MATRÍCULA CAPITAL'] == '')

    # Tenta preencher da aba CAPITAL com 70 por cento
    df_base.loc[mask_vazia_capital_70, 'MATRÍCULA CAPITAL'] = (
        df_base.loc[mask_vazia_capital_70, 'CONCAT'].map(mapa_capital_70)
    )

    # Mascara para os casos de capital 30
    mask_vazia_capital_30 = df_base['MATRÍCULA CAPITAL'].isna() | (df_base['MATRÍCULA CAPITAL'] == '')

    # Tenta preencher da aba CAPITAL com 30 por cento
    df_base.loc[mask_vazia_capital_30, 'MATRÍCULA CAPITAL'] = (
        df_base.loc[mask_vazia_capital_30, 'CONCAT'].map(mapa_capital_30)
    )

    # Atualiza a máscara (ainda vazios)
    mask_ainda_vazia = df_base['MATRÍCULA CLICK'].isna() | (df_base['MATRÍCULA CLICK'] == '')

    # Tenta preencher da aba CAPITAL
    df_base.loc[mask_ainda_vazia, 'MATRÍCULA CLICK'] = (
        df_base.loc[mask_ainda_vazia, 'CONCAT'].map(mapa_click)
    )

    # Mascara para os casos de click 70
    # Atualiza a máscara (ainda vazios)
    mask_ainda_vazia_70 = df_base['MATRÍCULA CLICK'].isna() | (df_base['MATRÍCULA CLICK'] == '')

    # Tenta preencher da aba CLICK com 70 por cento
    df_base.loc[mask_ainda_vazia_70, 'MATRÍCULA CLICK'] = (
        df_base.loc[mask_ainda_vazia_70, 'CONCAT'].map(mapa_click_70)
    )

    # Mascara para os casos de click 30
    # Atualiza a máscara (ainda vazios)
    mask_ainda_vazia_30 = df_base['MATRÍCULA CLICK'].isna() | (df_base['MATRÍCULA CLICK'] == '')

    # Tenta preencher da aba CLICK com 30 por cento
    df_base.loc[mask_ainda_vazia_30, 'MATRÍCULA CLICK'] = (
        df_base.loc[mask_ainda_vazia_30, 'CONCAT'].map(mapa_click_30)
    )

    # (Opcional) Preenche vazio com ''
    df_base['MATRÍCULA CAPITAL'] = df_base['MATRÍCULA CAPITAL'].fillna('')

    # (Opcional) Preenche vazio com ''
    df_base['MATRÍCULA CLICK'] = df_base['MATRÍCULA CLICK'].fillna('')

    # print(df_base[['PARCELA BASE', 'MATRÍCULA CAPITAL', 'MATRÍCULA CLICK', 'CONCAT']])

    # ===========================================================================
    #                       COLOCA O METODO UTILIZADO
    # ===========================================================================
    mask_metodo_vazio = (df_base['METODO'] == '') & ((df_base['MATRÍCULA CAPITAL'] != '') | (df_base['MATRÍCULA CLICK'] != ''))

    df_base.loc[mask_metodo_vazio, 'METODO'] = 'ATRIBUIDO CONCAT'

    return atribuir_por_combinacao_de_soma_exata(df_base, df_capital, df_click, arquivo_saida)


def calcular_saldos_restantes(base, capital, click):
    """
    Calcula o saldo restante para cada matrícula em CAPITAL e CLICK,
    subtraindo o valor já atribuído na BASE do valor total (parcela 100).
    """
    print("Calculando saldos remanescentes das matrículas...")

    df_base = base.copy()
    df_capital_original = capital.copy()
    df_click_original = click.copy()

    # Isola as linhas da BASE que já tiveram uma matrícula atribuída
    base_com_capital = df_base[df_base['MATRÍCULA CAPITAL'].notna() & (df_base['MATRÍCULA CAPITAL'] != '')]
    base_com_click = df_base[df_base['MATRÍCULA CLICK'].notna() & (df_base['MATRÍCULA CLICK'] != '')]

    # Calcula o total já usado para cada matrícula
    uso_capital = base_com_capital.groupby('MATRÍCULA CAPITAL')['PARCELA BASE'].sum().reset_index().rename(
        columns={'MATRÍCULA CAPITAL': 'matrícula', 'PARCELA BASE': 'Valor_Ja_Usado'})
    uso_click = base_com_click.groupby('MATRÍCULA CLICK')['PARCELA BASE'].sum().reset_index().rename(
        columns={'MATRÍCULA CLICK': 'matrícula', 'PARCELA BASE': 'Valor_Ja_Usado'})

    # Junta o valor usado de volta aos dataframes originais
    capital_com_uso = pd.merge(df_capital_original, uso_capital, on='matrícula', how='left')
    print(f'Colunas de capital_com_uso: {capital_com_uso.columns}')
    click_com_uso = pd.merge(df_click_original, uso_click, on='matrícula', how='left')

    # Preenche com 0 o valor usado para matrículas que ainda não foram utilizadas
    capital_com_uso['Valor_Ja_Usado'] = capital_com_uso['Valor_Ja_Usado'].fillna(0)
    click_com_uso['Valor_Ja_Usado'] = click_com_uso['Valor_Ja_Usado'].fillna(0)

    # Calcula o SALDO REMANESCENTE
    capital_com_uso['Saldo_Remanescente'] = (capital_com_uso['parcela 100'] - capital_com_uso['Valor_Ja_Usado']).round(
        2)
    click_com_uso['Saldo_Remanescente'] = (click_com_uso['parcela 100'] - click_com_uso['Valor_Ja_Usado']).round(2)

    print("Cálculo de saldos finalizado.")

    # Retorna os dataframes de CAPITAL e CLICK com a nova coluna de saldo
    return capital_com_uso, click_com_uso


# Daremos um novo nome para ficar claro que ela usa o saldo
def atribuir_por_combinacao_de_soma_exata(base, capital, click, arquivo_saida):
    """
    Versão modificada que usa o 'Saldo_Remanescente' como alvo,
    em vez do valor estático da 'parcela 100'.
    """
    print("Iniciando atribuição por combinação de soma exata (usando saldo remanescente)...")

    df_base = base.copy()
    capital_com_saldo, click_com_saldo = calcular_saldos_restantes(df_base, capital, click)
    df_capital = capital.copy()
    df_click = click.copy()

    # --- ALTERAÇÃO PRINCIPAL AQUI ---
    # Prepara as fontes de dados usando a coluna 'Saldo_Remanescente'

    df_capital_alvo = capital_com_saldo[['CPF', 'matrícula', 'Saldo_Remanescente']].copy()
    df_capital_alvo.rename(columns={'Saldo_Remanescente': 'Valor_Target'}, inplace=True)
    df_capital_alvo['Fonte'] = 'Capital'

    df_click_alvo = click_com_saldo[['CPF', 'matrícula', 'Saldo_Remanescente']].copy()
    df_click_alvo.rename(columns={'Saldo_Remanescente': 'Valor_Target'}, inplace=True)
    df_click_alvo['Fonte'] = 'Click'

    # O resto da função continua exatamente igual à anterior...
    df_fontes = pd.concat([df_capital_alvo, df_click_alvo], ignore_index=True)
    df_fontes.dropna(subset=['Valor_Target'], inplace=True)
    # Permite saldos maiores que zero
    df_fontes = df_fontes[df_fontes['Valor_Target'] > 0.001]

    filtro_vazias = (df_base['MATRÍCULA CAPITAL'].fillna('') == '') & (df_base['MATRÍCULA CLICK'].fillna('') == '')
    if not filtro_vazias.any():
        print("Nenhuma linha com matrículas vazias para processar.")
        return atribuir_por_combinacao_soma_proxima(df_base, df_capital, df_click, arquivo_saida)

    base_agrupada = df_base[filtro_vazias].groupby('CPF').apply(
        lambda x: list(zip(x['PARCELA BASE'], x.index))
    ).reset_index(name='Parcelas_Base')

    matches_encontrados = []

    # 3. LOOP PRINCIPAL - ITERA SOBRE CADA CPF QUE TEM PARCELAS VAZIAS
    for _, row in base_agrupada.iterrows():
        cpf_atual = row['CPF']
        parcelas_disponiveis = row['Parcelas_Base']

        alvos_disponiveis = df_fontes[df_fontes['CPF'] == cpf_atual].to_dict('records')

        houve_match_nesta_rodada = True
        while houve_match_nesta_rodada and parcelas_disponiveis and alvos_disponiveis:
            houve_match_nesta_rodada = False

            for tamanho_combinacao in range(2, len(parcelas_disponiveis) + 1):
                if houve_match_nesta_rodada: break

                for combo in combinations(parcelas_disponiveis, tamanho_combinacao):
                    soma_combo = sum(p[0] for p in combo)

                    for alvo in alvos_disponiveis:
                        if np.isclose(soma_combo, alvo['Valor_Target']):
                            indices_do_match = [p[1] for p in combo]
                            print(
                                f"MATCH! CPF {cpf_atual}: {len(indices_do_match)} parcelas somando {soma_combo:.2f} bateram com a matrícula {alvo['matrícula']} da fonte {alvo['Fonte']}.")

                            matches_encontrados.append({
                                'indices': indices_do_match,
                                'matricula': alvo['matrícula'],
                                'fonte': alvo['Fonte']
                            })

                            parcelas_disponiveis = [p for p in parcelas_disponiveis if p not in combo]
                            alvos_disponiveis.remove(alvo)

                            houve_match_nesta_rodada = True
                            break

                    if houve_match_nesta_rodada: break

    # 4. ATUALIZAÇÃO FINAL DO DATAFRAME BASE
    if not matches_encontrados:
        print("Nenhuma combinação de soma exata foi encontrada.")
        return atribuir_por_combinacao_soma_proxima(df_base, df_capital, df_click, arquivo_saida)

    print(f"\nForam encontradas {len(matches_encontrados)} combinações. Atualizando a base de dados...")
    for match in matches_encontrados:
        indices = match['indices']
        matricula = match['matricula']
        fonte = match['fonte']

        coluna_alvo = f"MATRÍCULA {fonte.upper()}"
        df_base.loc[indices, coluna_alvo] = matricula
        df_base.loc[indices, 'METODO'] = 'COMBINACAO SOMA EXATA'

    return atribuir_por_combinacao_soma_proxima(df_base, df_capital, df_click, arquivo_saida)


def atribuir_por_combinacao_soma_proxima(base, capital, click, arquivo_saida):
    """
    Versão modificada que usa o 'Saldo_Remanescente' como alvo para encontrar a
    combinação de parcelas com a soma MAIS PRÓXIMA.
    """
    print("Iniciando estratégia final com saldo: Atribuição por combinação de soma mais próxima...")

    # 1. PREPARAÇÃO
    df_base = base.copy()
    capital_com_saldo, click_com_saldo = calcular_saldos_restantes(df_base, capital, click)
    df_capital = capital.copy()
    df_click = click.copy()

    df_capital_alvo = capital_com_saldo[['CPF', 'matrícula', 'Saldo_Remanescente']].copy().rename(
        columns={'Saldo_Remanescente': 'Valor_Target'})
    df_capital_alvo['Fonte'] = 'Capital'
    df_click_alvo = click_com_saldo[['CPF', 'matrícula', 'Saldo_Remanescente']].copy().rename(
        columns={'Saldo_Remanescente': 'Valor_Target'})
    df_click_alvo['Fonte'] = 'Click'

    df_fontes = pd.concat([df_capital_alvo, df_click_alvo], ignore_index=True)
    df_fontes.dropna(subset=['Valor_Target'], inplace=True)
    # df_fontes = df_fontes[df_fontes['Valor_Target'] > 0.001]
    df_fontes = df_fontes[df_fontes['Valor_Target'] > 0.001]

    # 2. AGRUPAR PARCELAS (Sem alterações)
    filtro_vazias = (df_base['MATRÍCULA CAPITAL'].fillna('') == '') & (df_base['MATRÍCULA CLICK'].fillna('') == '')
    if not filtro_vazias.any():
        print("Nenhuma linha com matrículas vazias para processar.")
        return atribuir_por_valor_individual_proximo(df_base, df_capital, df_click, arquivo_saida)

    base_agrupada = df_base[filtro_vazias].groupby('CPF').apply(
        lambda x: list(zip(x['PARCELA BASE'], x.index))
    ).reset_index(name='Parcelas_Base')

    matches_encontrados_geral = []

    # 3. LOOP PRINCIPAL
    for _, row in base_agrupada.iterrows():
        cpf_atual = row['CPF']
        parcelas_disponiveis = row['Parcelas_Base']
        alvos_disponiveis = df_fontes[df_fontes['CPF'] == cpf_atual].to_dict('records')

        while True:
            if not parcelas_disponiveis or not alvos_disponiveis:
                break

            melhor_match_rodada = {'diferenca': np.inf, 'indices': None, 'matricula': None, 'fonte': None,
                                   'combo': None, 'alvo': None}

            for tamanho_combinacao in range(1, len(parcelas_disponiveis) + 1):
                for combo in combinations(parcelas_disponiveis, tamanho_combinacao):
                    soma_combo = round(sum(p[0] for p in combo), 2)

                    for alvo in alvos_disponiveis:
                        valor_alvo = alvo['Valor_Target']

                        # <<< NOVA VALIDAÇÃO APLICADA AQUI >>>
                        # A soma da combinação não pode ser maior que o saldo do alvo.
                        # Adicionamos uma pequena tolerância (0.001) para segurança com floats.
                        if soma_combo <= valor_alvo + 0.001:

                            # A diferença agora é calculada sem o valor absoluto, pois já garantimos que não será negativa.
                            diferenca_atual = valor_alvo - soma_combo

                            # Compara com o melhor match válido encontrado até agora.
                            if diferenca_atual < melhor_match_rodada['diferenca']:
                                melhor_match_rodada.update({
                                    'diferenca': diferenca_atual,
                                    'indices': [p[1] for p in combo],
                                    'matricula': alvo['matrícula'],
                                    'fonte': alvo['Fonte'],
                                    'combo': combo,
                                    'alvo': alvo
                                })

            if melhor_match_rodada['matricula'] is not None:
                matches_encontrados_geral.append(melhor_match_rodada)
                print(
                    f"MATCH (Rodada)! CPF {cpf_atual}: {len(melhor_match_rodada['indices'])} parcelas encontraram matrícula {melhor_match_rodada['matricula']}.")
                parcelas_disponiveis = [p for p in parcelas_disponiveis if p not in melhor_match_rodada['combo']]
                alvos_disponiveis.remove(melhor_match_rodada['alvo'])
            else:
                break

    # 4. ATUALIZAÇÃO FINAL (Sem alterações)
    if not matches_encontrados_geral:
        print("Nenhuma correspondência por combinação foi encontrada.")
        return atribuir_por_valor_individual_proximo(df_base, df_capital, df_click, arquivo_saida)

    print(f"\nForam encontradas {len(matches_encontrados_geral)} combinações no total. Atualizando a base...")
    for match in matches_encontrados_geral:
        indices = match['indices']
        if filtro_vazias.loc[indices].all():
            matricula = match['matricula']
            fonte = match['fonte']

            coluna_alvo = f"MATRÍCULA {fonte.upper()}"
            df_base.loc[indices, coluna_alvo] = matricula
            df_base.loc[indices, 'METODO'] = 'COMBINACAO SOMA PROXIMA'

    # print(df_base.loc[df_base['CPF'] == '741.699.399-72'], ['CPF', 'MATRÍCULA CAPITAL', 'MATRÍCULA CLICK'])

    return atribuir_por_valor_individual_proximo(df_base, df_capital, df_click, arquivo_saida)

def atribuir_por_valor_individual_proximo(base, capital, click, arquivo_saida):
    """
    Função final de "limpeza". Para as linhas restantes, busca individualmente
    a matrícula cujo Saldo Remanescente seja o mais próximo da PARCELA BASE,
    usando a diferença absoluta.
    """
    print("Iniciando última etapa: Atribuição por valor individual mais próximo...")

    # 1. PREPARAÇÃO
    df_base = base.copy()
    capital_com_saldo, click_com_saldo = calcular_saldos_restantes(df_base, capital, click)

    # Prepara as fontes de dados com o Saldo Remanescente
    df_capital_alvo = capital_com_saldo[['CPF', 'matrícula', 'parcela 100', 'parcela 70', 'parcela 30', 'Saldo_Remanescente']].copy().rename(
        columns={'Saldo_Remanescente': 'Valor_Target'})
    df_capital_alvo['Fonte'] = 'Capital'
    df_capital_alvo['parcela 100'] = capital_com_saldo['parcela 100']
    df_capital_alvo['parcela 70'] = capital_com_saldo['parcela 70']
    df_capital_alvo['parcela 30'] = capital_com_saldo['parcela 30']
    df_click_alvo = click_com_saldo[['CPF', 'matrícula', 'parcela 100', 'parcela 70', 'parcela 30', 'Saldo_Remanescente']].copy().rename(
        columns={'Saldo_Remanescente': 'Valor_Target'})
    df_click_alvo['Fonte'] = 'Click'
    df_click_alvo['parcela 100'] = click_com_saldo['parcela 100']
    df_click_alvo['parcela 70'] = click_com_saldo['parcela 70']
    df_click_alvo['parcela 30'] = click_com_saldo['parcela 30']

    df_fontes = pd.concat([df_capital_alvo, df_click_alvo], ignore_index=True)
    df_fontes.dropna(subset=['Valor_Target'], inplace=True)
    # Nesta função, podemos até considerar alvos com saldo zero ou negativo se a regra de negócio permitir
    # Mas manteremos > 0 por segurança.
    df_fontes = df_fontes[df_fontes['Valor_Target'] > 0]

    # 2. FILTRO E LOOP
    filtro_vazias = (df_base['MATRÍCULA CAPITAL'].fillna('') == '') & (df_base['MATRÍCULA CLICK'].fillna('') == '')
    if not filtro_vazias.any():
        print("Nenhuma linha restante para processar.")

    print(f"Tentando encontrar matrículas para as {filtro_vazias.sum()} linhas restantes...")

    # Iteramos individualmente sobre cada linha que ainda está vazia
    for index, linha_base in df_base[filtro_vazias].iterrows():
        cpf_base = linha_base['CPF']
        parcela_base = linha_base['PARCELA BASE']

        if pd.isna(cpf_base) or pd.isna(parcela_base):
            continue

        # Pega todos os alvos disponíveis para o CPF da linha
        alvos_do_cpf = df_fontes[df_fontes['CPF'] == cpf_base].to_dict('records')

        if not alvos_do_cpf:
            continue

        melhor_match_linha = {'diferenca': np.inf, 'matricula': None, 'fonte': None}

        # Para cada alvo, calcula a diferença absoluta
        for alvo in alvos_do_cpf:
            # <<< LÓGICA PRINCIPAL: Usa abs() para encontrar o mais próximo, sem restrições >>>
            diferenca_atual = abs(parcela_base - alvo['Valor_Target'])

            if diferenca_atual < melhor_match_linha['diferenca']:
                melhor_match_linha.update({
                    'diferenca': diferenca_atual,
                    'matricula': alvo['matrícula'],
                    'fonte': alvo['Fonte']
                })

        # Se um melhor match foi encontrado para esta linha, atribui o resultado
        if melhor_match_linha['matricula'] is not None:
            fonte = melhor_match_linha['fonte']
            matricula = melhor_match_linha['matricula']
            coluna_alvo = f"MATRÍCULA {fonte.upper()}"

            df_base.loc[index, coluna_alvo] = matricula
            df_base.loc[index, 'METODO'] = 'VALOR INDIVIDUAL PROXIMO'

    # Cria o arquivo Excel com várias abas
    with pd.ExcelWriter(arquivo_saida, engine='openpyxl') as writer:
        df_base.to_excel(writer, sheet_name='BASE', index=False)
        df_capital_alvo.to_excel(writer, sheet_name='CAPITAL', index=False)
        df_click_alvo.to_excel(writer, sheet_name='CLICK', index=False)

    return df_base
