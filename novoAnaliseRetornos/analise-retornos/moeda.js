// moeda.js — porte de limpar_moeda_universal / limpar_moeda_delimitador_ponto (formatters.py)
// Diferenças deliberadas: trabalha em CENTAVOS INTEIROS (sem float acumulado) e,
// em vez de devolver 0 silenciosamente para texto inválido, devolve pendência.
const RE_NUM = /^[+-]?\d+(\.\d+)?$/;

/**
 * @param {unknown} v  célula (number do Excel, string, null/undefined)
 * @returns {{ok:true, centavos:number|null, aviso?:string} | {ok:false, motivo:string}}
 *   centavos = null => célula vazia (quem chama decide: lançado vazio bloqueia; acatado vazio = 0)
 */
export function parsearMoeda(v) {
  if (v === null || v === undefined) return { ok: true, centavos: null };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return { ok: false, motivo: 'número inválido' };
    return arred(v);
  }
  let s = String(v).replace(/\u00a0/g, ' ').trim();
  if (s === '' || ['nan', 'none', 'null', '-'].includes(s.toLowerCase())) return { ok: true, centavos: null };
  s = s.replace(/R\$/gi, '').replace(/\s+/g, '');
  // parênteses contábeis: (123,45) => -123,45
  if (/^\(.*\)$/.test(s)) s = '-' + s.slice(1, -1);
  if (s.includes(',')) {
    // padrão BR (limpar_moeda_universal): remove milhar '.', vírgula vira decimal
    s = s.replace(/\./g, '').replace(',', '.');
    if (s.includes(',')) return { ok: false, motivo: 'mais de uma vírgula' };
  } else if ((s.match(/\./g) || []).length > 1) {
    // 1.234.567 sem vírgula => pontos são milhar
    s = s.replace(/\./g, '');
  } // um único ponto => decimal (limpar_moeda_delimitador_ponto)
  if (!RE_NUM.test(s)) return { ok: false, motivo: `caractere inválido em "${String(v).trim()}"` };
  const casas = (s.split('.')[1] || '').length;
  const r = arred(Number(s));
  if (casas > 2) r.aviso = `mais de 2 casas decimais em "${String(v).trim()}" (arredondado)`;
  return r;
}

function arred(n) {
  // arredondamento "half away from zero" estável (evita 1.005*100 = 100.4999)
  const c = Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-7);
  if (!Number.isSafeInteger(c) || Math.abs(c) > 9999999999) return { ok: false, motivo: 'valor fora do limite numeric(12,2)' };
  return { ok: true, centavos: c === 0 ? 0 : c };
}

export const centavosParaNumero = (c) => c / 100;
export const formatarBRL = (c) =>
  (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
