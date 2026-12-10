// ==========================================================
// VERIFICAÇÃO DE TROCA OBRIGATÓRIA DE SENHA (CONSULTA DIRETA NO BANCO)
// ==========================================================
(async function verificarPrimeiroAcesso() {
  try {
    // 1. Pega o usuário autenticado na sessão atual do Supabase
    const { data: { user } } = await supabaseClient.auth.getUser();
    const usuarioSalvo = JSON.parse(localStorage.getItem('akrk_usuario') || '{}');
    const userId = user?.id || usuarioSalvo.id;

    if (!userId) return;

    // 2. Busca o status atualizado direto na tabela public.usuarios
    const { data: perfilBanco, error } = await supabaseClient
      .from('usuarios')
      .select('trocar_senha')
      .eq('id', userId)
      .single();

    if (error || !perfilBanco || perfilBanco.trocar_senha !== true) {
      return;
    }

    // 3. Atualiza o localStorage e abre o modal bloqueante
    usuarioSalvo.trocar_senha = true;
    localStorage.setItem('akrk_usuario', JSON.stringify(usuarioSalvo));

    const modalEl = document.getElementById('modalPrimeiroAcessoSenha');
    const form = document.getElementById('formPrimeiroAcessoSenha');
    const erroBox = document.getElementById('erroPrimeiroAcessoSenha');
    const btnSalvar = document.getElementById('btnSalvarPrimeiroAcesso');
    if (!modalEl || !form) return;

    const modalInstance = new bootstrap.Modal(modalEl, {
      backdrop: 'static',
      keyboard: false
    });
    modalInstance.show();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      erroBox.classList.add('d-none');

      const senha1 = document.getElementById('novaSenhaPrimeiroAcesso').value;
      const senha2 = document.getElementById('confirmarSenhaPrimeiroAcesso').value;

      if (senha1 !== senha2) {
        erroBox.textContent = 'As senhas não coincidem.';
        erroBox.classList.remove('d-none');
        return;
      }

      btnSalvar.disabled = true;
      btnSalvar.textContent = 'Salvando...';

      try {
        // Atualiza a senha no Supabase Auth
        const { error: authError } = await supabaseClient.auth.updateUser({
          password: senha1
        });
        if (authError) throw authError;

        // Desliga a flag trocar_senha no banco via RPC segura (evita bloqueio de RLS)
        const { error: dbError } = await supabaseClient.rpc('concluir_primeiro_acesso_senha');
        if (dbError) throw dbError;

        usuarioSalvo.trocar_senha = false;
        localStorage.setItem('akrk_usuario', JSON.stringify(usuarioSalvo));

        modalInstance.hide();
      } catch (err) {
        erroBox.textContent = err.message || 'Não foi possível salvar a nova senha.';
        erroBox.classList.remove('d-none');
      } finally {
        btnSalvar.disabled = false;
        btnSalvar.textContent = 'Salvar e continuar';
      }
    });
  } catch (err) {
    console.error('Erro ao verificar primeiro acesso:', err);
  }
})();

// ==========================================================
// GESTÃO DE USUÁRIOS (EXCLUSIVO PERFIL MASTER)
// ==========================================================
const btnUsuarios = document.getElementById('btnUsuarios');
const formNovoUsuario = document.getElementById('formNovoUsuario');
const tabelaUsuariosBody = document.getElementById('tabelaUsuariosBody');
const usuariosAlert = document.getElementById('usuariosAlert');
const modalUsuarioErro = document.getElementById('modalUsuarioErro');

// Controle de visibilidade do bloco Administração (#menuMaster) na Sidebar
(function controlarVisibilidadeMenuMaster() {
  const perfil = JSON.parse(localStorage.getItem('akrk_usuario') || '{}');
  const menuMaster = document.getElementById('menuMaster');

  if (!menuMaster) return;

  if (perfil.tipo_usuario === 'master') {
    menuMaster.classList.remove('d-none');
  } else {
    menuMaster.remove();
  }
})();

function exibirAlertaUsuarios(mensagem, tipo = 'success') {
  if (!usuariosAlert) return;
  usuariosAlert.textContent = mensagem;
  usuariosAlert.className = `alert alert-${tipo}`;
  setTimeout(() => {
    usuariosAlert.classList.add('d-none');
  }, 4000);
}

// 1. Abrir a tela de Usuários ao clicar no botão da Sidebar
if (btnUsuarios) {
  btnUsuarios.addEventListener('click', () => {
    const perfil = JSON.parse(localStorage.getItem('akrk_usuario'));
    if (!perfil || perfil.tipo_usuario !== 'master') return;

    document.querySelectorAll('.nav-item-btn.active, .submenu a.active').forEach(el => {
      el.classList.remove('active');
    });
    btnUsuarios.classList.add('active');

    homeView.classList.add('d-none');
    document.querySelectorAll('.app-frame').forEach(f => f.classList.remove('active'));
    if (usuariosView) usuariosView.classList.remove('d-none');

    carregarListaUsuarios();
  });
}

// 2. Buscar e renderizar usuários na tabela
async function carregarListaUsuarios() {
  if (!tabelaUsuariosBody) return;

  tabelaUsuariosBody.innerHTML = `
    <tr><td colspan="6" class="text-center py-4 text-secondary">Carregando usuários...</td></tr>
  `;

  const { data: usuarios, error } = await supabaseClient
    .from('usuarios')
    .select('*')
    .order('criado_em', { ascending: false });

  if (error) {
    tabelaUsuariosBody.innerHTML = `
      <tr><td colspan="6" class="text-center py-4 text-danger">Erro ao carregar usuários.</td></tr>
    `;
    return;
  }

  const usuarioAtual = JSON.parse(localStorage.getItem('akrk_usuario'));

  tabelaUsuariosBody.innerHTML = usuarios.map(u => {
    const ehProprioUsuario = usuarioAtual && u.id === usuarioAtual.id;
    const badgeStatus = u.ativo
      ? '<span class="badge bg-success-subtle text-success">Ativo</span>'
      : '<span class="badge bg-danger-subtle text-danger">Inativo</span>';

    const nomeEscapado = String(u.nome_completo || '').replace(/'/g, "\\'");

    return `
      <tr>
        <td class="fw-medium">${u.nome_completo}</td>
        <td class="text-secondary small">${u.email}</td>
        <td>${u.cargo}</td>
        <td>
          <select class="form-select form-select-sm w-auto" 
                  onchange="alterarNivelAcesso('${u.id}', this.value)"
                  ${ehProprioUsuario ? 'disabled' : ''}>
            <option value="viewer" ${u.tipo_usuario === 'viewer' ? 'selected' : ''}>Viewer</option>
            <option value="admin" ${u.tipo_usuario === 'admin' ? 'selected' : ''}>Admin</option>
            <option value="master" ${u.tipo_usuario === 'master' ? 'selected' : ''}>Master</option>
          </select>
        </td>
        <td>${badgeStatus}</td>
        <td class="text-end">
          <div class="d-inline-flex gap-1 align-items-center">
            <button class="btn btn-sm btn-outline-secondary"
                    title="Alterar senha"
                    onclick="abrirModalResetSenha('${u.id}', '${nomeEscapado}')">
              <i class="bi bi-key"></i> Senha
            </button>
            ${ehProprioUsuario
              ? '<span class="text-muted small ms-1">Você</span>'
              : `<button class="btn btn-sm ${u.ativo ? 'btn-outline-danger' : 'btn-outline-success'}"
                         onclick="alternarStatusUsuario('${u.id}', ${!u.ativo})">
                   ${u.ativo ? 'Desativar' : 'Ativar'}
                 </button>`
            }
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// 2.1 Abrir modal e salvar nova senha pelo Master
window.abrirModalResetSenha = function (userId, nomeUsuario) {
  const modalEl = document.getElementById('modalResetSenhaAdmin');
  const form = document.getElementById('formResetSenhaAdmin');
  const erroBox = document.getElementById('resetSenhaErro');
  if (!modalEl || !form) return;

  form.reset();
  erroBox.classList.add('d-none');
  document.getElementById('resetSenhaUsuarioId').value = userId;
  document.getElementById('resetSenhaNomeUsuario').textContent = nomeUsuario;
  document.getElementById('resetExigirTroca').checked = true;

  bootstrap.Modal.getOrCreateInstance(modalEl).show();
};

const formResetSenhaAdmin = document.getElementById('formResetSenhaAdmin');
if (formResetSenhaAdmin) {
  formResetSenhaAdmin.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erroBox = document.getElementById('resetSenhaErro');
    const btnConfirmar = document.getElementById('btnConfirmarResetSenha');
    erroBox.classList.add('d-none');

    const userId = document.getElementById('resetSenhaUsuarioId').value;
    const novaSenha = document.getElementById('resetNovaSenhaInput').value;
    const exigirTroca = document.getElementById('resetExigirTroca').checked;

    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Salvando...';

    try {
      const { error } = await supabaseClient.rpc('admin_alterar_senha', {
        p_usuario_id: userId,
        p_nova_senha: novaSenha,
        p_exigir_troca: exigirTroca
      });

      if (error) throw error;

      const modalEl = document.getElementById('modalResetSenhaAdmin');
      bootstrap.Modal.getInstance(modalEl)?.hide();
      exibirAlertaUsuarios('Senha alterada com sucesso!');
    } catch (err) {
      erroBox.textContent = err.message || 'Erro ao alterar a senha.';
      erroBox.classList.remove('d-none');
    } finally {
      btnConfirmar.disabled = false;
      btnConfirmar.textContent = 'Salvar Senha';
    }
  });
}

// 3. Cadastrar novo usuário pelo Modal
if (formNovoUsuario) {
  formNovoUsuario.addEventListener('submit', async (e) => {
    e.preventDefault();
    modalUsuarioErro.classList.add('d-none');

    const btnSalvar = document.getElementById('btnSalvarUsuario');
    const nome = document.getElementById('novoNome').value.trim();
    const email = document.getElementById('novoEmail').value.trim().toLowerCase();
    const senha = document.getElementById('novaSenha').value;
    const cargo = document.getElementById('novoCargo').value.trim();
    const tipoUsuario = document.getElementById('novoTipo').value;

    const dominio_permitido = [
      '@akrk.com.br',
      '@tecsolucoes.com.br',
      '@capital.com.br',
      '@dig.com.br',
      '@newagility.com.br',
      '@interno.centurionconsig.com.br',
      '@centurionconsig.com.br'
    ];
    const dominio_valido = dominio_permitido.some(dominio => email.endsWith(dominio));

    if (!dominio_valido) {
      modalUsuarioErro.textContent = 'O email informado não pertence a um domínio permitido.';
      modalUsuarioErro.classList.remove('d-none');
      return;
    }

    btnSalvar.disabled = true;
    btnSalvar.textContent = 'Cadastrando...';

    try {
      const { error: erroCadastro } = await supabaseClient.functions.invoke('criar-usuario', {
        body: {
          nome_completo: nome,
          email,
          senha,
          tipo_usuario: tipoUsuario,
          cargo
        }
      });

      if (erroCadastro) {
        console.error('Erro ao cadastrar usuário:', erroCadastro);
        let mensagemErro = erroCadastro.message;

        if (erroCadastro.context instanceof Response) {
          try {
            const resposta = await erroCadastro.context.clone().json();
            if (typeof resposta.error === 'string') {
              mensagemErro = resposta.error;
            }
          } catch (erroResposta) {
            console.error('Não foi possível ler a resposta do cadastro:', erroResposta);
          }
        }

        modalUsuarioErro.textContent = mensagemErro;
        modalUsuarioErro.classList.remove('d-none');
        return;
      }

      const modalEl = document.getElementById('modalNovoUsuario');
      const modalInstance = bootstrap.Modal.getInstance(modalEl);
      modalInstance.hide();
      formNovoUsuario.reset();
      document.getElementById('novoTipo').value = 'viewer';

      exibirAlertaUsuarios(`Usuário ${nome} cadastrado com sucesso!`);
      await carregarListaUsuarios();

    } catch (err) {
      console.error(err);
      modalUsuarioErro.textContent = 'Erro inesperado ao cadastrar usuário.';
      modalUsuarioErro.classList.remove('d-none');
    } finally {
      btnSalvar.disabled = false;
      btnSalvar.textContent = 'Cadastrar';
    }
  });
}

// 4. Alterar nível de acesso (viewer / admin / master) direto na tabela
window.alterarNivelAcesso = async function (userId, novoTipo) {
  const { error } = await supabaseClient
    .from('usuarios')
    .update({ tipo_usuario: novoTipo })
    .eq('id', userId);

  if (error) {
    exibirAlertaUsuarios('Erro ao atualizar nível de acesso.', 'danger');
    carregarListaUsuarios();
  } else {
    exibirAlertaUsuarios('Nível de acesso atualizado!');
  }
};

// 5. Ativar ou Desativar usuário
window.alternarStatusUsuario = async function (userId, novoStatus) {
  const { error } = await supabaseClient
    .from('usuarios')
    .update({ ativo: novoStatus })
    .eq('id', userId);

  if (error) {
    exibirAlertaUsuarios('Erro ao alterar status do usuário.', 'danger');
  } else {
    exibirAlertaUsuarios(novoStatus ? 'Usuário ativado!' : 'Usuário desativado!');
    carregarListaUsuarios();
  }
};
