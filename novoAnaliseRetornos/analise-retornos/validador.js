// validador.js — localiza as colunas-chave, valida e classifica linha a linha.
// Lógica pura (sem DOM): roda dentro do Worker e é testável em Node.
import { parsearMoeda } from './moeda.js';

export const CHAVES = ['matricula', 'valor_lancado', 'valor_acatado', 'critica'];
export const ROTULOS = { matricula: 'Matrícula', valor_lancado: 'Valor Lançado',
                         valor_acatado: 'Valor Acatado', critica: 'Crítica' };
export const CRITICA_PADRAO = 'Crítica não localizada';
export const STATUS = { INT: 'ACATADO INTEGRAL', PAR: 'ACATADO PARCIAL', REJ: 'ZERADO/REJEITADO' };

export const normalizarNome = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Sinônimos para AUTO-SUGESTÃO (o usuário confirma/ajusta no dropdown do modal)
const SINONIMOS = {
  matricula:     ['matricula', 'mat', 'matricula servidor', 'num matricula', 'n matricula', 'registro'],
  valor_lancado: ['valor lancado', 'vlr lancado', 'valor enviado', 'valor solicitado', 'valor parcela', 'valor desconto'],
  valor_acatado: ['valor acatado', 'vlr acatado', 'valor descontado', 'valor efetivado', 'valor retornado', 'valor averbado'],
  critica:       ['critica', 'criticas', 'motivo', 'motivo rejeicao', 'motivo critica', 'observacao', 'ocorrencia'],
};

/** Sugere índice de coluna para cada chave. Exato > sinônimo > "contém". Sem repetir coluna. */
export function sugerirMolde(cabecalho, moldeSalvo = null) {
  const norm = cabecalho.map(normalizarNome);
  const usado = new Set(); const molde = {};
  const pega = (chave, pred) => {
    if (molde[chave] != null) return;
    const i = norm.findIndex((n, k) => !usado.has(k) && n && pred(n));
    if (i >= 0) { molde[chave] = i; usado.add(i); }
  };
  if (moldeSalvo) for (const c of CHAVES) {           // molde salvo (por NOME de coluna)
    const i = norm.indexOf(normalizarNome(moldeSalvo[c]));
    if (i >= 0 && !usado.has(i)) { molde[c] = i; usado.add(i); }
  }
  for (const c of CHAVES) pega(c, (n) => n === normalizarNome(ROTULOS[c]));
  for (const c of CHAVES) pega(c, (n) => SINONIMOS[c].includes(n));
  for (const c of CHAVES) pega(c, (n) => SINONIMOS[c].some((s) => s.length > 4 && n.includes(s)));
  return molde; // { matricula: idx, ... } — chave ausente = não encontrada
}

/** Procura a linha de cabeçalho nas primeiras N linhas (arquivos com título/linhas acima). */
export function localizarCabecalho(linhas, maxBusca = 20) {
  let melhor = { idx: 0, acertos: -1 };
  for (let i = 0; i < Math.min(maxBusca, linhas.length); i++) {
    const acertos = Object.keys(sugerirMolde(linhas[i] || [])).length;
    if (acertos > melhor.acertos) melhor = { idx: i, acertos };
    if (acertos === CHAVES.length) break;
  }
  return melhor.idx;
}

export function moldeCompleto(molde) {
  const faltam = CHAVES.filter((c) => molde[c] == null).map((c) => ROTULOS[c]);
  const idx = CHAVES.map((c) => molde[c]).filter((x) => x != null);
  const repetidas = idx.length !== new Set(idx).size;
  return { ok: faltam.length === 0 && !repetidas, faltam, repetidas };
}

const textoLimpo = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();

/**
 * Valida e classifica uma linha. linhaArquivo = nº da linha no arquivo (para a pendência).
 * @returns {{tipo:'vazia'} | {tipo:'pendencia', pendencias:string[]} |
 *           {tipo:'ok', status, critica, lanc:number, acat:number, avisos:string[]}}
 */
export function validarLinha(row, molde) {
  const mat = textoLimpo(row[molde.matricula]);
  const rl = row[molde.valor_lancado], ra = row[molde.valor_acatado];
  const crit = textoLimpo(row[molde.critica]);
  const vazio = (x) => x == null || String(x).trim() === '';
  if (!mat && vazio(rl) && vazio(ra) && !crit) return { tipo: 'vazia' };   // linha em branco/rodapé

  const pend = [], avisos = [];
  if (!mat) pend.push('Matrícula vazia');
  const L = parsearMoeda(rl), A = parsearMoeda(ra);
  if (!L.ok) pend.push(`Valor Lançado: ${L.motivo}`);
  else if (L.centavos == null || L.centavos <= 0) pend.push('Valor Lançado deve ser maior que zero');
  if (!A.ok) pend.push(`Valor Acatado: ${A.motivo}`);
  else if ((A.centavos ?? 0) < 0) pend.push('Valor Acatado negativo');
  if (L.aviso) avisos.push(`Valor Lançado: ${L.aviso}`);
  if (A.aviso) avisos.push(`Valor Acatado: ${A.aviso}`);
  if (pend.length) return { tipo: 'pendencia', pendencias: pend };

  const lanc = L.centavos, acat = A.centavos ?? 0;      // acatado vazio = 0 (como no formatters.py)
  if (acat > lanc) return { tipo: 'pendencia', pendencias: ['Valor Acatado maior que o Valor Lançado'] };
  // (porte de classificar_status_acatamento; ANOMALIA/SOBREVALOR virou pendência bloqueante)
  const status = acat === lanc ? STATUS.INT : acat > 0 ? STATUS.PAR : STATUS.REJ;
  const critica = status === STATUS.REJ ? (crit.slice(0, 255) || CRITICA_PADRAO) : '';
  return { tipo: 'ok', status, critica, lanc, acat, avisos };
}
