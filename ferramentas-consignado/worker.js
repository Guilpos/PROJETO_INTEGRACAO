/* Roda o Python (Pyodide) fora da página, para a tela não travar. */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
const MODULOS = ['comum', 'motor', 'divisor', 'juntador', 'gov_sc', 'consigfacil'];
let py = null;
let divisorAntigo = false;
const enviar = (tipo, dados = {}, transferir = []) => postMessage({ tipo, ...dados }, transferir);

async function buscar(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`Não foi possível carregar ${url} (${r.status})`);
  return r;
}

async function preparar() {
  if (py) return;
  enviar('etapa', { texto: 'Carregando o Python (a primeira vez demora mais)' });
  importScripts(PYODIDE + 'pyodide.js');
  const p = await loadPyodide({ indexURL: PYODIDE });
  enviar('etapa', { texto: 'Carregando as bibliotecas de planilha' });
  await p.loadPackage(['pandas', 'xlrd']);
  p.FS.mkdirTree('/extra');
  p.FS.mkdirTree('/app');
  const pacote = await (await buscar('vendor/openpyxl.json')).json();
  for (const [f, texto] of Object.entries(pacote)) {
    p.FS.mkdirTree('/extra/' + f.slice(0, f.lastIndexOf('/')));
    p.FS.writeFile('/extra/' + f, texto);
  }
  for (const m of MODULOS) {
    const codigo = await (await buscar(`py/${m}.py`)).text();
    if (m === 'divisor') divisorAntigo = !codigo.includes('def nome_base(');
    p.FS.writeFile(`/app/${m}.py`, codigo);
  }
  p.runPython("import sys\nsys.path[:0] = ['/app', '/extra']");
  p.setStdout({ batched: (t) => enviar('log', { texto: t }) });
  p.setStderr({ batched: (t) => enviar('log', { texto: t }) });
  py = p;
}

onmessage = async ({ data }) => {
  try {
    await preparar();
    if (data.ferramenta === 'divisor' && divisorAntigo) throw new Error('o site está entregando uma versão antiga de py/divisor.py');
    enviar('etapa', { texto: 'Processando' });
    const raiz = `/trabalho/${data.id}`;
    const entradas = {};
    for (const [campo, arquivos] of Object.entries(data.arquivos)) {
      entradas[campo] = [];
      for (let i = 0; i < arquivos.length; i++) {
        const pasta = `${raiz}/entrada/${campo}/${i}`;
        py.FS.mkdirTree(pasta);
        const caminho = `${pasta}/${arquivos[i].name}`;
        py.FS.writeFile(caminho, new Uint8Array(await arquivos[i].arrayBuffer()));
        entradas[campo].push(caminho);
      }
    }
    py.FS.writeFile(`${raiz}/pedido.json`, JSON.stringify({ ferramenta: data.ferramenta, entradas, opcoes: data.opcoes }));
    py.runPython(`import motor\nmotor.rodar('${raiz}')`);
    const r = JSON.parse(py.FS.readFile(`${raiz}/resultado.json`, { encoding: 'utf8' }));
    const bytes = r.ok ? py.FS.readFile(r.caminho) : null;
    py.runPython(`import shutil\nshutil.rmtree('${raiz}', ignore_errors=True)`);
    enviar('fim', { resultado: r, bytes }, bytes ? [bytes.buffer] : []);
  } catch (e) {
    enviar('falha', { texto: String((e && e.message) || e) });
  }
};
