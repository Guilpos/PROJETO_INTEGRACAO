// ============================================================
// retornos-app.js — Análise de Retornos (sem backend Python)
// ------------------------------------------------------------
// Carregar DEPOIS de supabase-js.js, supabase.js e auth.js.
// Usa: clienteSupabase, accessToken, userIdAtual, obterPerfil (supabase.js)
// Expõe o objeto global RA, usado pelo script da página (index.html).
//
// Leitura do arquivo: Web Worker (analise-retornos/parser.worker.js)
// Escrita: RPCs SECURITY DEFINER (importar_retorno, excluir_lote_retorno,
//          salvar_molde_retorno). Leitura: filtros_retorno, resumo_retornos,
//          vw_registro_retornos, moldes_retorno. IA: Edge Function.
// ============================================================
(function () {
  "use strict";

  const CFG = {
    WORKER_URL: "./analise-retornos/parser.worker.js",
    FUNCAO_IA: "gerar-insight-retornos",
    TAMANHO_MAX_MB: 80,
  };
  const CHAVES = ["matricula", "valor_lancado", "valor_acatado", "critica"];
  const ROTULOS = {
    matricula: "Matrícula",
    valor_lancado: "Valor Lançado",
    valor_acatado: "Valor Acatado",
    critica: "Crítica",
  };
  const COR = { erro: "#e74c3c", ok: "#2ecc71", aviso: "#f39c12", info: "#3498db" };

  const estado = {
    perfil: null,
    filtros: { convenios: [], consignatarias: [], produtos: [] },
    importacao: null, // { worker, arquivo, contexto, cabecalho, resultado, payload }
  };

  // ---------------------------------------------------------------
  // Utilitários
  // ---------------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const int = (n) => Number(n || 0).toLocaleString("pt-BR");
  const alerta = (msg, cor) =>
    typeof mostrarAlerta === "function" ? mostrarAlerta(msg, cor) : console.warn(msg);

  function sessaoExpirada(err) {
    const t = `${err?.code || ""} ${err?.message || err || ""}`.toLowerCase();
    return t.includes("jwt expired") || t.includes("pgrst301") || t.includes("pgrst303") ||
           t.includes("invalid jwt") || t.includes("sessão ausente ou expirada");
  }

  // Traduz erros do banco (prefixos das RPCs) em mensagens para o usuário
  function mensagemErro(err, padrao = "Ocorreu um erro inesperado.") {
    if (!err) return padrao;
    if (sessaoExpirada(err))
      return "Sua sessão expirou. Recarregue o módulo pelo menu do sistema e tente novamente. Nada foi gravado.";
    const msg = String(err.message || err.erro || err || "");
    if (err.code === "23505" || msg.startsWith("Lote Duplicado")) return msg;
    if (msg.includes("Sem permissão")) return "Sem permissão para esta operação.";
    const m = /^[A-Z_]+:\s*(.+)$/.exec(msg);
    if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1);
    if (/failed to fetch|networkerror/i.test(msg)) return "Sem conexão com o servidor. Verifique a internet.";
    return msg || padrao;
  }

  function lerFiltros() {
    const sel = $("codigo_convenio");
    const convenios = sel.tomselect
      ? sel.tomselect.getValue().map(Number)
      : Array.from(sel.selectedOptions).map((o) => Number(o.value));
    const num = (id) => ($(id).value ? Number($(id).value) : null);
    return {
      convenios: convenios.filter((x) => Number.isSafeInteger(x) && x > 0),
      consignataria: num("consignataria"),
      produto: num("produto"),
      compIni: $("competencia_inicio").value || null,
      compFim: $("competencia_fim").value || null,
    };
  }
  const nomePorId = (lista, id) => (lista.find((x) => Number(x.id) === Number(id)) || {}).nome || String(id ?? "--");

  // ---------------------------------------------------------------
  // Perfil e permissões
  // ---------------------------------------------------------------
  function podeEditar() {
    const p = estado.perfil;
    return !!(p && p.ativo === true && (p.tipo_usuario === "admin" || p.tipo_usuario === "master"));
  }
  // Replicada da Agenda para uso futuro (sem tela nova nesta versão)
  function podeGerenciarUsuarios() {
    const p = estado.perfil;
    return !!(p && p.ativo === true && p.tipo_usuario === "master");
  }
  function aplicarPermissoes() {
    // .so-editor nasce oculto via CSS; só admin/master ativo enxerga
    document.querySelectorAll(".so-editor").forEach((el) => {
      el.style.setProperty("display", podeEditar() ? "" : "none", podeEditar() ? "" : "important");
      if (podeEditar()) el.classList.remove("so-editor");
    });
  }

  // ---------------------------------------------------------------
  // Filtros (RPC filtros_retorno)
  // ---------------------------------------------------------------
  async function carregarFiltros() {
    const { data, error } = await clienteSupabase.rpc("filtros_retorno");
    if (error) throw error;
    estado.filtros = {
      convenios: data?.convenios || [],
      consignatarias: data?.consignatarias || [],
      produtos: data?.produtos || [],
    };
    // Convênio: ativos ou com dados (inativos sem dados não aparecem)
    const convs = estado.filtros.convenios
      .filter((c) => c.ativo || c.tem_dados)
      .sort((a, b) => Number(a.id) - Number(b.id));
    const rotConv = (c) => `${c.id} - ${c.nome}${c.ativo ? "" : " (inativo)"}`;
    const sel = $("codigo_convenio");
    if (sel.tomselect) {
      const ts = sel.tomselect;
      ts.clear(true);
      ts.clearOptions();
      ts.addOptions(convs.map((c) => ({ value: String(c.id), text: rotConv(c) })));
      ts.refreshOptions(false);
    } else {
      sel.innerHTML = convs.map((c) => `<option value="${c.id}">${esc(rotConv(c))}</option>`).join("");
    }
    const preencher = (id, lista) => {
      $(id).innerHTML =
        '<option value="">-- Selecione --</option>' +
        lista.map((x) => `<option value="${x.id}">${esc(x.nome)}${x.ativo ? "" : " (inativo)"}</option>`).join("");
    };
    preencher("consignataria", estado.filtros.consignatarias);
    preencher("produto", estado.filtros.produtos);

    // O painel de Registro tirou um "retrato" dos selects ao carregar: atualiza
    if (typeof REG_NOMES !== "undefined") {
      const refaz = (mapa, lista, rot) => { mapa.clear(); lista.forEach((x) => mapa.set(String(x.id), rot(x))); };
      refaz(REG_NOMES.convenio, convs, rotConv);
      refaz(REG_NOMES.banco, estado.filtros.consignatarias, (x) => x.nome);
      refaz(REG_NOMES.produto, estado.filtros.produtos, (x) => x.nome);
    }
  }

  // ---------------------------------------------------------------
  // Dashboard (RPC resumo_retornos) + adaptadores para o front existente
  // ---------------------------------------------------------------
  function adaptarCards(obj) {
    return Object.values(obj || {}).sort((a, b) =>
      String(a.competencia_ref || "").localeCompare(String(b.competencia_ref || "")),
    );
  }
  function adaptarTendencia(linhas) {
    const meses = [];
    const idx = new Map();
    const t = { labels: meses, aceitos: [], parciais: [], rejeitados: [], aceitos_valor: [], parciais_valor: [], rejeitados_valor: [] };
    [...(linhas || [])]
      .sort((a, b) => String(a.competencia).localeCompare(String(b.competencia)))
      .forEach((l) => {
        if (!idx.has(l.mes_ano)) {
          idx.set(l.mes_ano, meses.length);
          meses.push(l.mes_ano);
          for (const k of Object.keys(t)) if (k !== "labels") t[k].push(0);
        }
        const i = idx.get(l.mes_ano);
        const st = String(l.status || "").toUpperCase();
        const serie = st.includes("INTEGRAL") ? "aceitos" : st.includes("PARCIAL") ? "parciais" : "rejeitados";
        t[serie][i] += Number(l.quantidade || 0);
        t[serie + "_valor"][i] = Math.round((t[serie + "_valor"][i] + Number(l.valor_financeiro || 0)) * 100) / 100;
      });
    return t;
  }
  function paramsResumo(f) {
    return {
      p_convenio_ids: f.convenios,
      p_consignataria_id: f.consignataria,
      p_produto_id: f.produto,
      p_comp_inicio: f.compIni,
      p_comp_fim: f.compFim,
      p_tendencia_todos_meses: false,
    };
  }
  async function buscarResumo() {
    const f = lerFiltros();
    if (!f.convenios.length) throw new Error("CONVENIO_OBRIGATORIO: selecione ao menos um Convênio.");
    if (f.compIni && f.compFim && f.compFim < f.compIni)
      throw new Error("PERIODO_INVALIDO: a competência final é anterior à inicial.");
    const { data, error } = await clienteSupabase.rpc("resumo_retornos", paramsResumo(f));
    if (error) throw error;
    return {
      titulo_base: data?.titulo_base,
      cards_arquivos: adaptarCards(data?.cards_arquivos),
      grafico_tendencia: adaptarTendencia(data?.tendencia),
    };
  }

  // ---------------------------------------------------------------
  // IA (Edge Function: busca os números no banco com os filtros)
  // ---------------------------------------------------------------
  async function gerarInsight() {
    if (!podeEditar()) throw new Error("Sem permissão para esta operação.");
    const f = lerFiltros();
    const r = await fetch(`${SUPABASE_URL}/functions/v1/${CFG.FUNCAO_IA}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({
        convenio_ids: f.convenios,
        consignataria_id: f.consignataria,
        produto_id: f.produto,
        comp_inicio: f.compIni,
        comp_fim: f.compFim,
      }),
    });
    let corpo = {};
    try { corpo = await r.json(); } catch (e) { /* sem corpo */ }
    if (r.status === 401) throw new Error("Sessão ausente ou expirada.");
    if (r.status === 429) throw new Error(corpo.erro || "Limite de resumos por hora atingido.");
    if (!r.ok) throw new Error(corpo.erro || "Erro ao gerar o resumo.");
    return corpo; // { status: 'novo'|'cache'|'erro', insight }
  }

  // ---------------------------------------------------------------
  // Registro de Uploads (view vw_registro_retornos)
  // ---------------------------------------------------------------
  async function lotesExcluidos() {
    const { data, error } = await clienteSupabase
      .from("vw_registro_retornos").select("lote_id").eq("tipo_acao", "exclusao").not("lote_id", "is", null);
    if (error) throw error;
    return [...new Set((data || []).map((x) => x.lote_id))];
  }
  function adaptarItemRegistro(r) {
    return {
      id: r.id,
      lote_id: r.lote_id,
      codigo_convenio: r.convenio_id,
      consignataria: r.consignataria_id != null ? String(r.consignataria_id) : "",
      produto: r.produto_id != null ? String(r.produto_id) : "",
      competencia: r.competencia,
      arquivos: r.nome_arquivo ? [r.nome_arquivo] : [],
      criado_em: r.horario,
      linhas: r.linhas_totais,
      usuario_nome: r.usuario_nome,
      convenio_nome: r.convenio_nome,
    };
  }
  async function buscarRegistro({ busca = "", offset = 0, limite = 30 } = {}) {
    const excluidos = await lotesExcluidos();
    let q = clienteSupabase
      .from("vw_registro_retornos")
      .select("id,horario,usuario_nome,competencia,lote_id,convenio_id,convenio_nome,consignataria_id,consignataria_nome,produto_id,produto_nome,nome_arquivo,linhas_totais", { count: "exact" })
      .eq("tipo_acao", "upload")
      .order("horario", { ascending: false })
      .range(offset, offset + limite - 1);
    if (excluidos.length) q = q.not("lote_id", "in", `(${excluidos.join(",")})`);
    const termo = String(busca || "").replace(/[,()*%\\]/g, " ").trim();
    if (termo) {
      const like = `*${termo}*`;
      const conds = ["convenio_nome", "consignataria_nome", "produto_nome", "nome_arquivo", "usuario_nome", "competencia"]
        .map((c) => `${c}.ilike.${like}`);
      if (/^\d+$/.test(termo)) conds.push(`convenio_id.eq.${termo}`);
      q = q.or(conds.join(","));
    }
    const { data, error, count } = await q;
    if (error) throw error;
    return { itens: (data || []).map(adaptarItemRegistro), total: count || 0 };
  }

  // ---------------------------------------------------------------
  // Exclusão de lote: acha o lote pelos 4 filtros e exclui por lote_id
  // ---------------------------------------------------------------
  async function excluirLotePorFiltros(botao) {
    if (!podeEditar()) return alerta("Sem permissão para esta operação.", COR.erro);
    const f = lerFiltros();
    if (f.convenios.length !== 1 || !f.consignataria || !f.produto || !f.compIni)
      return alerta("Para excluir, selecione UM Convênio, a Consignatária, o Produto e a Competência Inicial.", COR.aviso);

    const original = botao.textContent;
    botao.disabled = true;
    botao.textContent = "Localizando lote...";
    try {
      const excluidos = await lotesExcluidos();
      let q = clienteSupabase
        .from("vw_registro_retornos")
        .select("lote_id,horario,usuario_nome,nome_arquivo,linhas_totais,convenio_nome,consignataria_nome,produto_nome,competencia")
        .eq("tipo_acao", "upload").eq("convenio_id", f.convenios[0])
        .eq("consignataria_id", f.consignataria).eq("produto_id", f.produto)
        .eq("competencia", f.compIni).order("horario", { ascending: false }).limit(1);
      if (excluidos.length) q = q.not("lote_id", "in", `(${excluidos.join(",")})`);
      const { data, error } = await q;
      if (error) throw error;
      const lote = data && data[0];
      if (!lote) return alerta("Nenhum lote encontrado para essa combinação de filtros.", COR.aviso);

      const quando = lote.horario ? new Date(lote.horario).toLocaleString("pt-BR") : "--";
      const msg =
        "ATENÇÃO! O lote abaixo será apagado permanentemente:\n\n" +
        `Convênio: ${lote.convenio_nome}\nBanco: ${lote.consignataria_nome}\nProduto: ${lote.produto_nome}\n` +
        `Competência: ${lote.competencia}\nArquivo: ${lote.nome_arquivo || "--"}\n` +
        `Importado em: ${quando} por ${lote.usuario_nome || "--"}\nCasos: ${int(lote.linhas_totais)}\n\nDeseja continuar?`;
      if (!confirm(msg)) return;

      botao.textContent = "Excluindo...";
      const { data: r, error: e2 } = await clienteSupabase.rpc("excluir_lote_retorno", { p_lote_id: lote.lote_id });
      if (e2) throw e2;
      alerta(`Lote excluído: ${int(r.total_casos)} casos em ${int(r.qtd_grupos)} grupos.`, COR.ok);
      await carregarFiltros().catch(() => {});
      if (typeof carregarDashboard === "function") carregarDashboard();
      if (typeof registroMarcarDesatualizado === "function") registroMarcarDesatualizado();
    } catch (err) {
      console.error("Exclusão:", err);
      alerta(mensagemErro(err, "Erro ao excluir o lote."), COR.erro);
    } finally {
      botao.disabled = false;
      botao.textContent = original;
    }
  }

  // ---------------------------------------------------------------
  // Importação: modal (amostra → molde → validação → confirmação)
  // ---------------------------------------------------------------
  function garantirModal() {
    if ($("ra-modal")) return;
    const css = document.createElement("style");
    css.textContent = `
      #ra-modal{position:fixed;inset:0;z-index:3000;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;padding:16px}
      #ra-modal .ra-caixa{background:var(--card-grafico,#fff);color:var(--texto-1,#222);border:1px solid var(--borda-card,#ddd);border-radius:16px;width:min(1000px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.35)}
      #ra-modal header,#ra-modal footer{padding:14px 18px;border-bottom:1px solid var(--borda-card,#ddd);display:flex;gap:10px;align-items:center;justify-content:space-between}
      #ra-modal footer{border-top:1px solid var(--borda-card,#ddd);border-bottom:0;justify-content:flex-end;flex-wrap:wrap}
      #ra-modal .ra-corpo{padding:14px 18px;overflow:auto;font-size:13px}
      #ra-modal h5{margin:0;font-size:16px}
      #ra-modal .ra-sub{font-size:12px;color:var(--texto-3,#777)}
      #ra-modal table{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0 12px}
      #ra-modal th,#ra-modal td{border:1px solid var(--borda-card,#ddd);padding:4px 6px;white-space:nowrap;text-align:left}
      #ra-modal th.ra-chave{background:rgba(52,152,219,.18)}
      #ra-modal .ra-tabwrap{overflow:auto;max-height:260px}
      #ra-modal .ra-grade{display:grid;grid-template-columns:repeat(4,minmax(150px,1fr));gap:10px;margin:8px 0}
      #ra-modal select{width:100%;padding:4px;border-radius:6px;border:1px solid var(--borda-card,#ccc);background:var(--input-arquivo-bg,#fff);color:var(--texto-1,#222)}
      #ra-modal .ra-btn{border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer}
      #ra-modal .ra-btn:disabled{opacity:.5;cursor:not-allowed}
      #ra-modal .ra-prim{background:#3498db;color:#fff}#ra-modal .ra-ok{background:#2ecc71;color:#fff}#ra-modal .ra-sec{background:#95a5a6;color:#fff}
      #ra-modal .ra-msg{padding:8px 10px;border-radius:8px;margin:8px 0;color:#fff}
      #ra-modal .ra-kpis{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0}
      #ra-modal .ra-kpi{border:1px solid var(--borda-card,#ddd);border-radius:10px;padding:8px 12px;min-width:150px}
      #ra-modal .ra-kpi b{display:block;font-size:15px}
      #ra-modal ul.ra-pend{max-height:200px;overflow:auto;margin:4px 0;padding-left:18px}
      #ra-modal progress{width:100%}`;
    document.head.appendChild(css);
    const m = document.createElement("div");
    m.id = "ra-modal";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.innerHTML = `<div class="ra-caixa">
        <header><div><h5>Importar arquivo de retorno</h5><div class="ra-sub" id="ra-contexto"></div></div>
          <button class="ra-btn ra-sec" id="ra-fechar" type="button">✕</button></header>
        <div class="ra-corpo" id="ra-corpo"></div>
        <footer>
          <label class="ra-sub" id="ra-lbl-salvar" style="margin-right:auto;display:none"><input type="checkbox" id="ra-salvar-molde" checked> Salvar este molde para o Convênio + Consignatária</label>
          <button class="ra-btn ra-sec" id="ra-cancelar" type="button">Cancelar</button>
          <button class="ra-btn ra-prim" id="ra-validar" type="button" disabled>Validar arquivo</button>
          <button class="ra-btn ra-ok" id="ra-confirmar" type="button" disabled style="display:none">Confirmar importação</button>
        </footer></div>`;
    document.body.appendChild(m);
    $("ra-fechar").onclick = fecharImportacao;
    $("ra-cancelar").onclick = fecharImportacao;
    $("ra-validar").onclick = validarArquivo;
    $("ra-confirmar").onclick = confirmarImportacao;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && m.style.display === "flex" && !estado.importacao?.enviando) fecharImportacao();
    });
  }
  const corpo = (html) => ($("ra-corpo").innerHTML = html);
  const msgModal = (texto, cor) => `<div class="ra-msg" style="background:${cor}">${esc(texto)}</div>`;

  function fecharImportacao() {
    const imp = estado.importacao;
    if (imp?.enviando) return;
    if (imp?.worker) imp.worker.terminate(); // libera toda a memória do arquivo
    estado.importacao = null;
    if ($("ra-modal")) $("ra-modal").style.display = "none";
  }

  async function abrirImportacao() {
    if (!podeEditar()) return alerta("Sem permissão para esta operação.", COR.erro);
    const input = $("arquivo");
    const arquivo = input.files && input.files[0];
    if (!arquivo) return alerta("Por favor, anexe um arquivo antes de processar.", COR.erro);
    if (input.files.length > 1) return alerta("Envie apenas 1 arquivo por vez.", COR.erro);
    const ext = arquivo.name.split(".").pop().toLowerCase();
    if (!["csv", "xlsx"].includes(ext)) return alerta("Formato não suportado: use .csv ou .xlsx.", COR.erro);
    if (arquivo.size > CFG.TAMANHO_MAX_MB * 1024 * 1024)
      return alerta(`Arquivo acima de ${CFG.TAMANHO_MAX_MB} MB.`, COR.erro);

    const f = lerFiltros();
    if (f.convenios.length !== 1 || !f.consignataria || !f.produto || !f.compIni)
      return alerta("Para importar, selecione UM Convênio, a Consignatária, o Produto e a Competência Inicial.", COR.aviso);
    if (f.compFim && f.compFim !== f.compIni)
      return alerta("Para importar, deixe a Competência Final vazia (o arquivo é de um único mês).", COR.aviso);
    const conv = estado.filtros.convenios.find((c) => Number(c.id) === f.convenios[0]);
    const cons = estado.filtros.consignatarias.find((c) => Number(c.id) === f.consignataria);
    const prod = estado.filtros.produtos.find((c) => Number(c.id) === f.produto);
    if (!conv?.ativo || !cons?.ativo || !prod?.ativo)
      return alerta("Convênio, Consignatária ou Produto inativo: não é possível importar.", COR.erro);

    garantirModal();
    fecharImportacao();
    const contexto = { convenioId: conv.id, consignatariaId: cons.id, produtoId: prod.id, competencia: f.compIni,
                       rotulo: `${conv.id} - ${conv.nome} · ${cons.nome} · ${prod.nome} · ${f.compIni.slice(5)}/${f.compIni.slice(0, 4)}` };
    $("ra-contexto").textContent = `${arquivo.name} — ${contexto.rotulo}`;
    $("ra-validar").disabled = true;
    $("ra-validar").style.display = "";
    $("ra-confirmar").style.display = "none";
    $("ra-lbl-salvar").style.display = "none";
    $("ra-modal").style.display = "flex";
    corpo(`<p>⏳ Lendo o arquivo (${(arquivo.size / 1048576).toFixed(1)} MB)... Arquivos grandes podem levar alguns segundos.</p>`);

    // Molde salvo para Convênio + Consignatária (leitura liberada a usuários ativos)
    let moldeSalvo = null;
    try {
      const { data } = await clienteSupabase.from("moldes_retorno").select("mapeamento")
        .eq("convenio_id", conv.id).eq("consignataria_id", cons.id).maybeSingle();
      moldeSalvo = data?.mapeamento || null;
    } catch (e) { console.warn("Molde não carregado:", e); }

    let worker;
    try {
      worker = new Worker(CFG.WORKER_URL, { type: "module" });
    } catch (e) {
      corpo(msgModal("Este navegador não suporta o leitor de arquivos. Use Chrome, Edge ou Firefox atualizados.", COR.erro));
      return;
    }
    estado.importacao = { worker, arquivo, contexto, moldeSalvo };
    worker.onerror = (e) => corpo(msgModal("Falha ao iniciar o leitor de arquivos: " + (e.message || "erro desconhecido"), COR.erro));
    worker.onmessage = ({ data }) => tratarMensagemWorker(data);
    worker.postMessage({ tipo: "amostra", arquivo, moldeSalvo });
  }

  function tratarMensagemWorker(d) {
    const imp = estado.importacao;
    if (!imp) return;
    if (d.tipo === "erro") {
      corpo(msgModal(d.mensagem, COR.erro));
      $("ra-validar").disabled = true;
    } else if (d.tipo === "amostra") {
      imp.cabecalho = d.cabecalho;
      renderizarAmostra(d);
    } else if (d.tipo === "progresso") {
      const p = $("ra-progresso");
      if (p) { p.max = d.total; p.value = d.feito; }
    } else if (d.tipo === "resultado") {
      imp.resultado = d;
      renderizarResultado(d);
    }
  }

  function renderizarAmostra(d) {
    const imp = estado.importacao;
    const opc = (sel) =>
      '<option value="">— não mapeada —</option>' +
      d.cabecalho.map((c, i) => `<option value="${i}" ${String(sel) === String(i) ? "selected" : ""}>${esc(c || `(coluna ${i + 1} sem nome)`)}</option>`).join("");
    const grade = CHAVES.map((k) =>
      `<div><label><b>${ROTULOS[k]}</b></label><select data-chave="${k}" class="ra-molde">${opc(d.moldeSugerido[k])}</select></div>`).join("");
    const chavePorCol = {};
    CHAVES.forEach((k) => { if (d.moldeSugerido[k] != null) chavePorCol[d.moldeSugerido[k]] = k; });
    const th = d.cabecalho.map((c, i) => `<th class="${chavePorCol[i] ? "ra-chave" : ""}" data-col="${i}">${esc(c)}</th>`).join("");
    const tr = d.amostra.map((r) => `<tr>${d.cabecalho.map((_, i) => `<td>${esc(r[i])}</td>`).join("")}</tr>`).join("");
    const encontradas = Object.keys(d.moldeSugerido).length;
    corpo(`
      <p class="ra-sub">Cabeçalho localizado na linha ${d.linhaCabecalho} · ${int(d.totalLinhas)} linhas abaixo dele.
        ${imp.moldeSalvo ? "Molde salvo aplicado." : "Sugestão automática pelo nome das colunas."}
        As demais colunas do arquivo são ignoradas.</p>
      ${encontradas < 4 ? msgModal("Nem todas as colunas-chave foram reconhecidas. Indique-as abaixo.", COR.aviso) : ""}
      <div class="ra-grade">${grade}</div>
      <div id="ra-aviso-molde"></div>
      <div class="ra-tabwrap"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>
      <p class="ra-sub">Amostra: primeiras ${d.amostra.length} linhas. Colunas destacadas = colunas-chave.</p>`);
    document.querySelectorAll(".ra-molde").forEach((s) => (s.onchange = conferirMolde));
    $("ra-lbl-salvar").style.display = "";
    conferirMolde();
  }

  function moldeAtual() {
    const m = {};
    document.querySelectorAll(".ra-molde").forEach((s) => { if (s.value !== "") m[s.dataset.chave] = Number(s.value); });
    return m;
  }
  function conferirMolde() {
    const m = moldeAtual();
    const faltam = CHAVES.filter((k) => m[k] == null).map((k) => ROTULOS[k]);
    const idx = Object.values(m);
    const repetida = idx.length !== new Set(idx).size;
    document.querySelectorAll("#ra-corpo th[data-col]").forEach((th) =>
      th.classList.toggle("ra-chave", idx.includes(Number(th.dataset.col))));
    $("ra-aviso-molde").innerHTML = repetida
      ? msgModal("A mesma coluna foi escolhida para mais de uma chave.", COR.erro)
      : faltam.length ? msgModal("Faltam mapear: " + faltam.join(", "), COR.aviso) : "";
    $("ra-validar").disabled = repetida || faltam.length > 0;
  }

  function validarArquivo() {
    const imp = estado.importacao;
    if (!imp) return;
    imp.molde = moldeAtual();
    $("ra-validar").disabled = true;
    $("ra-confirmar").style.display = "none";
    const grade = $("ra-corpo").querySelector(".ra-grade");
    if (grade) grade.querySelectorAll("select").forEach((s) => (s.disabled = true));
    $("ra-corpo").insertAdjacentHTML("beforeend", `<div id="ra-proc"><p>⏳ Validando e agregando...</p><progress id="ra-progresso"></progress></div>`);
    imp.worker.postMessage({ tipo: "processar", molde: imp.molde });
  }

  function renderizarResultado(r) {
    const imp = estado.importacao;
    const t = r.totais;
    const linhasGrupo = r.linhas.map((g) =>
      `<tr><td>${esc(g.status_acatamento)}</td><td>${esc(g.critica || "—")}</td><td style="text-align:right">${int(g.qtd_casos)}</td>
       <td style="text-align:right">${brl(g.valor_lancado)}</td><td style="text-align:right">${brl(g.valor_acatado)}</td></tr>`).join("");
    const pend = r.pendencias.map((p) => `<li>Linha ${p.linha}: ${esc(p.motivos.join("; "))}</li>`).join("");
    let bloqueio = "";
    if (r.totalPendencias > 0)
      bloqueio = msgModal(`${int(r.totalPendencias)} linha(s) com pendência bloqueante. Corrija o arquivo (ou o mapeamento) e tente de novo.`, COR.erro);
    else if (!r.linhas.length) bloqueio = msgModal("Nenhuma linha válida encontrada no arquivo.", COR.erro);
    else if (r.linhas.length > 1000) bloqueio = msgModal("O arquivo gerou mais de 1.000 grupos (limite da importação).", COR.erro);

    $("ra-proc").outerHTML = `
      <hr>
      <div class="ra-kpis">
        <div class="ra-kpi">Casos válidos<b>${int(t.casos)}</b></div>
        <div class="ra-kpi">Total lançado<b>${brl(t.valor_lancado)}</b></div>
        <div class="ra-kpi">Total processado<b>${brl(t.valor_processado)}</b></div>
        <div class="ra-kpi">Valor aceito<b>${brl(t.valor_aceito)}</b></div>
        <div class="ra-kpi">Taxa de aceitação<b>${t.taxa_aceitacao.toLocaleString("pt-BR")}%</b></div>
      </div>
      <p class="ra-sub">${int(r.lidas)} linhas lidas · ${int(r.vazias)} vazias ignoradas · ${r.linhas.length} grupos
        ${r.linhasComAviso ? ` · ${int(r.linhasComAviso)} com valor arredondado (mais de 2 casas)` : ""}</p>
      ${bloqueio}
      ${pend ? `<b>Pendências${r.totalPendencias > r.pendencias.length ? ` (primeiras ${r.pendencias.length} de ${int(r.totalPendencias)})` : ""}:</b><ul class="ra-pend">${pend}</ul>` : ""}
      ${r.linhas.length ? `<b>Grupos que serão gravados:</b><div class="ra-tabwrap"><table>
        <thead><tr><th>Status</th><th>Crítica</th><th>Casos</th><th>Lançado</th><th>Acatado</th></tr></thead>
        <tbody>${linhasGrupo}</tbody></table></div>` : ""}`;

    const grade = $("ra-corpo").querySelector(".ra-grade");
    if (grade) grade.querySelectorAll("select").forEach((s) => (s.disabled = false));
    $("ra-validar").textContent = "Validar novamente";
    $("ra-validar").disabled = false;
    if (!r.bloqueado) {
      imp.payload = {
        p_convenio_id: imp.contexto.convenioId,
        p_consignataria_id: imp.contexto.consignatariaId,
        p_produto_id: imp.contexto.produtoId,
        p_competencia: imp.contexto.competencia,
        p_linhas: r.linhas,
        p_meta: { nome_arquivo: imp.arquivo.name, tamanho_bytes: imp.arquivo.size, formato: r.formato, duracao_ms: r.duracao_ms },
      };
      $("ra-confirmar").style.display = "";
      $("ra-confirmar").disabled = false;
    } else {
      imp.payload = null;
    }
  }

  async function confirmarImportacao() {
    const imp = estado.importacao;
    if (!imp?.payload) return;
    imp.enviando = true;
    ["ra-confirmar", "ra-validar", "ra-cancelar", "ra-fechar"].forEach((id) => ($(id).disabled = true));
    $("ra-confirmar").textContent = "Gravando...";
    try {
      const { data, error } = await clienteSupabase.rpc("importar_retorno", imp.payload);
      if (error) throw error;

      // Molde: melhor esforço (falha aqui não desfaz a importação)
      if ($("ra-salvar-molde").checked) {
        const mapeamento = {};
        CHAVES.forEach((k) => (mapeamento[k] = imp.cabecalho[imp.molde[k]]));
        const { error: em } = await clienteSupabase.rpc("salvar_molde_retorno", {
          p_convenio_id: imp.contexto.convenioId,
          p_consignataria_id: imp.contexto.consignatariaId,
          p_mapeamento: mapeamento,
        });
        if (em) console.warn("Molde não salvo:", em);
      }

      imp.enviando = false;
      fecharImportacao();
      $("arquivo").value = "";
      alerta(`Upload concluído: ${int(data.total_casos)} casos em ${int(data.qtd_grupos)} grupos.`, COR.ok);
      await carregarFiltros().catch(() => {});
      if (typeof carregarDashboard === "function") carregarDashboard();
      if (typeof registroMarcarDesatualizado === "function") registroMarcarDesatualizado();
    } catch (err) {
      console.error("Importação:", err);
      imp.enviando = false;
      ["ra-cancelar", "ra-fechar", "ra-validar"].forEach((id) => ($(id).disabled = false));
      $("ra-confirmar").textContent = "Confirmar importação";
      $("ra-confirmar").disabled = sessaoExpirada(err) ? false : true; // sessão: permite tentar de novo após renovar
      $("ra-corpo").insertAdjacentHTML("afterbegin", msgModal(mensagemErro(err, "Erro ao gravar a importação."), COR.erro));
      $("ra-corpo").scrollTop = 0;
    }
  }

  // ---------------------------------------------------------------
  // Inicialização
  // ---------------------------------------------------------------
  async function iniciar() {
    if (typeof clienteSupabase === "undefined" || !accessToken || !userIdAtual) {
      const area = $("area-cards");
      if (area) area.innerHTML = `<div style="width:100%;text-align:center;padding:50px;color:var(--texto-4)">
          <h4 style="color:#e74c3c">Sessão não encontrada</h4><p>Abra a Análise de Retornos pelo menu do sistema.</p></div>`;
      const b = $("btn-buscar");
      if (b) b.disabled = true;
      return;
    }
    try {
      estado.perfil = await obterPerfil(userIdAtual);
    } catch (e) { estado.perfil = null; }
    if (!estado.perfil || estado.perfil.ativo !== true) {
      alerta("Usuário inativo ou sem perfil. Procure um administrador.", COR.erro);
      const b = $("btn-buscar");
      if (b) b.disabled = true;
      return;
    }
    aplicarPermissoes();
    try {
      await carregarFiltros();
    } catch (e) {
      console.error("Filtros:", e);
      alerta(mensagemErro(e, "Não foi possível carregar os filtros."), COR.erro);
    }
  }

  window.RA = {
    // usados pelo index.html
    abrirImportacao, excluirLotePorFiltros, buscarResumo, gerarInsight, buscarRegistro,
    podeEditar, podeGerenciarUsuarios, mensagemErro, esc,
    // expostos para teste/diagnóstico
    _adaptarCards: adaptarCards, _adaptarTendencia: adaptarTendencia, _adaptarItemRegistro: adaptarItemRegistro,
    estado,
  };
  window.podeGerenciarUsuarios = podeGerenciarUsuarios;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
