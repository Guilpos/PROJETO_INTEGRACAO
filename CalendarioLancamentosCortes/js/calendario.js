// ============================================================
// calendario.js — lógica do calendário de lançamentos
// ------------------------------------------------------------
// - Grade "Pendências de Hoje" (3 abas) no topo
// - 4 categorias de alerta (sobre linhas 100% completas)
// - Base da competência (planilha) com edição célula a célula
// - Ordenação por cabeçalho clicável
// Fonte de dados: view vw_calendario_completo (via clienteSupabase)
// ============================================================

// Estado global
let perfilAtual = null;
let competenciaSelecionada = null;
let linhasBase = []; // todas as linhas da competência selecionada
let lançadores = []; // usuários com cargo = 'lancador'
let validadores = []; // usuários com cargo = 'validador'

// Estado de ordenação da base
let ordenacaoBase = { campo: null, direcao: 1 }; // 1 = asc, -1 = desc

// Pendências de hoje: linhas de TODAS as competências (independe do seletor)
let linhasPendentes = [];
// Ordenação da grade de pendências (persiste entre as abas; padrão = convênio A-Z)
let ordenacaoPendencias = { campo: "convenio_nome", direcao: 1 };

// ------------------------------------------------------------------
// Linha "NÃO lança": qualquer um dos 4 campos de lançamento vazio
// ------------------------------------------------------------------
function ehNaoLanca(linha) {
  return (
    !linha.lancador_id ||
    !linha.validador_id ||
    !linha.data_de_corte ||
    !linha.data_de_lancamento
  );
}

// Linha completa (para os alertas)
function linhaCompleta(linha) {
  return !ehNaoLanca(linha);
}

// ------------------------------------------------------------------
// Cálculo dos 4 alertas (apenas sobre linhas completas)
// ------------------------------------------------------------------
// ALERTAS 3 e 4 — a referência deixou de ser "hoje" e passou a ser a
// janela da própria competência: [1º dia do mês - 30d, último dia + 30d].
// Assim competências passadas não "envelhecem" e geram alerta em massa,
// e o alerta continua pegando o que importa: data digitada errada
// (ano/mês trocado) — inclusive em planilhas antigas importadas.
function janelaCompetencia(competencia, limiteDias) {
  const [ano, mes] = String(competencia).split("-").map(Number);
  const inicio = new Date(ano, mes - 1, 1);
  const fim = new Date(ano, mes, 0); // último dia do mês
  inicio.setDate(inicio.getDate() - limiteDias);
  fim.setDate(fim.getDate() + limiteDias);
  return { inicio, fim };
}

function calcularAlertas(linhas) {
  const LIMITE_DIAS = 30;

  const alertas = {
    invasao: [], // ALERTA 1: lançamento >= corte
    fimDeSemana: [], // ALERTA 2: lançamento sáb/dom
    distanciaLancamento: [], // ALERTA 3: |lançamento - hoje| > 30
    distanciaCorte: [], // ALERTA 4: |corte - hoje| > 30
  };

  linhas.filter(linhaCompleta).forEach((linha) => {
    const lanc = new Date(
      String(linha.data_de_lancamento).slice(0, 10) + "T00:00:00",
    );
    const corte = new Date(
      String(linha.data_de_corte).slice(0, 10) + "T00:00:00",
    );

    // ALERTA 1 — lançamento no mesmo dia ou depois do corte
    if (lanc.getTime() >= corte.getTime()) {
      alertas.invasao.push(linha);
    }

    // ALERTA 2 — lançamento em fim de semana (sáb=6, dom=0)
    const dow = lanc.getDay();
    if (dow === 0 || dow === 6) {
      alertas.fimDeSemana.push({ ...linha, diaSemana: DIAS_SEMANA[dow] });
    }

    // ALERTAS 3 e 4 — data fora da janela da competência (±30 dias)
    const comp = linha.competencia || competenciaSelecionada;
    if (comp) {
      const { inicio, fim } = janelaCompetencia(comp, LIMITE_DIAS);
      if (lanc < inicio || lanc > fim) alertas.distanciaLancamento.push(linha);
      if (corte < inicio || corte > fim) alertas.distanciaCorte.push(linha);
    }
  });

  return alertas;
}

// Total de alertas (soma das 4 categorias)
function totalAlertas(alertas) {
  return (
    alertas.invasao.length +
    alertas.fimDeSemana.length +
    alertas.distanciaLancamento.length +
    alertas.distanciaCorte.length
  );
}

// ------------------------------------------------------------------
// Filtros das abas "Hoje" — comparação por STRING de data (YYYY-MM-DD)
// ------------------------------------------------------------------
// As datas agora são colunas DATE e vêm no formato 'YYYY-MM-DD'.
// Comparar os 10 primeiros caracteres evita qualquer desvio de fuso.
function filtroLancamentosHoje(linhas) {
  const hoje = hojeBR();
  return linhas.filter(
    (l) =>
      l.data_de_lancamento &&
      String(l.data_de_lancamento).slice(0, 10) === hoje,
  );
}

function filtroCortesHoje(linhas) {
  const hoje = hojeBR();
  return linhas.filter(
    (l) => l.data_de_corte && String(l.data_de_corte).slice(0, 10) === hoje,
  );
}

function filtroPeriodoLancamento(linhas) {
  const hoje = hojeBR();
  return linhas.filter((l) => {
    if (!l.data_de_lancamento || !l.data_de_corte) return false;
    const lanc = String(l.data_de_lancamento).slice(0, 10);
    const corte = String(l.data_de_corte).slice(0, 10);
    return lanc <= hoje && corte >= hoje;
  });
}

// ------------------------------------------------------------------
// Carregar usuários por cargo (para as dropdowns)
// ------------------------------------------------------------------
async function carregarResponsaveis() {
  const [{ data: l }, { data: v }] = await Promise.all([
    clienteSupabase
      .from("usuarios")
      .select("id, nome_completo")
      .eq("cargo", "lancador")
      .eq("ativo", true)
      .order("nome_completo"),
    clienteSupabase
      .from("usuarios")
      .select("id, nome_completo")
      .eq("cargo", "validador")
      .eq("ativo", true)
      .order("nome_completo"),
  ]);
  lançadores = l || [];
  validadores = v || [];
}

// ------------------------------------------------------------------
// Carregar competências disponíveis (distinct)
// ------------------------------------------------------------------
async function carregarCompetencias() {
  const { data, error } = await clienteSupabase
    .from("calendario_competencias")
    .select("competencia")
    .order("competencia", { ascending: false });
  if (error) {
    console.error(error);
    return [];
  }
  return [...new Set((data || []).map((d) => d.competencia))];
}

// ------------------------------------------------------------------
// Pendências de hoje — busca em TODAS as competências.
// Traz só o necessário: lança hoje OU corta hoje OU hoje está no período.
// Os filtros das abas (filtroLancamentosHoje etc.) refinam no cliente.
// ------------------------------------------------------------------
async function carregarLinhasPendentes() {
  const hoje = hojeBR();
  const { data, error } = await clienteSupabase
    .from("vw_calendario_completo")
    .select("*")
    .or(
      `data_de_lancamento.eq.${hoje},` +
        `data_de_corte.eq.${hoje},` +
        `and(data_de_lancamento.lte.${hoje},data_de_corte.gte.${hoje})`,
    )
    .order("convenio_nome");
  if (error) {
    console.error(error);
    return [];
  }
  return data || [];
}

// ------------------------------------------------------------------
// Carregar as linhas da competência selecionada (via VIEW completa)
// ------------------------------------------------------------------
async function carregarLinhas(competencia) {
  const { data, error } = await clienteSupabase
    .from("vw_calendario_completo")
    .select("*")
    .eq("competencia", competencia)
    .order("convenio_nome");
  if (error) {
    console.error(error);
    return [];
  }
  return data || [];
}

// ------------------------------------------------------------------
// Ordenação da base por cabeçalho clicável
// ------------------------------------------------------------------
function ordenarLinhas(linhas, campo, direcao) {
  return [...linhas].sort((a, b) => {
    let va = a[campo];
    let vb = b[campo];

    // valida se há valor; nulos/vazios vão para o fim
    const vaVazio = va === null || va === undefined || va === "";
    const vbVazio = vb === null || vb === undefined || vb === "";

    if (vaVazio && vbVazio) return 0;
    // (vazios sempre no fim, independente da direção)
    if (vaVazio) return 1; // vazio por último
    if (vbVazio) return -1;

    // comparação numérica para datas (YYYY-MM-DD)
    if (campo === "data_de_corte" || campo === "data_de_lancamento") {
      va = String(va).slice(0, 10);
      vb = String(vb).slice(0, 10);
    } else {
      // localeCompare: acentos e maiúsculas tratados corretamente (pt-BR)
      return (
        String(va).localeCompare(String(vb), "pt-BR", { sensitivity: "base" }) *
        direcao
      );
    }

    if (va < vb) return -1 * direcao;
    if (va > vb) return 1 * direcao;
    return 0;
  });
}

// ------------------------------------------------------------------
// Valida o formato de competência YYYY-MM
// ------------------------------------------------------------------
function competenciaValida(competencia) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(competencia || ""));
}
