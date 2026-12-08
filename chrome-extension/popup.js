const DEFAULT_API = 'https://api-app.eadcontrol.com.br/api/v1';

const loginSection = document.getElementById('loginSection');
const readySection = document.getElementById('readySection');
const statusBadge = document.getElementById('statusBadge');
const apiBaseUrlInput = document.getElementById('apiBaseUrl');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const loginError = document.getElementById('loginError');
const loginBtn = document.getElementById('loginBtn');
const logoutBtn = document.getElementById('logoutBtn');
const openRecorderBtn = document.getElementById('openRecorderBtn');
const userNameEl = document.getElementById('userName');
const userApiEl = document.getElementById('userApi');

async function render() {
  const data = await chrome.storage.local.get([
    'authToken',
    'apiBaseUrl',
    'userName',
    'recordingState',
  ]);

  const state = data.recordingState || 'idle';
  statusBadge.className = `badge ${state}`;
  statusBadge.textContent =
    state === 'recording'
      ? 'Gravando'
      : state === 'paused'
        ? 'Pausado'
        : state === 'uploading'
          ? 'Enviando'
          : 'Pronto';

  if (data.authToken) {
    loginSection.classList.add('hidden');
    readySection.classList.remove('hidden');
    userNameEl.textContent = data.userName || 'Conectado';
    userApiEl.textContent = data.apiBaseUrl || DEFAULT_API;
    openRecorderBtn.textContent =
      state === 'recording' || state === 'paused'
        ? 'Focar Janela de Gravação'
        : 'Abrir Estúdio de Gravação';
  } else {
    readySection.classList.add('hidden');
    loginSection.classList.remove('hidden');
    apiBaseUrlInput.value = data.apiBaseUrl || DEFAULT_API;
  }
}

loginBtn.addEventListener('click', async () => {
  loginError.classList.add('hidden');
  const apiBaseUrl = (apiBaseUrlInput.value.trim() || DEFAULT_API).replace(/\/+$/, '');
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email || !password) {
    loginError.textContent = 'Preencha e-mail e senha.';
    loginError.classList.remove('hidden');
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = 'Entrando...';

  try {
    const res = await fetch(`${apiBaseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.token) {
      throw new Error(json.message || 'Credenciais inválidas.');
    }

    await chrome.storage.local.set({
      authToken: json.token,
      apiBaseUrl,
      userName: json.user?.name || email,
    });

    passwordInput.value = '';
    await render();
  } catch (err) {
    loginError.textContent = err.message || 'Erro ao conectar.';
    loginError.classList.remove('hidden');
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = 'Entrar';
  }
});

logoutBtn.addEventListener('click', async () => {
  await chrome.storage.local.remove(['authToken', 'userName']);
  await render();
});

openRecorderBtn.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'OPEN_RECORDER_WINDOW' });
  window.close();
});

render();
