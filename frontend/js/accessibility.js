(() => {
  'use strict';

  const STORAGE_KEY = 'vida_plena_accessibility_v1';
  const THEME_KEY = 'vida_plena_theme';
  const DEFAULTS = Object.freeze({
    fontLevel: 0,
    contrast: false,
    links: false,
    spacing: false,
    grayscale: false,
    motion: false,
    controls: false,
    readable: false
  });
  const FONT_LEVELS = [90, 100, 112, 125, 140];
  const MIN_LEVEL = -1;
  const MAX_LEVEL = 3;

  let state = loadState();
  let panelOpen = false;
  let speaking = false;
  let previousFocus = null;
  let utterance = null;

  function loadState() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        fontLevel: Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Number(parsed.fontLevel) || 0)),
        contrast: Boolean(parsed.contrast),
        links: Boolean(parsed.links),
        spacing: Boolean(parsed.spacing),
        grayscale: Boolean(parsed.grayscale),
        motion: Boolean(parsed.motion),
        controls: Boolean(parsed.controls),
        readable: Boolean(parsed.readable)
      };
    } catch (_) {
      return { ...DEFAULTS };
    }
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function setBooleanAttribute(name, enabled) {
    document.documentElement.dataset[name] = enabled ? 'on' : 'off';
  }

  function currentFontPercent() {
    return FONT_LEVELS[state.fontLevel + 1] || 100;
  }

  function applyState({ announce = false } = {}) {
    document.documentElement.style.fontSize = state.fontLevel === 0 ? '' : `${currentFontPercent()}%`;
    setBooleanAttribute('a11yContrast', state.contrast);
    setBooleanAttribute('a11yLinks', state.links);
    setBooleanAttribute('a11ySpacing', state.spacing);
    setBooleanAttribute('a11yGrayscale', state.grayscale);
    setBooleanAttribute('a11yMotion', state.motion);
    setBooleanAttribute('a11yControls', state.controls);
    setBooleanAttribute('a11yReadable', state.readable);
    updateControls();
    if (announce) announceStatus('Preferencias de accesibilidad actualizadas.');
  }

  function safeTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function setTheme(target) {
    const expected = target === 'dark' ? 'dark' : 'light';
    if (safeTheme() === expected) return;

    const existingToggle = document.querySelector('#publicThemeToggle, #loginThemeToggle, #themeToggle');
    if (existingToggle) {
      existingToggle.click();
      window.setTimeout(updateControls, 30);
      return;
    }

    document.documentElement.dataset.theme = expected;
    try { localStorage.setItem(THEME_KEY, expected); } catch (_) {}
    updateControls();
  }

  function toggleTheme() {
    setTheme(safeTheme() === 'dark' ? 'light' : 'dark');
    announceStatus(safeTheme() === 'dark' ? 'Modo oscuro activado.' : 'Modo claro activado.');
  }

  function createWidget() {
    document.documentElement.classList.toggle('a11y-admin-page', Boolean(document.getElementById('adminApp')));

    const main = document.querySelector('main');
    if (main) {
      if (!main.id) main.id = 'contenidoPrincipal';
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      const skip = document.createElement('a');
      skip.className = 'a11y-skip-link';
      skip.href = `#${main.id}`;
      skip.textContent = 'Saltar al contenido principal';
      skip.addEventListener('click', () => window.setTimeout(() => main.focus(), 0));
      document.body.prepend(skip);
    }


    const wrapper = document.createElement('div');
    wrapper.className = 'a11y-widget';
    wrapper.innerHTML = `
      <button class="a11y-launcher" id="a11yLauncher" type="button" aria-label="Abrir menú de accesibilidad" aria-controls="a11yPanel" aria-expanded="false">
        <i class="fa-solid fa-universal-access" aria-hidden="true"></i>
        <span>Accesibilidad</span>
      </button>
      <div class="a11y-overlay" id="a11yOverlay" aria-hidden="true"></div>
      <section class="a11y-panel" id="a11yPanel" role="dialog" aria-modal="true" aria-labelledby="a11yTitle" aria-hidden="true">
        <header class="a11y-header">
          <small>Preferencias</small>
          <h2 id="a11yTitle">Menú de accesibilidad</h2>
          <p>Ajusta la visualización y la lectura según tus necesidades.</p>
          <button class="a11y-close" id="a11yClose" type="button" aria-label="Cerrar menú de accesibilidad"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </header>
        <div class="a11y-content">
          <div class="a11y-grid">
            ${option('contrast', 'fa-circle-half-stroke', 'Alto contraste', 'Mejora la diferencia entre colores')}
            ${option('links', 'fa-link', 'Resaltar enlaces', 'Subraya y delimita enlaces')}
            ${option('fontUp', 'fa-text-height', 'Aumentar texto', 'Incrementa el tamaño de lectura', true)}
            ${option('fontDown', 'fa-minus', 'Reducir texto', 'Disminuye el tamaño de lectura', true)}
            ${option('spacing', 'fa-arrows-left-right', 'Espaciado de texto', 'Amplía letras, palabras y líneas')}
            ${option('theme', 'fa-moon', 'Modo oscuro', 'Reduce el brillo de la interfaz')}
            ${option('grayscale', 'fa-palette', 'Escala de grises', 'Elimina la dependencia del color')}
            ${option('motion', 'fa-pause', 'Reducir movimiento', 'Detiene animaciones no esenciales')}
            ${option('controls', 'fa-hand-pointer', 'Controles grandes', 'Amplía botones, campos y zonas de toque')}
            ${option('readable', 'fa-font', 'Fuente legible', 'Usa una tipografía más sencilla')}
            ${option('speak', 'fa-volume-high', 'Leer página', 'Reproduce el contenido visible por voz')}
            ${option('focus', 'fa-keyboard', 'Ayuda de teclado', 'Muestra los atajos principales')}
          </div>
          <button class="a11y-reset" id="a11yReset" type="button"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span>Restablecer configuración</span></button>
          <p class="a11y-status" id="a11yStatus" role="status" aria-live="polite"></p>
        </div>
      </section>`;
    document.body.appendChild(wrapper);
  }

  function option(action, icon, title, description, showLevel = false) {
    return `<button class="a11y-option" type="button" data-a11y-action="${action}" aria-pressed="false">
      <span class="a11y-icon"><i class="fa-solid ${icon}" aria-hidden="true"></i></span>
      <strong>${title}</strong>
      <small>${description}</small>
      ${showLevel ? '<span class="a11y-level" data-font-level>100%</span>' : ''}
    </button>`;
  }

  function elements() {
    return {
      launcher: document.getElementById('a11yLauncher'),
      overlay: document.getElementById('a11yOverlay'),
      panel: document.getElementById('a11yPanel'),
      close: document.getElementById('a11yClose'),
      reset: document.getElementById('a11yReset'),
      status: document.getElementById('a11yStatus')
    };
  }

  function updateControls() {
    const pressed = {
      contrast: state.contrast,
      links: state.links,
      spacing: state.spacing,
      theme: safeTheme() === 'dark',
      grayscale: state.grayscale,
      motion: state.motion,
      controls: state.controls,
      readable: state.readable,
      speak: speaking
    };

    document.querySelectorAll('[data-a11y-action]').forEach((button) => {
      const action = button.dataset.a11yAction;
      if (Object.prototype.hasOwnProperty.call(pressed, action)) {
        button.setAttribute('aria-pressed', pressed[action] ? 'true' : 'false');
      }
      if (action === 'speak') {
        const icon = button.querySelector('i');
        const strong = button.querySelector('strong');
        const small = button.querySelector('small');
        icon.className = `fa-solid ${speaking ? 'fa-stop' : 'fa-volume-high'}`;
        strong.textContent = speaking ? 'Detener lectura' : 'Leer página';
        small.textContent = speaking ? 'Detiene la lectura actual' : 'Reproduce el contenido visible por voz';
      }
      if (action === 'fontDown') button.disabled = state.fontLevel <= MIN_LEVEL;
      if (action === 'fontUp') button.disabled = state.fontLevel >= MAX_LEVEL;
    });

    document.querySelectorAll('[data-font-level]').forEach((badge) => {
      badge.textContent = `${currentFontPercent()}%`;
    });
  }

  function openPanel() {
    if (panelOpen) return;
    const { launcher, overlay, panel, close } = elements();
    previousFocus = document.activeElement;
    panelOpen = true;
    launcher.setAttribute('aria-expanded', 'true');
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => close.focus(), 30);
  }

  function closePanel() {
    if (!panelOpen) return;
    const { launcher, overlay, panel } = elements();
    panelOpen = false;
    launcher.setAttribute('aria-expanded', 'false');
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    (previousFocus instanceof HTMLElement ? previousFocus : launcher).focus();
  }

  function announceStatus(message) {
    const status = document.getElementById('a11yStatus');
    if (!status) return;
    status.textContent = '';
    window.setTimeout(() => { status.textContent = message; }, 15);
  }

  function toggleState(key, label) {
    state[key] = !state[key];
    saveState();
    applyState();
    announceStatus(`${label} ${state[key] ? 'activado' : 'desactivado'}.`);
  }

  function changeFont(delta) {
    const next = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, state.fontLevel + delta));
    if (next === state.fontLevel) return;
    state.fontLevel = next;
    saveState();
    applyState();
    announceStatus(`Tamaño del texto ajustado al ${currentFontPercent()} por ciento.`);
  }

  function readableRegion() {
    if (document.getElementById('adminApp')) {
      return document.querySelector('.admin-view.active') || document.querySelector('.admin-main');
    }
    return document.querySelector('main') || document.body;
  }

  function stopSpeaking({ announce = true } = {}) {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    speaking = false;
    utterance = null;
    updateControls();
    if (announce) announceStatus('Lectura detenida.');
  }

  function toggleSpeaking() {
    if (speaking) {
      stopSpeaking();
      return;
    }
    if (!('speechSynthesis' in window)) {
      announceStatus('Este navegador no admite lectura por voz.');
      return;
    }

    const region = readableRegion();
    const clone = region.cloneNode(true);
    clone.querySelectorAll('script, style, nav, button, input, select, textarea, [aria-hidden="true"], .a11y-widget').forEach((node) => node.remove());
    const text = (clone.innerText || clone.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 14000);
    if (!text) {
      announceStatus('No se encontró contenido disponible para leer.');
      return;
    }

    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-DO';
    utterance.rate = .95;
    utterance.pitch = 1;
    utterance.onend = () => {
      speaking = false;
      utterance = null;
      updateControls();
      announceStatus('Lectura finalizada.');
    };
    utterance.onerror = () => {
      speaking = false;
      utterance = null;
      updateControls();
      announceStatus('No fue posible completar la lectura por voz.');
    };
    speaking = true;
    updateControls();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    announceStatus('Lectura por voz iniciada.');
  }

  function showKeyboardHelp() {
    const pageHelp = document.getElementById('adminApp')
      ? 'Tab: avanzar. Mayús más Tab: retroceder. Escape: cerrar ventanas. Ctrl más K: buscar. Ctrl más B: menú lateral.'
      : 'Tab: avanzar. Mayús más Tab: retroceder. Enter o espacio: activar controles. Escape: cerrar este menú.';
    announceStatus(pageHelp);
  }

  function resetAll() {
    state = { ...DEFAULTS };
    saveState();
    applyState();
    setTheme('light');
    stopSpeaking({ announce: false });
    announceStatus('Se restableció la configuración original.');
  }

  function handleAction(action) {
    const map = {
      contrast: () => toggleState('contrast', 'Alto contraste'),
      links: () => toggleState('links', 'Resaltado de enlaces'),
      fontUp: () => changeFont(1),
      fontDown: () => changeFont(-1),
      spacing: () => toggleState('spacing', 'Espaciado de texto'),
      theme: toggleTheme,
      grayscale: () => toggleState('grayscale', 'Escala de grises'),
      motion: () => toggleState('motion', 'Reducción de movimiento'),
      controls: () => toggleState('controls', 'Controles grandes'),
      readable: () => toggleState('readable', 'Fuente legible'),
      speak: toggleSpeaking,
      focus: showKeyboardHelp
    };
    map[action]?.();
  }

  function trapFocus(event) {
    if (!panelOpen || event.key !== 'Tab') return;
    const panel = elements().panel;
    const focusable = [...panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function bindEvents() {
    const { launcher, overlay, close, reset, panel } = elements();
    launcher.addEventListener('click', openPanel);
    overlay.addEventListener('click', closePanel);
    close.addEventListener('click', closePanel);
    reset.addEventListener('click', resetAll);
    panel.addEventListener('click', (event) => {
      const button = event.target.closest('[data-a11y-action]');
      if (button) handleAction(button.dataset.a11yAction);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && panelOpen) closePanel();
      trapFocus(event);
    });
    document.querySelectorAll('#publicThemeToggle, #loginThemeToggle, #themeToggle').forEach((button) => {
      button.addEventListener('click', () => window.setTimeout(updateControls, 0));
    });
    window.addEventListener('beforeunload', () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    });
  }

  function init() {
    createWidget();
    applyState();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
