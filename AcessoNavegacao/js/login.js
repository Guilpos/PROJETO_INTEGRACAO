// 1. Conexão com o Supabase
const SUPABASE_URL = 'https://jpypbevkeaoitmqurxfz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_NvjlhJA3xYZd7_Egqi-Z3w_VgNcAcVw';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Domínios corporativos permitidos no autocadastro
const DOMINIOS_PERMITIDOS = [
  '@akrk.com.br',
  '@tecsolucoes.com.br',
  '@capital.com.br',
  '@dig.com.br',
  '@newagility.com.br',
  '@interno.centurionconsig.com.br',
  '@centurionconsig.com.br'
];

// 2. Elementos da tela
const loginForm = document.getElementById('loginForm');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const nomeCompletoInput = document.getElementById('nomeCompleto');
const cargoInput = document.getElementById('cargo');
const loginError = document.getElementById('loginError');
const btnSubmit = document.getElementById('btnSubmit');

// Elementos de alternância (Login <-> Criar conta)
const btnToggleAuth = document.getElementById('btnToggleAuth');
const toggleAuthText = document.getElementById('toggleAuthText');
const authTitle = document.getElementById('authTitle');
const statusBadgeText = document.getElementById('statusBadgeText');
const registerFields = document.getElementById('registerFields');
const loginOptions = document.getElementById('loginOptions');

let modoCadastro = false;

function mostrarAlerta(mensagem, tipo = 'danger') {
  loginError.textContent = mensagem;
  loginError.className = `alert alert-${tipo} py-2 px-3 small`;
  loginError.classList.remove('d-none');
}

function limparAlerta() {
  loginError.textContent = '';
  loginError.classList.add('d-none');
}

// Alternar visualmente entre Entrar e Criar Conta
if (btnToggleAuth) {
  btnToggleAuth.addEventListener('click', () => {
    modoCadastro = !modoCadastro;
    limparAlerta();

    if (modoCadastro) {
      authTitle.textContent = 'Criar conta';
      statusBadgeText.textContent = 'Novo cadastro';
      registerFields.classList.remove('d-none');
      loginOptions.classList.add('d-none');
      nomeCompletoInput.required = true;
      cargoInput.required = true;
      btnSubmit.textContent = 'Cadastrar';
      toggleAuthText.textContent = 'Já tem acesso?';
      btnToggleAuth.textContent = 'Entrar';
    } else {
      authTitle.textContent = 'Entrar';
      statusBadgeText.textContent = 'Área restrita';
      registerFields.classList.add('d-none');
      loginOptions.classList.remove('d-none');
      nomeCompletoInput.required = false;
      cargoInput.required = false;
      btnSubmit.textContent = 'Entrar';
      toggleAuthText.textContent = 'Não tem acesso?';
      btnToggleAuth.textContent = 'Criar conta';
    }
  });
}

// 3. Se já estiver logado (e ativo), vai direto para o painel
async function verificarSessaoExistente() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session) return;

  const { data: perfil } = await supabaseClient
    .from('usuarios')
    .select('id, nome_completo, tipo_usuario, cargo, ativo')
    .eq('id', session.user.id)
    .single();

  if (perfil?.ativo) {
    localStorage.setItem('akrk_usuario', JSON.stringify(perfil));
    window.location.href = './teste.html';
  } else {
    await supabaseClient.auth.signOut();
  }
}

verificarSessaoExistente();

// 4. Evento de envio do formulário (Login ou Autocadastro)
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  limparAlerta();

  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value;

  btnSubmit.disabled = true;
  btnSubmit.textContent = modoCadastro ? 'Cadastrando...' : 'Entrando...';

  try {
    // ================= FLUXO DE AUTOCADASTRO =================
    if (modoCadastro) {
      const nomeCompleto = nomeCompletoInput.value.trim();
      const cargo = cargoInput.value.trim();

      // Trava de domínio corporativo
      const dominioValido = DOMINIOS_PERMITIDOS.some((dominio) => email.endsWith(dominio));
      if (!dominioValido) {
        mostrarAlerta(`Cadastro permitido apenas para e-mails corporativos (${DOMINIOS_PERMITIDOS.join(', ')}).`);
        return;
      }

      if (password.length < 6) {
        mostrarAlerta('A senha deve ter no mínimo 6 caracteres.');
        return;
      }

      // Cria a conta no Supabase Auth (a Trigger no banco cria o perfil como 'viewer' e ativo = false)
      const { error: signUpError } = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          data: {
            nome_completo: nomeCompleto,
            cargo
          }
        }
      });

      if (signUpError) {
        mostrarAlerta(signUpError.message.includes('already registered')
          ? 'Este e-mail já está cadastrado no sistema.'
          : `Erro ao criar conta: ${signUpError.message}`);
        return;
      }

      // Encerra qualquer sessão aberta antes da aprovação do administrador
      await supabaseClient.auth.signOut();

      loginForm.reset();
      btnToggleAuth.click(); // Volta para a tela de Entrar
      mostrarAlerta(
        'Solicitação de acesso enviada! Aguarde a aprovação do administrador para entrar.',
        'success'
      );
      return;
    }

    // ================= FLUXO DE LOGIN =================
    const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (authError) {
      mostrarAlerta('E-mail ou senha inválidos.');
      return;
    }

    // Busca o perfil na tabela usuarios para checar se está ativo
    const { data: perfil, error: perfilError } = await supabaseClient
      .from('usuarios')
      .select('id, nome_completo, tipo_usuario, cargo, ativo')
      .eq('id', authData.user.id)
      .single();

    if (perfilError || !perfil) {
      await supabaseClient.auth.signOut();
      mostrarAlerta('Perfil de usuário não encontrado no sistema.');
      return;
    }

    if (!perfil.ativo) {
      await supabaseClient.auth.signOut();
      mostrarAlerta('Seu cadastro está pendente de aprovação ou inativo. Procure o administrador.');
      return;
    }

    // Salva os dados básicos do usuário e redireciona para o painel
    localStorage.setItem('akrk_usuario', JSON.stringify(perfil));
    window.location.href = './teste.html';

  } catch (err) {
    console.error(err);
    mostrarAlerta('Erro de conexão. Tente novamente.');
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.textContent = modoCadastro ? 'Cadastrar' : 'Entrar';
  }
});

// 5. Botão para ver/ocultar a senha
const btnTogglePassword = document.getElementById('btnTogglePassword');
const togglePasswordIcon = document.getElementById('togglePasswordIcon');

if (btnTogglePassword && togglePasswordIcon) {
  btnTogglePassword.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    togglePasswordIcon.className = isPassword ? 'bi bi-eye-slash' : 'bi bi-eye';
    btnTogglePassword.title = isPassword ? 'Ocultar senha' : 'Mostrar senha';
  });
}