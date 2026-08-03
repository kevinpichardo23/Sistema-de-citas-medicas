/* ============================================================
   FORM.JS — validación y envío real del formulario de contacto
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {
  const formulario = document.getElementById('formContacto');
  if (!formulario) return;

  const campos = {
    nombre: document.getElementById('nombre'),
    correo: document.getElementById('correo'),
    asunto: document.getElementById('asunto'),
    mensaje: document.getElementById('mensaje')
  };
  const errores = Object.fromEntries(Object.keys(campos).map(key => [key, document.getElementById(`error${key[0].toUpperCase()}${key.slice(1)}`)]));
  const mensajeExito = document.getElementById('formSuccess');
  const boton = formulario.querySelector('button[type="submit"]');

  function mostrarError(nombre, mensaje) {
    const campo = campos[nombre];
    campo.closest('.form-group')?.classList.add('has-error');
    if (errores[nombre]) errores[nombre].textContent = mensaje;
  }

  function limpiarError(nombre) {
    const campo = campos[nombre];
    campo.closest('.form-group')?.classList.remove('has-error');
    if (errores[nombre]) errores[nombre].textContent = '';
  }

  function validarCampo(nombre) {
    const valor = campos[nombre].value.trim();
    const reglas = {
      nombre: valor.length >= 3 || 'Ingresa tu nombre completo (mínimo 3 caracteres).',
      correo: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor) || 'Ingresa un correo electrónico válido.',
      asunto: valor.length >= 4 || 'Cuéntanos brevemente el asunto de tu mensaje.',
      mensaje: valor.length >= 10 || 'Tu mensaje debe tener al menos 10 caracteres.'
    };
    if (reglas[nombre] !== true) {
      mostrarError(nombre, reglas[nombre]);
      return false;
    }
    limpiarError(nombre);
    return true;
  }

  Object.entries(campos).forEach(([nombre, campo]) => {
    campo.addEventListener('blur', () => validarCampo(nombre));
    campo.addEventListener('input', () => {
      mensajeExito.classList.remove('show', 'error');
      if (campo.closest('.form-group')?.classList.contains('has-error')) validarCampo(nombre);
    });
  });

  formulario.addEventListener('submit', async evento => {
    evento.preventDefault();
    const validos = Object.keys(campos).map(validarCampo).every(Boolean);
    if (!validos) return;

    const original = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enviando...';
    mensajeExito.classList.remove('show', 'error');

    try {
      const response = await fetch('/api/public/contacto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(Object.entries(campos).map(([key, campo]) => [key, campo.value.trim()])))
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.mensaje || 'No fue posible enviar el mensaje.');
      mensajeExito.textContent = data.mensaje;
      mensajeExito.classList.add('show');
      formulario.reset();
      setTimeout(() => mensajeExito.classList.remove('show'), 6500);
    } catch (error) {
      mensajeExito.textContent = error.message;
      mensajeExito.classList.add('show', 'error');
    } finally {
      boton.disabled = false;
      boton.innerHTML = original;
    }
  });
});
