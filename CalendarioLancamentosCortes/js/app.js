// ============================================================
// app.js — orquestração da interface (VERSÃO REAL — Supabase)
// ------------------------------------------------------------
// Sessão via auth.js (token # do app do colega).
// Fonte: view vw_calendario_completo + clienteSupabase.
// Recursos: edição célula a célula, excluir, ordenar, filtro
// por coluna e REGISTRO DE ATIVIDADES (log_atividades).
// ============================================================

const SISTEMA_ATUAL = "Agenda de Lançamento";

let abaAtiva = "lancamentos";

// ------------------------------------------------------------------
// Registra uma atividade no log (chama o RPC registrar_atividade)
// ------------------------------------------------------------------
async function registrarLog(atividade, opcoes = {}) {
  try {
    await clienteSupabase.rpc("registrar_atividade", {
      p_sistema: SISTEMA_ATUAL,
      p_atividade: atividade,
      p_alvo_tipo: opcoes.alvoTipo || null,
      p_alvo_descricao: opcoes.alvo || null,
      p_competencia: opcoes.competencia || competenciaSelecionada || null,
      p_detalhe: opcoes.detalhe || {},
    });
  } catch (e) {
    // Log nunca deve travar a ação principal
    console.error("Falha ao registrar atividade:", e);
  }
}

// ------------------------------------------------------------------
// Inicialização
// ------------------------------------------------------------------
(async function init() {
  try {
    await inicializarSessao();
  } catch (e) {
    console.error("Falha ao inicializar sessão:", e);
  }

  perfilAtual = await obterSessaoPerfil();
  if (!perfilAtual) {
    mostrarSemSessao();
    return;
  }

  // ------------------------------------------------------------------
  // Busca o perfil COMPLETO do usuário logado na tabela 'usuarios'.
  // Retorna { id, nome_completo, email, cargo, tipo_usuario, ativo } ou null.
  // ------------------------------------------------------------------
  async function obterSessaoPerfil() {
    try {
      const userId =
        typeof userIdAtual !== "undefined" && userIdAtual ? userIdAtual : null;

      if (!userId) {
        // fallback: tenta decodificar o JWT para achar o sub
        const sessao = await obterSessao();
        if (!sessao) return null;

        const { data, error } = await clienteSupabase.auth.getUser();
        if (error || !data || !data.user) return null;

        const id = data.user.id;
        const { data: perfil } = await clienteSupabase
          .from("usuarios")
          .select("id, nome_completo, email, cargo, tipo_usuario, ativo")
          .eq("id", id)
          .maybeSingle();

        return perfil || null;
      }

      const { data: perfil, error } = await clienteSupabase
        .from("usuarios")
        .select("id, nome_completo, email, cargo, tipo_usuario, ativo")
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        console.error("Erro ao buscar perfil:", error);
        return null;
      }

      return perfil || null;
    } catch (e) {
      console.error("Falha ao obter perfil:", e);
      return null;
    }
  }

  const podeEd = podeEditar(perfilAtual);
  if (!podeEd) {
    const b1 = document.getElementById("btn-nova-competencia");
    const b2 = document.getElementById("btn-upload");
    const b3 = document.getElementById("btn-novo-convenio");
    if (b1) b1.disabled = true;
    if (b2) b2.disabled = true;
    if (b3) b3.disabled = true;
  }

  const agora = new Date();
  const hojeTitulo =
    String(agora.getDate()).padStart(2, "0") +
    "/" +
    String(agora.getMonth() + 1).padStart(2, "0") +
    "/" +
    agora.getFullYear();
  const elHoje = document.getElementById("data-hoje");
  if (elHoje) elHoje.textContent = hojeTitulo;

  await carregarResponsaveis();
  const competencias = await carregarCompetencias();
  await recarregarSeletor(competencias);
  if (competencias.length > 0) {
    competenciaSelecionada = competencias[0];
  }

  await renderizar();
  bindEventos();
})();

function mostrarSemSessao() {
  const aviso = document.getElementById("aviso-pendencias");
  if (aviso) {
    aviso.textContent =
      "Você não está autenticado. Faça login no app do colega.";
    aviso.style.display = "block";
  }
  const tp = document.getElementById("tabela-pendencias");
  const tb = document.getElementById("tabela-base");
  if (tp) tp.innerHTML = "";
  if (tb) tb.innerHTML = "";
  const card = document.getElementById("card-alertas");
  if (card) card.style.display = "none";
}

async function recarregarSeletor(competencias) {
  const seletor = document.getElementById("seletor-competencia");
  if (!seletor) return;
  seletor.innerHTML = "";
  if (!competencias || competencias.length === 0) {
    const opc = document.createElement("option");
    opc.value = "";
    opc.textContent = "Sem competências";
    seletor.appendChild(opc);
    return;
  }
  competencias.forEach((c) => {
    const opc = document.createElement("option");
    opc.value = c;
    opc.textContent = competenciaLabel(c);
    seletor.appendChild(opc);
  });
  seletor.value = competencias[0];
}

async function renderizar() {
  if (!competenciaSelecionada) {
    // Sem competência ainda: as pendências continuam funcionando
    linhasPendentes = await carregarLinhasPendentes();
    try {
      renderizarPendencias();
    } catch (e) {
      console.error("Pendências:", e);
    }
    return;
  }
  const lbl = document.getElementById("label-competencia");
  if (lbl) lbl.textContent = competenciaLabel(competenciaSelecionada);

  // Base (competência selecionada) e pendências (todas) em paralelo
  [linhasBase, linhasPendentes] = await Promise.all([
    carregarLinhas(competenciaSelecionada),
    carregarLinhasPendentes(),
  ]);

  try {
    renderizarPendencias();
  } catch (e) {
    console.error("Pendências:", e);
  }
  try {
    renderizarAlertas();
  } catch (e) {
    console.error("Alertas:", e);
  }
  try {
    renderizarBase();
  } catch (e) {
    console.error("Base:", e);
  }
}

function renderizarPendencias() {
  // A aba de esteiras troca a grade de pendências pelo painel próprio
  const naEsteira = abaAtiva === "esteiras";
  document.getElementById("card-esteiras").hidden = !naEsteira;
  document.getElementById("card-pendencias").hidden = naEsteira;
  document.getElementById("aviso-pendencias").hidden = naEsteira;
  if (naEsteira) return;

  let linhas;
  // Fonte = linhasPendentes (TODAS as competências), não linhasBase
  if (abaAtiva === "lancamentos")
    linhas = filtroLancamentosHoje(linhasPendentes);
  else if (abaAtiva === "cortes") linhas = filtroCortesHoje(linhasPendentes);
  else linhas = filtroPeriodoLancamento(linhasPendentes);

  if (ordenacaoPendencias.campo) {
    linhas = ordenarLinhas(
      linhas,
      ordenacaoPendencias.campo,
      ordenacaoPendencias.direcao,
    );
  }

  const aviso = document.getElementById("aviso-pendencias");
  const hojeTxt = formatarDataBR(hojeBR());

  if (linhas.length === 0) {
    aviso.textContent =
      "Nenhum convênio nesta categoria para hoje (" + hojeTxt + ").";
  } else {
    const rotulo = {
      lancamentos: "lançar",
      cortes: "que cortam",
      periodo: "em período de lançamento",
    }[abaAtiva];
    aviso.textContent =
      "Atenção: Existem " +
      linhas.length +
      " convênio(s) para " +
      rotulo +
      " hoje (" +
      hojeTxt +
      ")!";
  }
  aviso.style.display = "block";

  const tbody = document.querySelector("#tabela-pendencias tbody");
  tbody.innerHTML = "";
  linhas.forEach((l) => {
    const tr = document.createElement("tr");
    tr.innerHTML =
      "<td>" +
      escapar(l.convenio_nome) +
      "</td>" +
      "<td>" +
      (l.competencia ? competenciaLabel(l.competencia) : "—") +
      "</td>" +
      "<td>" +
      formatarDataBR(l.data_de_corte) +
      "</td>" +
      "<td>" +
      formatarDataBR(l.data_de_lancamento) +
      "</td>" +
      "<td>" +
      escapar(l.lancador_nome || "—") +
      "</td>" +
      "<td>" +
      escapar(l.validador_nome || "—") +
      "</td>";
    tbody.appendChild(tr);
  });
  renderizarIndicadoresOrdenacaoPendencias();
}

function renderizarIndicadoresOrdenacaoPendencias() {
  document
    .querySelectorAll("#tabela-pendencias th[data-sort]")
    .forEach((th) => {
      th.innerHTML = th.dataset.label;
      if (ordenacaoPendencias.campo === th.dataset.sort) {
        th.innerHTML += ordenacaoPendencias.direcao === 1 ? " ▲" : " ▼";
      }
    });
}

function renderizarAlertas() {
  const alertas = calcularAlertas(linhasBase);
  const total = totalAlertas(alertas);
  const titulo = document.getElementById("titulo-alertas");
  if (titulo) titulo.textContent = "\u{1F514} Alertas (" + total + ")";

  const lista = document.getElementById("lista-alertas");
  if (!lista) return;
  lista.innerHTML = "";
  if (total === 0) {
    lista.innerHTML = '<div class="alerta-item">Sem alertas.</div>';
    return;
  }
  function bloco(txt, itens, fmt) {
    if (itens.length === 0) return "";
    let h = '<strong style="color:#ff7b72;">\u26A0\uFE0F ' + txt + "</strong>";
    itens.forEach((it) => {
      h +=
        '<div class="alerta-item">• <strong>' +
        escapar(it.convenio_nome) +
        "</strong>: " +
        fmt(it) +
        "</div>";
    });
    return h;
  }
  lista.innerHTML = [
    bloco(
      "Lançamento no mesmo dia ou depois do corte",
      alertas.invasao,
      (it) =>
        formatarDataBR(it.data_de_lancamento) +
        " \u2265 " +
        formatarDataBR(it.data_de_corte),
    ),
    bloco(
      "Data de Lançamento em fim de semana",
      alertas.fimDeSemana,
      (it) => formatarDataBR(it.data_de_lancamento) + " (" + it.diaSemana + ")",
    ),
    bloco(
      "Data de Lançamento fora do mês da competência (±30 dias)",
      alertas.distanciaLancamento,
      (it) => formatarDataBR(it.data_de_lancamento),
    ),
    bloco(
      "Data de Corte fora do mês da competência (±30 dias)",
      alertas.distanciaCorte,
      (it) => formatarDataBR(it.data_de_corte),
    ),
  ].join("");
}

function renderizarBase() {
  const inputBusca = document.getElementById("busca-base");
  const termo = (inputBusca ? inputBusca.value : "").trim().toLowerCase();
  const selCampo = document.getElementById("filtro-campo-base");
  const campoFiltro = selCampo ? selCampo.value : "todos";

  let linhasFiltradas = linhasBase.filter((l) => {
    if (!termo) return true;
    if (campoFiltro === "todos") {
      const campos = [
        l.convenio_nome,
        l.sistema,
        l.lancador_nome,
        l.validador_nome,
        l.data_de_corte,
        l.data_de_lancamento,
      ];
      return campos.some((c) => c && String(c).toLowerCase().includes(termo));
    }
    const valor = l[campoFiltro];
    if (valor === null || valor === undefined) return false;
    if (
      campoFiltro === "data_de_corte" ||
      campoFiltro === "data_de_lancamento"
    ) {
      const iso = String(valor).slice(0, 10);
      const br = formatarDataBR(valor);
      return (
        iso.toLowerCase().includes(termo) || br.toLowerCase().includes(termo)
      );
    }
    return String(valor).toLowerCase().includes(termo);
  });

  if (ordenacaoBase.campo) {
    linhasFiltradas = ordenarLinhas(
      linhasFiltradas,
      ordenacaoBase.campo,
      ordenacaoBase.direcao,
    );
  }

  const tbody = document.querySelector("#tabela-base tbody");
  tbody.innerHTML = "";
  linhasFiltradas.forEach((l) => {
    const tr = document.createElement("tr");
    const naoLanca = ehNaoLanca(l);
    tr.innerHTML =
      "<td>" +
      escapar(l.convenio_nome) +
      (naoLanca ? ' <span class="badge-nao-lanca">(não lança)</span>' : "") +
      "</td>" +
      "<td>" +
      escapar(l.sistema || "—") +
      "</td>" +
      '<td><input type="date" data-campo="data_de_corte" data-id="' +
      l.id +
      '" value="' +
      (l.data_de_corte ? String(l.data_de_corte).slice(0, 10) : "") +
      '"></td>' +
      '<td><input type="date" data-campo="data_de_lancamento" data-id="' +
      l.id +
      '" value="' +
      (l.data_de_lancamento ? String(l.data_de_lancamento).slice(0, 10) : "") +
      '"></td>' +
      "<td>" +
      selectResponsavel("lancador_id", l, lançadores) +
      "</td>" +
      "<td>" +
      selectResponsavel("validador_id", l, validadores) +
      "</td>" +
      '<td><button class="btn-excluir" data-id="' +
      l.id +
      '" data-nome="' +
      escapar(l.convenio_nome) +
      '" title="Excluir linha desta competência">🗑</button></td>';
    tbody.appendChild(tr);
  });

  tbody
    .querySelectorAll("input[data-campo], select[data-campo]")
    .forEach((el) => {
      el.addEventListener("change", (e) => salvarCelula(e.target));
    });
  tbody.querySelectorAll(".btn-excluir").forEach((btn) => {
    btn.addEventListener("click", () =>
      excluirLinha(btn.dataset.id, btn.dataset.nome),
    );
  });
  renderizarIndicadoresOrdenacao();
}

function renderizarIndicadoresOrdenacao() {
  document.querySelectorAll("#tabela-base th[data-sort]").forEach((th) => {
    const campo = th.dataset.sort;
    th.innerHTML = th.dataset.label;
    if (ordenacaoBase.campo === campo) {
      th.innerHTML += ordenacaoBase.direcao === 1 ? " ▲" : " ▼";
    }
  });
}

function selectResponsavel(campo, linha, lista) {
  const idAtual = linha[campo] || "";
  let opcoes = '<option value="">—</option>';
  (lista || []).forEach((u) => {
    const sel = u.id === idAtual ? "selected" : "";
    opcoes +=
      '<option value="' +
      u.id +
      '" ' +
      sel +
      ">" +
      escapar(u.nome_completo) +
      "</option>";
  });
  const disabled = perfilAtual && podeEditar(perfilAtual) ? "" : "disabled";
  return (
    '<select data-campo="' +
    campo +
    '" data-id="' +
    linha.id +
    '" ' +
    disabled +
    ">" +
    opcoes +
    "</select>"
  );
}

// ------------------------------------------------------------------
// Salvar edição célula a célula (grava DATE puro + registra log)
// ------------------------------------------------------------------
async function salvarCelula(el) {
  if (perfilAtual && !podeEditar(perfilAtual)) return;

  const id = el.dataset.id;
  const campo = el.dataset.campo;
  const valor = el.value;

  // busca a linha original para montar o "antes" no log
  const linhaAntes = linhasBase.find((l) => String(l.id) === String(id)) || {};
  const valorAntes = linhaAntes[campo] || "";

  const payload = {};
  if (campo === "data_de_corte" || campo === "data_de_lancamento") {
    payload[campo] = valor || null;
  } else {
    payload[campo] = valor || null;
  }

  const { error } = await clienteSupabase
    .from("calendario_competencias")
    .update(payload)
    .eq("id", id);

  if (error) {
    alert("Erro ao salvar: " + error.message);
    return;
  }

  // ---- REGISTRO DE ATIVIDADE ----
  const rotulos = {
    data_de_corte: "Alterou data de corte",
    data_de_lancamento: "Alterou data de lançamento",
    lancador_id: "Alterou responsável (lançador)",
    validador_id: "Alterou responsável (validador)",
  };
  const atividade = rotulos[campo] || "Alterou campo";
  await registrarLog(atividade, {
    alvoTipo: "convenio",
    alvo: linhaAntes.convenio_nome || null,
    detalhe: { campo: campo, de: valorAntes, para: valor },
  });

  await renderizar();
}

// ------------------------------------------------------------------
// Excluir linha da competência (mantém o convênio no cadastro)
// ------------------------------------------------------------------
async function excluirLinha(id, nomeConvenio) {
  if (perfilAtual && !podeEditar(perfilAtual)) return;

  const confirmar = window.confirm(
    'Excluir a linha do convênio "' +
      nomeConvenio +
      '" desta competência?\n' +
      "(O convênio em si NÃO será apagado — apenas esta linha.)",
  );
  if (!confirmar) return;

  const { error } = await clienteSupabase
    .from("calendario_competencias")
    .delete()
    .eq("id", id);

  if (error) {
    alert("Erro ao excluir: " + error.message);
    return;
  }

  await registrarLog("Removeu convênio da competência", {
    alvoTipo: "convenio",
    alvo: nomeConvenio || null,
    detalhe: { linha_id: id },
  });

  await renderizar();
}

// ------------------------------------------------------------------
// Nova competência (sem reload + registro de log)
// ------------------------------------------------------------------
async function criarCompetencia() {
  if (perfilAtual && !podeEditar(perfilAtual)) return;

  // Sugestão inicial: mês seguinte à competência mais recente existente
  const existentes = await carregarCompetencias(); // desc
  const sugestao = existentes.length
    ? proximaCompetencia(existentes[0])
    : competenciaAtual();

  const nova = await pedirCompetencia(sugestao);
  if (!nova) return; // cancelou

  if (!competenciaValida(nova)) {
    alert("Competência inválida. Use o formato mês/ano.");
    return;
  }

  // ---- Bloqueio de duplicidade (checagem no front) ----
  if (existentes.includes(nova)) {
    const ir = window.confirm(
      "A competência " +
        competenciaLabel(nova) +
        " já existe e não será criada novamente.\n\nDeseja abri-la?",
    );
    if (ir) {
      competenciaSelecionada = nova;
      document.getElementById("seletor-competencia").value = nova;
      ordenacaoBase = { campo: null, direcao: 1 };
      await renderizar();
    }
    return;
  }

  const ehPassada = nova < competenciaAtual();
  const confirmar = window.confirm(
    "Criar a competência " +
      competenciaLabel(nova) +
      (ehPassada ? " (ANTERIOR ao mês atual)" : "") +
      "?\n" +
      "Serão criadas as linhas de todos os convênios ativos, em branco." +
      (ehPassada ? "\nDepois, importe a planilha do período por cima." : ""),
  );
  if (!confirmar) return;

  const { data, error } = await clienteSupabase.rpc("criar_competencia", {
    nova_competencia: nova,
  });
  if (error) {
    // 23505 = unique_violation (corrida entre dois usuários)
    if (error.code === "23505") {
      alert("A competência " + competenciaLabel(nova) + " já foi criada.");
    } else {
      alert("Erro: " + error.message);
    }
    return;
  }

  await registrarLog("Criou nova competência", {
    alvoTipo: "competencia",
    alvo: competenciaLabel(nova),
    competencia: nova,
    detalhe: { linhas: data, retroativa: ehPassada },
  });

  const competencias = await carregarCompetencias();
  await recarregarSeletor(competencias);
  competenciaSelecionada = nova;
  document.getElementById("seletor-competencia").value = nova;
  ordenacaoBase = { campo: null, direcao: 1 };
  await renderizar();
  alert("Competência " + competenciaLabel(nova) + " criada.");
}

// ------------------------------------------------------------------
// Diálogo de escolha de mês/ano (<dialog> + <input type="month">)
// Resolve com "YYYY-MM" ou null se cancelar.
// ------------------------------------------------------------------
function pedirCompetencia(valorInicial) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("dlg-competencia");
    const input = document.getElementById("input-competencia");
    const form = document.getElementById("form-competencia");
    const btnCancelar = document.getElementById("btn-cancelar-competencia");

    // Fallback se o diálogo não existir no HTML
    if (!dlg || typeof dlg.showModal !== "function") {
      const v = window.prompt("Competência (AAAA-MM):", valorInicial);
      resolve(v ? v.trim() : null);
      return;
    }

    input.value = valorInicial;
    let resolvido = false;
    const finalizar = (valor) => {
      if (resolvido) return;
      resolvido = true;
      form.removeEventListener("submit", aoEnviar);
      btnCancelar.removeEventListener("click", aoCancelar);
      dlg.removeEventListener("close", aoFechar);
      if (dlg.open) dlg.close();
      resolve(valor);
    };
    const aoEnviar = (e) => {
      e.preventDefault();
      finalizar(input.value || null);
    };
    const aoCancelar = () => finalizar(null);
    const aoFechar = () => finalizar(null); // ESC

    form.addEventListener("submit", aoEnviar);
    btnCancelar.addEventListener("click", aoCancelar);
    dlg.addEventListener("close", aoFechar);
    dlg.showModal();
    input.focus();
  });
}

// ------------------------------------------------------------------
// + Convênio (adicionar manualmente, sem planilha)
// ------------------------------------------------------------------
async function abrirModalNovoConvenio() {
  if (perfilAtual && !podeEditar(perfilAtual)) return;

  if (!competenciaSelecionada || competenciaSelecionada === "") {
    alert("Crie uma competência antes de adicionar um convênio.");
    return;
  }

  const nome = prompt("Nome do convênio:");
  if (nome === null) return;
  if (!nome.trim()) {
    alert("O nome do convênio não pode ser vazio.");
    return;
  }

  const sistema = prompt("Código/Sistema (opcional):") || "";

  const { data, error } = await clienteSupabase.rpc("criar_convenio", {
    p_nome: nome.trim(),
    p_sistema: sistema.trim() || null,
    p_competencia: competenciaSelecionada,
  });

  if (error) {
    alert("Erro: " + error.message);
    return;
  }

  await registrarLog("Adicionou convênio", {
    alvoTipo: "convenio",
    alvo: data.nome,
    detalhe: { sistema: sistema || null },
  });

  alert('Convênio "' + data.nome + '" adicionado.');
  await renderizar();
}

// ------------------------------------------------------------------
// Baixar planilha da competência atual (registra log)
// ------------------------------------------------------------------
async function baixarPlanilha() {
  if (!competenciaSelecionada) {
    alert("Selecione uma competência antes.");
    return;
  }

  const dados = linhasBase.map((l) => ({
    Convênio: l.convenio_nome,
    Sistema: l.sistema || "",
    "Data de Corte": l.data_de_corte ? formatarDataBR(l.data_de_corte) : "",
    "Data de Lançamento": l.data_de_lancamento
      ? formatarDataBR(l.data_de_lancamento)
      : "",
    Responsável: l.lancador_nome || "",
    Validação: l.validador_nome || "",
  }));

  if (!dados.length) {
    alert("Nenhuma linha para exportar.");
    return;
  }

  if (typeof XLSX !== "undefined") {
    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, competenciaSelecionada);
    XLSX.writeFile(wb, "calendario_" + competenciaSelecionada + ".xlsx");
  } else {
    baixarCSV(dados);
  }

  await registrarLog("Baixou planilha", {
    alvoTipo: "planilha",
    alvo: competenciaLabel(competenciaSelecionada),
  });
}

function baixarCSV(dados) {
  if (!dados.length) return;
  const cab = Object.keys(dados[0]);
  const linhas = [
    cab.join(";"),
    ...dados.map((obj) =>
      cab
        .map((c) => {
          const v = obj[c] == null ? "" : String(obj[c]);
          return v.includes(";") ? '"' + v + '"' : v;
        })
        .join(";"),
    ),
  ];
  const blob = new Blob(["\ufeff" + linhas.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "calendario_" + competenciaSelecionada + ".csv";
  a.click();
  URL.revokeObjectURL(url);
}

// ------------------------------------------------------------------
// Upload de planilha (registra log)
// ------------------------------------------------------------------
async function acionarUpload(arquivo) {
  if (perfilAtual && !podeEditar(perfilAtual)) return;
  if (!competenciaSelecionada) {
    alert("Selecione ou crie uma competência antes.");
    return;
  }

  const competencia = competenciaSelecionada; // trava o alvo durante o fluxo
  const linhasBrutas = await lerPlanilha(arquivo);
  if (!linhasBrutas.length) {
    alert("Planilha vazia ou sem dados.");
    return;
  }

  // ---- 1) Verificação das datas de corte x competência ----
  const v = validarCompetenciaPlanilha(competencia, linhasBrutas);
  const pct = v.percentual === null ? null : v.percentual.toFixed(0) + "%";

  if (!v.aprovada) {
    await registrarLog("Importação rejeitada", {
      alvoTipo: "planilha",
      alvo: arquivo.name,
      competencia,
      detalhe: {
        motivo: "datas de corte desalinhadas com a competência",
        avaliadas: v.avaliadas,
        alinhadas: v.alinhadas,
        percentual: pct,
        exemplos: v.desalinhadas.slice(0, 10),
      },
    });
    alert(
      "Importação REJEITADA.\n\n" +
        "Competência selecionada: " + competenciaLabel(competencia) + "\n" +
        "Datas de corte alinhadas: " + v.alinhadas + " de " + v.avaliadas +
        " (" + pct + ") — é preciso mais da metade.\n\n" +
        "Exemplos fora do mês " + competencia.slice(5, 7) + "/" + competencia.slice(0, 4) + ":\n" +
        v.desalinhadas.slice(0, 5)
          .map((d) => "• " + d.nome + ": " + (dataIsoValida(d.valor) ? formatarDataBR(d.valor) : '"' + d.valor + '"') + " (" + d.motivo + ")")
          .join("\n") +
        "\n\nConfira se a planilha é desta competência ou selecione a competência correta.",
    );
    return;
  }

  // ---- 2) Confirmação ----
  const confirmou = await confirmarImportacao(arquivo, v);
  if (!confirmou) return;

  const resultado = await importarPlanilha(competencia, linhasBrutas);
  if (!resultado.ok) {
    alert("Erro: " + resultado.erro);
    return;
  }

  const criados = resultado.resultados.filter((r) => r.criado_convenio).length;

  await registrarLog("Importou planilha", {
    alvoTipo: "planilha",
    alvo: competenciaLabel(competencia),
    competencia,
    detalhe: {
      arquivo: arquivo.name,
      linhas: resultado.resultados.length,
      novos_convenios: criados,
      datas_alinhadas: v.alinhadas + "/" + v.avaliadas,
      desalinhadas: v.desalinhadas.length,
    },
  });

  alert(
    "Importação concluída: " +
      resultado.resultados.length +
      " linha(s) processada(s), " +
      criados +
      " convênio(s) novo(s) criado(s).",
  );
  await renderizar();
}

// ------------------------------------------------------------------
// Tela de confirmação da importação (<dialog>). Resolve true/false.
// ------------------------------------------------------------------
function confirmarImportacao(arquivo, v) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("dlg-importacao");
    const corpo = document.getElementById("dlg-importacao-corpo");
    const form = document.getElementById("form-importacao");
    const btnCancelar = document.getElementById("btn-cancelar-importacao");

    const verif =
      v.avaliadas === 0
        ? "Nenhuma data de corte para verificar (planilha sem datas)."
        : v.alinhadas + " de " + v.avaliadas + " datas de corte alinhadas (" +
          v.percentual.toFixed(0) + "%).";

    if (!dlg || typeof dlg.showModal !== "function") {
      resolve(window.confirm(
        "Importar \"" + arquivo.name + "\" na competência " +
          competenciaLabel(v.competencia) + "?\n" + verif,
      ));
      return;
    }

    let html =
      "<p>Competência de destino: <strong>" + escapar(competenciaLabel(v.competencia)) + "</strong></p>" +
      "<p>Arquivo: <strong>" + escapar(arquivo.name) + "</strong> — " + v.totalLinhas + " linha(s)</p>" +
      "<p>Verificação: " + escapar(verif) + "</p>";
    if (v.isentos) html += "<p class=\"dlg-texto\">" + v.isentos + " convênio(s) isento(s) (corte no mês anterior).</p>";
    if (v.semCorte) html += "<p class=\"dlg-texto\">" + v.semCorte + " linha(s) sem data de corte (não avaliadas).</p>";
    if (v.desalinhadas.length) {
      html += "<div class=\"dlg-aviso\"><strong>⚠️ " + v.desalinhadas.length +
        " convênio(s) com data de corte fora de " + v.competencia.slice(5, 7) + "/" + v.competencia.slice(0, 4) +
        " — serão importados assim:</strong><ul>" +
        v.desalinhadas.slice(0, 10).map((d) =>
          "<li>" + escapar(d.nome) + ": " + escapar(dataIsoValida(d.valor) ? formatarDataBR(d.valor) : d.valor) + " (" + d.motivo + ")</li>").join("") +
        (v.desalinhadas.length > 10 ? "<li>… e mais " + (v.desalinhadas.length - 10) + "</li>" : "") +
        "</ul></div>";
    }
    corpo.innerHTML = html;

    let feito = false;
    const fim = (ok) => {
      if (feito) return;
      feito = true;
      form.removeEventListener("submit", aoEnviar);
      btnCancelar.removeEventListener("click", aoCancelar);
      dlg.removeEventListener("close", aoFechar);
      if (dlg.open) dlg.close();
      resolve(ok);
    };
    const aoEnviar = (e) => { e.preventDefault(); fim(true); };
    const aoCancelar = () => fim(false);
    const aoFechar = () => fim(false); // ESC
    form.addEventListener("submit", aoEnviar);
    btnCancelar.addEventListener("click", aoCancelar);
    dlg.addEventListener("close", aoFechar);
    dlg.showModal();
    btnCancelar.focus(); // foco no Cancelar: Enter acidental não importa
  });
}

// ------------------------------------------------------------------
// Eventos
// ------------------------------------------------------------------
function bindEventos() {
  document.querySelectorAll("#abas-pendencias .tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document
        .querySelectorAll("#abas-pendencias .tab")
        .forEach((t) => t.classList.remove("ativa"));
      tab.classList.add("ativa");
      abaAtiva = tab.dataset.tab;
      renderizarPendencias();
      if (abaAtiva === "esteiras") abrirAbaEsteiras();
    });
  });

  const seletor = document.getElementById("seletor-competencia");
  if (seletor) {
    seletor.addEventListener("change", async (e) => {
      competenciaSelecionada = e.target.value;
      ordenacaoBase = { campo: null, direcao: 1 };
      await renderizar();
    });
  }

  // Ordenação da grade de pendências (vale para as 3 abas)
  document
    .querySelectorAll("#tabela-pendencias th[data-sort]")
    .forEach((th) => {
      th.addEventListener("click", () => {
        const campo = th.dataset.sort;
        if (ordenacaoPendencias.campo === campo) {
          ordenacaoPendencias.direcao *= -1;
        } else {
          ordenacaoPendencias = { campo, direcao: 1 };
        }
        renderizarPendencias();
      });
    });

  document.querySelectorAll("#tabela-base th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const campo = th.dataset.sort;
      if (ordenacaoBase.campo === campo) {
        ordenacaoBase.direcao = ordenacaoBase.direcao * -1;
      } else {
        ordenacaoBase.campo = campo;
        ordenacaoBase.direcao = 1;
      }
      renderizarBase();
    });
  });

  const fCampo = document.getElementById("filtro-campo-base");
  if (fCampo) fCampo.addEventListener("change", renderizarBase);

  const bNova = document.getElementById("btn-nova-competencia");
  const bNovo = document.getElementById("btn-novo-convenio");
  const bBaixar = document.getElementById("btn-baixar-planilha");
  const bUpload = document.getElementById("btn-upload");
  const inUpload = document.getElementById("input-upload");
  const bToggle = document.getElementById("btn-toggle-alertas");
  const busca = document.getElementById("busca-base");

  if (bNova) bNova.addEventListener("click", criarCompetencia);
  if (bNovo) bNovo.addEventListener("click", abrirModalNovoConvenio);
  if (bBaixar) bBaixar.addEventListener("click", baixarPlanilha);
  if (bUpload)
    bUpload.addEventListener("click", () => inUpload && inUpload.click());
  if (inUpload)
    inUpload.addEventListener("change", (e) => {
      if (!e.target.files.length) return;
      const arq = e.target.files[0];
      // Limpa o campo: escolher o MESMO arquivo de novo volta a disparar
      // o evento (e, portanto, a verificação completa).
      e.target.value = "";
      acionarUpload(arq);
    });
  if (bToggle)
    bToggle.addEventListener("click", () => {
      const lista = document.getElementById("lista-alertas");
      const visivel = lista.style.display !== "none";
      lista.style.display = visivel ? "none" : "block";
      bToggle.textContent = visivel ? "Mostrar" : "Ocultar";
    });
  if (busca) busca.addEventListener("input", renderizarBase);
}

// ------------------------------------------------------------------
// Util: escape de HTML (segurança contra XSS)
// ------------------------------------------------------------------
function escapar(texto) {
  if (texto === null || texto === undefined) return "";
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
