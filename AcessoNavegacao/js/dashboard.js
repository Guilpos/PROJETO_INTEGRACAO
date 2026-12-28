const DASHBOARD_URL = 'https://yqfswykeybzaaysoygjd.supabase.co';
const DASHBOARD_KEY = 'sb_publishable_d8gxS1nSdVtwxHgcmmxT1g_Jarm23Nj';
const dashboardClient = supabase.createClient(DASHBOARD_URL, DASHBOARD_KEY);

// Remove acentos, espaços extras e converte para minúsculo
function normalize(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Converte YYYY-MM-DD ou DD/MM/YYYY em timestamp para ordenação segura
function parseDataCorte(dataStr) {
  if (!dataStr) return Infinity;
  const texto = String(dataStr).trim();

  if (texto.includes('/')) {
    const [d, m, a] = texto.split('/');
    return new Date(Number(a), Number(m) - 1, Number(d)).getTime() || Infinity;
  }

  const [a, m, d] = texto.split('T')[0].split('-');
  return new Date(Number(a), Number(m) - 1, Number(d)).getTime() || Infinity;
}

// Formata YYYY-MM-DD para DD/MM/YYYY na exibição
function formatarData(dataStr) {
  if (!dataStr) return '-';
  const texto = String(dataStr).trim();
  if (texto.includes('/')) return texto;

  const partes = texto.split('T')[0].split('-');
  if (partes.length === 3) {
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }
  return texto;
}

async function carregarDadosDashboard() {
  const tbody = document.getElementById('tabelaCortes');
  if (!tbody) return;

  try {
    const { data, error } = await dashboardClient
      .from('lancamentos')
      .select('*');

    if (error) {
      console.error('Erro Supabase:', error);
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="text-center text-danger py-3">
            Erro ao carregar dados: ${error.message}
          </td>
        </tr>`;
      return;
    }

    const lancamentos = data || [];

    if (lancamentos.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="text-center text-secondary py-3">
            Nenhum lançamento encontrado (verifique se há dados ou bloqueio de RLS no Supabase).
          </td>
        </tr>`;
      return;
    }

    // Estatísticas
    const total = lancamentos.length;
    const pendentes = lancamentos.filter((l) => normalize(l.status).includes('pendente')).length;
    const concluidos = lancamentos.filter((l) => normalize(l.status).includes('conclui')).length;
    const semResponsavel = lancamentos.filter(
      (l) => !l.responsavel || String(l.responsavel).trim() === ''
    ).length;

    // Atualiza cards
    const setTexto = (id, valor) => {
      const el = document.getElementById(id);
      if (el) el.textContent = valor;
    };

    setTexto('totalConvenios', total);
    setTexto('pendentesCount', pendentes);
    setTexto('concluidosCount', concluidos);
    setTexto('semResponsavelCount', semResponsavel);

    // Atualiza barra de progresso
    const progresso = total > 0 ? Math.round((concluidos / total) * 100) : 0;
    const barra = document.getElementById('barraProgresso');
    const progressoTexto = document.getElementById('progressoTexto');

    if (barra) {
      barra.style.width = `${progresso}%`;
      barra.setAttribute('aria-valuenow', progresso);
    }

    if (progressoTexto) {
      progressoTexto.innerHTML = `
        <span class="d-none d-sm-inline">${progresso}% dos lançamentos concluídos (${concluidos} de ${total})</span>
        <span class="d-inline d-sm-none">${progresso}% (${concluidos}/${total})</span>
      `;
    }

    // Filtra pendentes, ordena pela data de corte mais próxima e pega os 5 primeiros
    const proximos = lancamentos
      .filter((l) => normalize(l.status).includes('pendente'))
      .sort((a, b) => parseDataCorte(a.data_corte) - parseDataCorte(b.data_corte))
      .slice(0, 5);

    if (proximos.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="text-center text-success py-3">
            Nenhum lançamento pendente no momento.
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = proximos
      .map(
        (l) => `
      <tr class="align-middle">
        <td class="fw-medium">
          <div class="text-truncate" style="max-width: 220px;" title="${l.convenio || ''}">
            ${l.convenio || '-'}
          </div>
          <!-- Exibido apenas no mobile/tablet quando as colunas laterais ficam ocultas -->
          <div class="d-md-none small text-secondary mt-1">
            <span class="d-sm-none me-2">Corte: ${formatarData(l.data_corte)}</span>
            <span>Resp.: ${l.responsavel || 'Sem responsável'}</span>
          </div>
        </td>
        <td class="d-none d-sm-table-cell text-nowrap">${formatarData(l.data_corte)}</td>
        <td class="d-none d-md-table-cell text-truncate" style="max-width: 160px;">${l.responsavel || '-'}</td>
        <td class="text-end text-sm-start text-nowrap">
          <span class="badge rounded-pill bg-warning-subtle text-warning-emphasis px-2 py-1">
            Pendente
          </span>
        </td>
      </tr>
    `
      )
      .join('');
  } catch (err) {
    console.error('Erro inesperado no dashboard:', err);
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="text-center text-danger py-3">
          Erro inesperado: ${err.message}
        </td>
      </tr>`;
  }
}

document.addEventListener('DOMContentLoaded', carregarDadosDashboard);
