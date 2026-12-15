// agregador.js — acumula linhas válidas em grupos status × crítica (em centavos)
// e monta o payload exato da RPC public.importar_retorno.
import { validarLinha, STATUS } from './validador.js';

export const MAX_PENDENCIAS_DETALHE = 500;

export function criarAgregador(molde) {
  const grupos = new Map();
  const pendencias = []; let totalPend = 0, avisos = 0, lidas = 0, vazias = 0;
  return {
    adicionar(row, linhaArquivo) {
      const r = validarLinha(row, molde);
      if (r.tipo === 'vazia') { vazias++; return; }
      lidas++;
      if (r.tipo === 'pendencia') {
        totalPend++;
        if (pendencias.length < MAX_PENDENCIAS_DETALHE) pendencias.push({ linha: linhaArquivo, motivos: r.pendencias });
        return;
      }
      if (r.avisos.length) avisos++;
      // críticas iguais com caixa diferente caem no mesmo grupo (o banco agrupa por lower())
      const k = r.status + '|' + r.critica.toLowerCase();
      const g = grupos.get(k) || { status_acatamento: r.status, critica: r.critica, qtd_casos: 0, lanc: 0, acat: 0 };
      g.qtd_casos++; g.lanc += r.lanc; g.acat += r.acat;
      grupos.set(k, g);
    },
    resultado() {
      const linhas = [...grupos.values()]
        .sort((a, b) => a.status_acatamento.localeCompare(b.status_acatamento) || b.lanc - a.lanc)
        .map((g) => ({ status_acatamento: g.status_acatamento, critica: g.critica, qtd_casos: g.qtd_casos,
                       valor_lancado: g.lanc / 100, valor_acatado: g.acat / 100 }));
      const tot = { casos: 0, lanc: 0, aceito: 0, processado: 0 };
      for (const g of grupos.values()) {
        tot.casos += g.qtd_casos; tot.lanc += g.lanc;
        // regra de valor: integral/parcial = acatado; rejeitado = lançado
        if (g.status_acatamento === STATUS.REJ) tot.processado += g.lanc;
        else { tot.aceito += g.acat; tot.processado += g.acat; }
      }
      return {
        bloqueado: totalPend > 0 || linhas.length === 0 || linhas.length > 1000,
        linhas, pendencias, totalPendencias: totalPend, linhasComAviso: avisos, lidas, vazias,
        totais: { casos: tot.casos, valor_lancado: tot.lanc / 100, valor_aceito: tot.aceito / 100,
                  valor_processado: tot.processado / 100,
                  taxa_aceitacao: tot.processado ? Math.round(tot.aceito / tot.processado * 10000) / 100 : 0 },
      };
    },
  };
}

/** Payload para supabase.rpc('importar_retorno', ...) */
export const montarPayload = ({ convenioId, consignatariaId, produtoId, competencia, linhas, meta }) => ({
  p_convenio_id: convenioId, p_consignataria_id: consignatariaId, p_produto_id: produtoId,
  p_competencia: competencia, p_linhas: linhas,
  p_meta: { nome_arquivo: meta.nome_arquivo, tamanho_bytes: meta.tamanho_bytes,
            formato: meta.formato, duracao_ms: meta.duracao_ms },
});
