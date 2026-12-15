// parser.worker.js — module worker: new Worker(new URL('./parser.worker.js', import.meta.url), {type:'module'})
// Requer o SheetJS local (ESM) baixado de cdn.sheetjs.com em ./vendor/xlsx.mjs
import * as XLSX from './vendor/xlsx.mjs';
import { localizarCabecalho, sugerirMolde, moldeCompleto } from './validador.js';
import { criarAgregador } from './agregador.js';

let cache = null; // { linhas, hIdx } — mantido entre 'amostra' e 'processar' (evita reler 50 MB)

self.onmessage = async ({ data }) => {
  try {
    if (data.tipo === 'amostra') {
      const { arquivo, moldeSalvo } = data;
      const ext = arquivo.name.split('.').pop().toLowerCase();
      if (!['csv', 'xlsx'].includes(ext)) throw new Error('Formato não suportado: use .csv ou .xlsx.');
      const t0 = performance.now();
      const buf = await arquivo.arrayBuffer();
      const wb = ext === 'csv'
        ? XLSX.read(new TextDecoder(detectarCodificacao(buf)).decode(buf), { type: 'string', raw: true, dense: true })
        : XLSX.read(buf, { type: 'array', dense: true, cellDates: false, cellHTML: false, cellFormula: false, cellStyles: false });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
      const hIdx = localizarCabecalho(linhas);
      cache = { linhas, hIdx, leitura_ms: performance.now() - t0, formato: ext };
      const cabecalho = (linhas[hIdx] || []).map((c) => (c == null ? '' : String(c)));
      self.postMessage({ tipo: 'amostra', cabecalho, linhaCabecalho: hIdx + 1,
        amostra: linhas.slice(hIdx + 1, hIdx + 11), totalLinhas: linhas.length - hIdx - 1,
        moldeSugerido: sugerirMolde(cabecalho, moldeSalvo) });
    } else if (data.tipo === 'processar') {
      if (!cache) throw new Error('Arquivo não carregado.');
      // molde chega com índices de coluna (números)
      const { molde } = data;
      const chk = moldeCompleto(molde);
      if (!chk.ok) throw new Error(chk.repetidas ? 'A mesma coluna foi usada em mais de uma chave.'
                                               : 'Colunas-chave não mapeadas: ' + chk.faltam.join(', '));
      const t0 = performance.now();
      const ag = criarAgregador(molde);
      const { linhas, hIdx } = cache;
      for (let i = hIdx + 1; i < linhas.length; i++) {
        ag.adicionar(linhas[i] || [], i + 1);
        if ((i & 16383) === 0) self.postMessage({ tipo: 'progresso', feito: i, total: linhas.length });
      }
      const res = ag.resultado();
      res.duracao_ms = Math.round(cache.leitura_ms + performance.now() - t0);
      res.formato = cache.formato;
      // cache mantido para permitir 'Validar novamente' com outro mapeamento;
      // a memória é liberada quando o modal encerra o worker (terminate)
      self.postMessage({ tipo: 'resultado', ...res });
    } else if (data.tipo === 'cancelar') { cache = null; }
  } catch (e) {
    self.postMessage({ tipo: 'erro', mensagem: e?.message || String(e) });
  }
};

// CSV: UTF-8 (com/sem BOM) válido => utf-8; senão assume windows-1252 (Excel BR)
function detectarCodificacao(buf) {
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); return 'utf-8'; }
  catch { return 'windows-1252'; }
}
