const TOKEN_KEY = 'vida_plena_token';
const SESSION_KEY = 'vida_plena_session_token';
const THEME_KEY = 'vida_plena_theme';
const RECAPTCHA_SITE_KEY = '6Lcjv3MtAAAAAEoe647GBsZcxDriS0eqd0g4ZRry';
let recaptchaWidgetId = null;
let recaptchaReady = false;

function preferredTheme() {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme, persist = false) {
  const safeTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = safeTheme;
  if (persist) localStorage.setItem(THEME_KEY, safeTheme);
  const button = document.getElementById('loginThemeToggle');
  if (button) {
    const dark = safeTheme === 'dark';
    button.innerHTML = `<i class="fa-solid ${dark ? 'fa-sun' : 'fa-moon'}"></i>`;
    button.setAttribute('aria-label', dark ? 'Activar modo claro' : 'Activar modo oscuro');
    button.title = dark ? 'Activar modo claro' : 'Activar modo oscuro';
  }
  if (window.grecaptcha?.render && recaptchaWidgetId !== null) {
    window.setTimeout(renderRecaptcha, 60);
  }
}

function recaptchaTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function renderRecaptcha() {
  const host = document.getElementById('recaptchaContainer');
  const status = document.getElementById('recaptchaStatus');
  if (!host || !window.grecaptcha?.render) return;

  host.replaceChildren();
  const target = document.createElement('div');
  target.id = `recaptchaWidget_${Date.now()}`;
  host.appendChild(target);
  try {
    recaptchaWidgetId = window.grecaptcha.render(target, {
      sitekey: RECAPTCHA_SITE_KEY,
      theme: recaptchaTheme(),
      size: 'normal',
      callback: () => {
        recaptchaReady = true;
        if (status) status.textContent = '';
      },
      'expired-callback': () => {
        recaptchaReady = false;
        if (status) status.textContent = 'La verificación venció. Complétala nuevamente.';
      },
      'error-callback': () => {
        recaptchaReady = false;
        if (status) status.textContent = 'No se pudo cargar reCAPTCHA. Verifica tu conexión.';
      }
    });
    if (status) status.textContent = '';
  } catch (_) {
    recaptchaWidgetId = null;
    recaptchaReady = false;
    if (status) status.textContent = 'No se pudo iniciar la verificación de seguridad.';
  }
}

function resetRecaptcha() {
  recaptchaReady = false;
  if (window.grecaptcha && recaptchaWidgetId !== null) {
    try { window.grecaptcha.reset(recaptchaWidgetId); } catch (_) { renderRecaptcha(); }
  }
}

function getRecaptchaToken() {
  if (!window.grecaptcha || recaptchaWidgetId === null) return '';
  try { return window.grecaptcha.getResponse(recaptchaWidgetId) || ''; } catch (_) { return ''; }
}

function setLoading(button, loading) {
  button.disabled = loading;
  button.innerHTML = loading
    ? '<i class="fa-solid fa-spinner fa-spin"></i><span>Verificando...</span>'
    : '<span>Iniciar sesión</span><i class="fa-solid fa-arrow-right"></i>';
}

document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(preferredTheme());
  window.addEventListener('vida-plena-recaptcha-ready', renderRecaptcha, { once: true });
  if (window.grecaptcha?.render) renderRecaptcha();
  document.getElementById('loginThemeToggle')?.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });

  const existente = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(SESSION_KEY);
  if (existente) {
    try {
      const r = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${existente}` } });
      if (r.ok) { location.replace('admin.html'); return; }
    } catch (_) {
      // El formulario seguirá disponible si el servidor no responde.
    }
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  }

  const form = document.getElementById('loginForm');
  const email = document.getElementById('loginEmail');
  const password = document.getElementById('loginPassword');
  const remember = document.getElementById('rememberSession');
  const message = document.getElementById('loginMessage');
  const button = document.getElementById('loginButton');
  const toggle = document.getElementById('togglePassword');

  toggle.addEventListener('click', () => {
    const visible = password.type === 'text';
    password.type = visible ? 'password' : 'text';
    toggle.innerHTML = `<i class="fa-regular fa-eye${visible ? '' : '-slash'}"></i>`;
    toggle.setAttribute('aria-pressed', String(!visible));
    toggle.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
    password.focus();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    message.textContent = '';
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const recaptchaToken = getRecaptchaToken();
    if (!recaptchaToken || !recaptchaReady) {
      message.textContent = 'Completa la verificación “No soy un robot”.';
      document.getElementById('recaptchaShell')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setLoading(button, true);
    try {
      const respuesta = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ email: email.value.trim(), password: password.value, recaptchaToken })
      });
      const data = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) throw new Error(data.mensaje || 'No fue posible iniciar sesión.');

      if (remember.checked) {
        localStorage.setItem(TOKEN_KEY, data.token);
        sessionStorage.removeItem(SESSION_KEY);
      } else {
        sessionStorage.setItem(SESSION_KEY, data.token);
        localStorage.removeItem(TOKEN_KEY);
      }
      location.replace('admin.html');
    } catch (error) {
      message.textContent = error instanceof TypeError
        ? 'No se pudo conectar con el servidor. Verifica que el backend esté encendido.'
        : error.message;
      setLoading(button, false);
      resetRecaptcha();
      password.select();
    }
  });
});
