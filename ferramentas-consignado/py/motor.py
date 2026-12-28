"""Recebe o pedido da página, roda a ferramenta e prepara o download."""
import importlib
import json
import os
import shutil
import traceback
import warnings
import zipfile
from comum import ErroUsuario

warnings.filterwarnings('ignore')
FERRAMENTAS = ('divisor', 'juntador', 'gov_sc', 'consigfacil')


def rodar(raiz='/trabalho'):
    with open(f'{raiz}/pedido.json', encoding='utf-8') as f:
        pedido = json.load(f)
    saida, avisos = f'{raiz}/saida', []
    shutil.rmtree(saida, ignore_errors=True)
    os.makedirs(saida, exist_ok=True)
    try:
        if pedido['ferramenta'] not in FERRAMENTAS:
            raise ErroUsuario('Ferramenta desconhecida.')
        modulo = importlib.import_module(pedido['ferramenta'])
        resumo = modulo.executar(pedido['entradas'], pedido['opcoes'], saida, avisos.append)
        gerados = sorted(os.listdir(saida))
        if len(gerados) == 1:
            nome, caminho = gerados[0], f'{saida}/{gerados[0]}'
        else:
            nome, caminho = f"{pedido['ferramenta']}_resultado.zip", f'{raiz}/resultado.zip'
            with zipfile.ZipFile(caminho, 'w', zipfile.ZIP_STORED) as z:
                for g in gerados:
                    z.write(f'{saida}/{g}', g)
        r = {'ok': True, 'resumo': resumo, 'avisos': avisos, 'nome': nome, 'caminho': caminho, 'quantidade': len(gerados)}
    except ErroUsuario as e:
        r = {'ok': False, 'erro': str(e), 'avisos': avisos}
    except MemoryError:
        r = {'ok': False, 'erro': 'O arquivo é grande demais para a memória do navegador. Divida-o e tente de novo.', 'avisos': avisos}
    except Exception as e:
        print(traceback.format_exc())
        r = {'ok': False, 'erro': f'Não foi possível processar: {type(e).__name__}: {e}. O detalhe está no registro.', 'avisos': avisos}
    with open(f'{raiz}/resultado.json', 'w', encoding='utf-8') as f:
        json.dump(r, f, ensure_ascii=False, default=int)
