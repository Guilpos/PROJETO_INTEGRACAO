// ============================================================
// esteiras.js — aba "Esteiras Para Lançamento"
// Tabela: esteiras_lancamento (id, nome). Independe de competência.
// Uma operação por vez: adicionar, editar OU excluir.
// ============================================================
let esteiras = [];
let esteiraEmEdicao = null; // null | id | "nova"
let esteirasCarregadas = false;
let esteiraOcupada = false; // evita duplo clique durante a gravação

const podeEditarEsteiras = () => !perfilAtual || podeEditar(perfilAtual);

// Para a BUSCA: ignora acentos e maiúsculas
function chaveBusca(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

async function carregarEsteiras() {
  const { data, error } = await clienteSupabase
    .from("esteiras_lancamento")
    .select("id, nome")
    .order("nome");
  if (error) {
    console.error(error);
    alert("Não foi possível carregar as esteiras: " + error.message);
    return;
  }
  esteiras = data || [];
  esteirasCarregadas = true;
}

// Chamada ao abrir a aba: busca os dados atualizados e desenha
async function abrirAbaEsteiras() {
  esteiraEmEdicao = null;
  renderizarEsteiras();
  await carregarEsteiras();
  renderizarEsteiras();
}

function renderizarEsteiras() {
  const tbody = document.querySelector("#tabela-esteiras tbody");
  const termo = chaveBusca(document.getElementById("busca-esteira").value.trim());
  const editavel = podeEditarEsteiras();
  document.getElementById("btn-nova-esteira").disabled = !editavel;

  const visiveis = esteiras.filter((e) => chaveBusca(e.nome).includes(termo));
  document.getElementById("contador-esteiras").textContent =
    visiveis.length + " de " + esteiras.length + " esteira(s)";

  const linhaEdicao = (nome) =>
    '<tr><td><input type="text" id="input-esteira" style="width:100%" value="' +
    escapar(nome) + '" placeholder="Nome da esteira"></td>' +
    '<td class="acoes-esteira"><button class="btn btn-primary" data-acao="salvar">Salvar</button> ' +
    '<button class="btn" data-acao="cancelar">Cancelar</button></td></tr>';

  let html = esteiraEmEdicao === "nova" ? linhaEdicao("") : "";
  visiveis.forEach((e) => {
    if (e.id === esteiraEmEdicao) {
      html += linhaEdicao(e.nome);
      return;
    }
    const botoes = editavel
      ? '<button class="btn" data-acao="editar" data-id="' + e.id + '">✏️ Editar</button> ' +
        '<button class="btn" data-acao="excluir" data-id="' + e.id + '">🗑 Excluir</button>'
      : "";
    html += "<tr><td>" + escapar(e.nome) + '</td><td class="acoes-esteira">' + botoes + "</td></tr>";
  });
  if (!html) {
    html = '<tr><td colspan="2">' +
      (esteirasCarregadas ? "Nenhuma esteira encontrada." : "Carregando...") + "</td></tr>";
  }
  tbody.innerHTML = html;

  const input = document.getElementById("input-esteira");
  if (input) input.focus();
}

async function salvarEsteira() {
  if (esteiraOcupada || !podeEditarEsteiras()) return;
  const nome = document.getElementById("input-esteira").value.trim();
  if (!nome) {
    alert("Informe o nome da esteira.");
    return;
  }
  const nova = esteiraEmEdicao === "nova";
  const anterior = nova ? null : esteiras.find((e) => e.id === esteiraEmEdicao);
  if (anterior && anterior.nome === nome) {
    esteiraEmEdicao = null;
    renderizarEsteiras();
    return;
  }

  esteiraOcupada = true;
  try {
    const tabela = clienteSupabase.from("esteiras_lancamento");
    const { data, error } = nova
      ? await tabela.insert({ nome }).select()
      : await tabela.update({ nome }).eq("id", anterior.id).select();

    if (error) {
      alert(error.code === "23505"
        ? "Já existe uma esteira com esse nome."
        : "Erro ao salvar: " + error.message);
      return;
    }
    if (!data || !data.length) {
      alert("Nada foi alterado: a esteira não existe mais ou você não tem permissão.");
      return;
    }
    await registrarLog(nova ? "Adicionou esteira" : "Editou esteira", {
      alvoTipo: "esteira",
      alvo: nome,
      detalhe: { de: anterior ? anterior.nome : null, para: nome },
    });
    esteiraEmEdicao = null;
    await carregarEsteiras();
    renderizarEsteiras();
  } finally {
    esteiraOcupada = false;
  }
}

async function excluirEsteira(id) {
  if (esteiraOcupada || !podeEditarEsteiras()) return;
  const esteira = esteiras.find((e) => e.id === id);
  if (!esteira) return;
  if (!window.confirm('Excluir a esteira "' + esteira.nome + '"?')) return;

  esteiraOcupada = true;
  try {
    const { data, error } = await clienteSupabase
      .from("esteiras_lancamento")
      .delete()
      .eq("id", id)
      .select();
    if (error) {
      alert("Erro ao excluir: " + error.message);
      return;
    }
    if (!data || !data.length) {
      alert("Nada foi excluído: a esteira não existe mais ou você não tem permissão.");
    } else {
      await registrarLog("Excluiu esteira", { alvoTipo: "esteira", alvo: esteira.nome });
    }
    await carregarEsteiras();
    renderizarEsteiras();
  } finally {
    esteiraOcupada = false;
  }
}

// ---- Eventos ----
document.getElementById("busca-esteira").addEventListener("input", () => {
  esteiraEmEdicao = null;
  renderizarEsteiras();
});

document.getElementById("btn-nova-esteira").addEventListener("click", () => {
  esteiraEmEdicao = "nova";
  renderizarEsteiras();
});

document.querySelector("#tabela-esteiras tbody").addEventListener("click", (ev) => {
  const botao = ev.target.closest("button[data-acao]");
  if (!botao) return;
  const { acao, id } = botao.dataset;
  if (acao === "salvar") salvarEsteira();
  else if (acao === "excluir") excluirEsteira(Number(id));
  else {
    esteiraEmEdicao = acao === "editar" ? Number(id) : null;
    renderizarEsteiras();
  }
});

document.querySelector("#tabela-esteiras tbody").addEventListener("keydown", (ev) => {
  if (ev.target.id !== "input-esteira") return;
  if (ev.key === "Enter") salvarEsteira();
  if (ev.key === "Escape") {
    esteiraEmEdicao = null;
    renderizarEsteiras();
  }
});
