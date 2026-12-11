const loginForm = document.querySelector('#login-form');
const usernameInput = document.querySelector('#username');
const passwordInput = document.querySelector('#password');
const passwordToggle = document.querySelector('#password-toggle');
const loginSubmit = document.querySelector('#login-submit');
const loginError = document.querySelector('#login-error');
const robotStudent = document.querySelector('#robot-student');

fetch('/api/session', { cache: 'no-store' })
  .then((response) => response.json().catch(() => ({})))
  .then((session) => {
    if (session && session.authenticated) {
      window.location.replace('/admin.html');
    }
  })
  .catch(() => {});

passwordInput.addEventListener('focus', () => {
  robotStudent.classList.add('is-password-focused');
});

passwordInput.addEventListener('blur', () => {
  robotStudent.classList.remove('is-password-focused');
});

passwordToggle.addEventListener('click', () => {
  const showingPassword = passwordInput.type === 'password';
  passwordInput.type = showingPassword ? 'text' : 'password';
  passwordToggle.setAttribute('aria-pressed', String(showingPassword));
  passwordToggle.setAttribute('aria-label', window.t(showingPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'));
  passwordToggle.title = window.t(showingPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
  robotStudent.classList.toggle('is-looking-away', showingPassword);
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.textContent = '';
  loginSubmit.disabled = true;
  loginSubmit.classList.add('is-loading');
  loginSubmit.innerHTML = `${window.t('Vérification…')} <span aria-hidden="true">◌</span>`;

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: usernameInput.value.trim(), password: passwordInput.value })
    });
    let result = {};
    try {
      result = await response.json();
    } catch {
      throw new Error(window.t('Serveur d’administration introuvable. Lancez « node admin-server.js » puis ouvrez http://127.0.0.1:4173/admin-login.html'));
    }
    if (!response.ok) {
      throw new Error(result.error ? window.t(result.error) : window.t('Connexion impossible. Vérifiez vos identifiants.'));
    }
    window.location.replace('/admin.html');
  } catch (error) {
    loginError.textContent = error.message;
    passwordInput.select();
    loginSubmit.disabled = false;
    loginSubmit.classList.remove('is-loading');
    loginSubmit.innerHTML = `${window.t('Se connecter')} <span aria-hidden="true">→</span>`;
  }
});