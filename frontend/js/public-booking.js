/* Solicitud pública de citas. No expone funciones administrativas. */
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('formSolicitudCita');
  if (!form) return;

  const especialidad = document.getElementById('solicitudEspecialidad');
  const medico = document.getElementById('solicitudMedico');
  const fecha = document.getElementById('solicitudFecha');
  const hora = document.getElementById('solicitudHora');
  const mensaje = document.getElementById('mensajeSolicitud');
  const boton = form.querySelector('button[type="submit"]');

  const escapeHTML = value => String(value ?? '').replace(/[&<>'"]/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;'
  }[char]));

  const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
  fecha.min = today();

  async function obtener(url, opciones) {
    const respuesta = await fetch(url, opciones);
    const data = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new Error(data.mensaje || 'No fue posible completar la solicitud.');
    return data;
  }

  async function cargarConfiguracionPublica() {
    try {
      const config = await obtener('/api/public/configuracion');
      if (/^\d{2}:\d{2}$/.test(config.hora_apertura || '')) hora.min = config.hora_apertura;
      if (/^\d{2}:\d{2}$/.test(config.hora_cierre || '')) hora.max = config.hora_cierre;
    } catch (_) {
      // Conserva los límites definidos en el HTML cuando la configuración no está disponible.
    }
  }

  async function cargarEspecialidades() {
    especialidad.disabled = true;
    try {
      const datos = await obtener('/api/public/especialidades');
      especialidad.innerHTML = '<option value="">Selecciona una especialidad</option>' +
        datos.map(item => `<option value="${Number(item.id)}">${escapeHTML(item.nombre)}</option>`).join('');
    } catch (error) {
      especialidad.innerHTML = '<option value="">No fue posible cargar las especialidades</option>';
      mensaje.className = 'booking-message error';
      mensaje.textContent = 'No se pudo conectar con el sistema de citas. Inténtalo nuevamente en unos minutos.';
    } finally {
      especialidad.disabled = false;
    }
  }

  async function cargarMedicos() {
    if (!especialidad.value) {
      medico.innerHTML = '<option value="">Primero selecciona una especialidad</option>';
      medico.disabled = true;
      return;
    }
    medico.disabled = true;
    medico.innerHTML = '<option value="">Cargando médicos...</option>';
    try {
      const datos = await obtener(`/api/public/medicos?especialidad_id=${encodeURIComponent(especialidad.value)}`);
      medico.innerHTML = '<option value="">Asignar el primer médico disponible</option>' +
        datos.map(item => `<option value="${Number(item.id)}">${escapeHTML(item.nombre_completo)}</option>`).join('');
      if (!datos.length) medico.innerHTML = '<option value="">No hay médicos activos en esta especialidad</option>';
    } catch {
      medico.innerHTML = '<option value="">No fue posible cargar los médicos</option>';
    } finally {
      medico.disabled = false;
    }
  }

  especialidad.addEventListener('change', cargarMedicos);
  fecha.addEventListener('change', () => {
    fecha.setCustomValidity(fecha.value && fecha.value < today() ? 'Selecciona una fecha actual o futura.' : '');
  });

  document.querySelectorAll('.specialty-book').forEach(btn => {
    btn.addEventListener('click', async () => {
      const nombre = btn.dataset.specialty;
      const opcion = [...especialidad.options].find(option => option.textContent.trim() === nombre);
      if (opcion) {
        especialidad.value = opcion.value;
        await cargarMedicos();
      }
      document.getElementById('agendar')?.scrollIntoView({ behavior: 'smooth' });
    });
  });

  form.addEventListener('submit', async evento => {
    evento.preventDefault();
    mensaje.className = 'booking-message';
    mensaje.textContent = '';
    fecha.setCustomValidity(fecha.value && fecha.value < today() ? 'Selecciona una fecha actual o futura.' : '');
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    boton.disabled = true;
    boton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enviando solicitud...';
    const datos = Object.fromEntries(new FormData(form).entries());
    if (!datos.medico_id) delete datos.medico_id;

    try {
      const resultado = await obtener('/api/public/citas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(datos)
      });
      mensaje.classList.add('success');
      mensaje.textContent = `${resultado.mensaje} Código de seguimiento: ${resultado.codigo}.`;
      form.reset();
      fecha.min = today();
      hora.value = '';
      medico.innerHTML = '<option value="">Primero selecciona una especialidad</option>';
      medico.disabled = true;
    } catch (error) {
      mensaje.classList.add('error');
      mensaje.textContent = error.message;
    } finally {
      boton.disabled = false;
      boton.innerHTML = '<i class="fa-regular fa-calendar-check"></i> Enviar solicitud de cita';
    }
  });

  Promise.all([cargarConfiguracionPublica(), cargarEspecialidades()]);
});
