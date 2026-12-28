(() => {
  const EXCEL = '.xlsx,.xls';
  const PARCELAS = ['CPF', 'matrícula', 'parcela 100', 'parcela 70', 'parcela 30'];
  const FERRAMENTAS = [
    { id: 'divisor', nome: 'Dividir arquivo', resumo: 'Uma planilha em várias partes',
      descricao: 'Divide a planilha em partes iguais. As linhas que sobram ficam na última parte. Em arquivo de INSS, confere antes se há células vazias.',
      modelos: [['Colunas do arquivo de INSS', ['NR. OPER.', 'CPF', 'CLIENTE', 'VLR.PARC', 'EMPREGADOR', 'PROPOSTA', 'MATRICULA/BENEFÍCIO', 'PRAZO']]],
      arquivos: [{ id: 'arquivo', rotulo: 'Planilha para dividir', aceita: EXCEL + ',.csv' }],
      opcoes: [{ id: 'nome', rotulo: 'Nome dos arquivos gerados', tipo: 'text', valor: '', exemplo: 'Ex.: GOV_PARANA_CARTAO', maximo: 100 },
        { id: 'partes', rotulo: 'Quantidade de partes', tipo: 'number', valor: 38 },
        { id: 'inss', rotulo: 'É arquivo de INSS?', escolhas: [['sim', 'Sim'], ['nao', 'Não']] }],
      acao: 'Dividir arquivo' },
    { id: 'juntador', nome: 'Juntar arquivos', resumo: 'Várias planilhas em uma só',
      descricao: 'Empilha os arquivos em ordem de nome e indica a origem de cada linha (exceto em TXT). No Excel, usa a aba ARQUIVO LANÇAMENTO; se ela não existir, usa a primeira.',
      modelos: [],
      arquivos: [{ id: 'arquivos', rotulo: 'Arquivos para juntar', aceita: EXCEL + ',.csv,.txt', varios: true }],
      opcoes: [{ id: 'nome', rotulo: 'Nome do arquivo final', tipo: 'text', valor: 'ARQUIVOS JUNTADOS' }],
      acao: 'Juntar arquivos' },
    { id: 'gov_sc', nome: 'Matrículas GOV SC', resumo: 'Capital e Click',
      descricao: 'Encontra a matrícula de cada parcela da aba BASE nas abas CAPITAL e CLICK.',
      modelos: [['Aba BASE', ['CPF', 'PARCELA BASE']], ['Aba CAPITAL', PARCELAS], ['Aba CLICK', PARCELAS]],
      arquivos: [{ id: 'arquivo', rotulo: 'Planilha com as três abas', aceita: EXCEL }],
      opcoes: [], acao: 'Buscar matrículas' },
    { id: 'consigfacil', nome: 'Matrículas ConsigFácil', resumo: 'Front e averbação',
      descricao: 'Cruza o Front com a averbação. Deixe no Front só os casos aptos a lançar e, na averbação, só o produto que será lançado.',
      modelos: [['Front trabalhado', ['CPF', 'Matricula', 'Prestacao']], ['Averbação', ['CPF', 'Matrícula', 'Valor da reserva']]],
      arquivos: [{ id: 'front', rotulo: 'Front trabalhado', aceita: EXCEL }, { id: 'averbacao', rotulo: 'Arquivo de averbação', aceita: EXCEL }],
      opcoes: [], acao: 'Buscar matrículas' }
  ];
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };
  const tema = $('tema');
  function aplicarTema(claro) {
    document.documentElement.dataset.tema = claro ? 'claro' : 'escuro';
    tema.textContent = claro ? '☾ Modo noturno' : '☀ Modo diurno';
    tema.setAttribute('aria-pressed', String(claro));
  }
  try { aplicarTema(localStorage.getItem('consignado-tema') === 'claro'); } catch (_) { aplicarTema(false); }
  tema.onclick = () => {
    const claro = document.documentElement.dataset.tema !== 'claro';
    aplicarTema(claro);
    try { localStorage.setItem('consignado-tema', claro ? 'claro' : 'escuro'); } catch (_) {}
  };
  let atual, escolhidos = {}, worker = null, ocupado = false, relogio, endereco, linhas = [];

  function abrir(f) {
    if (ocupado) return;
    atual = f; escolhidos = {};
    history.replaceState(null, '', '#' + f.id);
    [...$('menu').children].forEach((b) => b.dataset.id === f.id ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    $('titulo').textContent = f.nome;
    $('descricao').textContent = f.descricao;
    $('estrutura').hidden = !f.modelos.length;
    $('modelo').replaceChildren(...f.modelos.map(([nome, cols]) => el('div', { className: 'planilha' },
      el('span', { className: 'aba', textContent: nome }),
      el('ol', {}, ...cols.map((c) => el('li', { textContent: c }))))));
    limpar();
    $('form').replaceChildren(...f.arquivos.map(campoArquivo), ...f.opcoes.map(campoOpcao),
      el('div', { className: 'acoes' },
        el('button', { type: 'submit', id: 'rodar', className: 'botao', textContent: f.acao, disabled: true }),
        el('button', { type: 'button', id: 'cancelar', className: 'botao leve', textContent: 'Cancelar', hidden: true, onclick: cancelar })));
  }

  function campoArquivo(c) {
    const input = el('input', { type: 'file', id: 'c_' + c.id, accept: c.aceita, multiple: !!c.varios });
    const lista = el('span', { className: 'nomes', textContent: `Arraste para cá ou clique para escolher (${c.aceita.replaceAll(',', ', ')})` });
    const zona = el('label', { className: 'zona', htmlFor: input.id }, el('strong', { textContent: c.rotulo }), lista, input);
    const receber = (fs) => {
      if (ocupado) return;
      const todos = [...fs];
      const bons = todos.filter((f) => c.aceita.split(',').some((x) => f.name.toLowerCase().endsWith(x)));
      const usar = (c.varios ? bons : bons.slice(0, 1)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
      if (!todos.length) return;
      escolhidos[c.id] = usar;
      const nomes = usar.slice(0, 5).map((f) => f.name).join(', ') + (usar.length > 5 ? ` e mais ${usar.length - 5}` : '');
      const fora = todos.length - usar.length;
      lista.textContent = (usar.length ? (c.varios ? `${usar.length} arquivo(s): ` : '') + nomes : 'Formato não aceito. Use ' + c.aceita.replaceAll(',', ', ') + '.')
        + (usar.length && fora ? ` (${fora} não incluído(s))` : '');
      zona.classList.toggle('cheia', usar.length > 0);
      $('rodar').disabled = !atual.arquivos.every((a) => (escolhidos[a.id] || []).length);
      limpar();
    };
    input.onchange = () => { receber(input.files); input.value = ''; };
    zona.ondragover = (e) => { e.preventDefault(); zona.classList.add('sobre'); };
    zona.ondragleave = () => zona.classList.remove('sobre');
    zona.ondrop = (e) => { e.preventDefault(); zona.classList.remove('sobre'); receber(e.dataTransfer.files); };
    return zona;
  }

  function campoOpcao(o) {
    const c = o.escolhas
      ? el('select', { id: 'o_' + o.id }, ...o.escolhas.map(([v, t]) => el('option', { value: v, textContent: t })))
      : el('input', { id: 'o_' + o.id, type: o.tipo, value: o.valor, required: true });
    if (o.exemplo) c.placeholder = o.exemplo;
    if (o.maximo) c.maxLength = o.maximo;
    if (o.tipo === 'number') { c.min = 1; c.max = 999; c.step = 1; }
    return el('div', { className: 'opcao' }, el('label', { htmlFor: c.id, textContent: o.rotulo }), c);
  }

  function limpar() {
    $('painel').hidden = $('registro').hidden = $('baixar').hidden = true;
    $('avisos').replaceChildren(); $('resumo').tBodies[0].replaceChildren(); $('log').textContent = ''; linhas = [];
    if (endereco) { URL.revokeObjectURL(endereco); endereco = null; }
  }
  function situacao(texto, classe) { $('painel').hidden = false; $('painel').className = classe; $('situacao').textContent = texto; }
  function travar(v) {
    ocupado = v;
    document.querySelectorAll('#menu button, #form input, #form select, #rodar').forEach((e) => { e.disabled = v; });
    $('cancelar').hidden = !v;
    if (!v) clearInterval(relogio);
  }
  function encerrarWorker() { if (worker) worker.terminate(); worker = null; }
  function cancelar() { encerrarWorker(); travar(false); situacao('Cancelado. Nenhum arquivo foi gerado.', 'erro'); }

  function receberMensagem({ data }) {
    if (data.tipo === 'log') {
      linhas.push(data.texto); if (linhas.length > 500) linhas.shift();
      $('registro').hidden = false; $('log').textContent = linhas.join('\n');
    } else if (data.tipo === 'etapa') {
      const inicio = Date.now(); clearInterval(relogio);
      const pintar = () => situacao(`${data.texto}… ${Math.floor((Date.now() - inicio) / 1000)} s`, 'andamento');
      pintar(); relogio = setInterval(pintar, 1000);
    } else if (data.tipo === 'falha') {
      encerrarWorker(); travar(false);
      situacao(`Não foi possível concluir: ${data.texto}. Confira a conexão e tente de novo.`, 'erro');
    } else if (data.tipo === 'fim') {
      travar(false);
      const r = data.resultado;
      $('avisos').replaceChildren(...r.avisos.map((a) => el('li', { textContent: a })));
      if (!r.ok) { situacao(r.erro, 'erro'); return; }
      situacao(r.quantidade > 1 ? `Concluído: ${r.quantidade} arquivos em um ZIP.` : 'Concluído.', 'certo');
      $('resumo').tBodies[0].replaceChildren(...Object.entries(r.resumo).map(([k, v]) =>
        el('tr', {}, el('th', { scope: 'row', textContent: k }), el('td', { textContent: Number(v).toLocaleString('pt-BR') }))));
      endereco = URL.createObjectURL(new Blob([data.bytes]));
      Object.assign($('baixar'), { href: endereco, download: r.nome, textContent: 'Baixar ' + r.nome, hidden: false });
    }
  }

  $('form').onsubmit = (e) => {
    e.preventDefault();
    if (ocupado) return;
    const opcoes = Object.fromEntries(atual.opcoes.map((o) => [o.id, $('o_' + o.id).value]));
    limpar(); travar(true);
    try {
      if (!worker) {
        worker = new Worker('worker.js?v=4');
        worker.onmessage = receberMensagem;
        worker.onerror = (x) => receberMensagem({ data: { tipo: 'falha', texto: x.message || 'erro ao iniciar' } });
      }
      worker.postMessage({ id: Date.now(), ferramenta: atual.id, arquivos: escolhidos, opcoes });
    } catch (x) {
      receberMensagem({ data: { tipo: 'falha', texto: 'abra a página pelo endereço do site, não pelo arquivo no computador' } });
    }
  };

  $('menu').append(...FERRAMENTAS.map((f) => {
    const b = el('button', { type: 'button', onclick: () => abrir(f) }, el('strong', { textContent: f.nome }), el('span', { textContent: f.resumo }));
    b.dataset.id = f.id; return b;
  }));
  abrir(FERRAMENTAS.find((f) => '#' + f.id === location.hash) || FERRAMENTAS[0]);
})();
