const TOKEN_KEY = 'vida_plena_token';
const SESSION_KEY = 'vida_plena_session_token';
const THEME_KEY = 'vida_plena_theme';
const SIDEBAR_COLLAPSE_KEY = 'vida_plena_sidebar_collapsed';
const token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(SESSION_KEY);

const state = {
  user: null,
  citas: [],
  citasCalendario: [],
  pacientes: [],
  allPacientes: [],
  medicos: [],
  allMedicos: [],
  especialidades: [],
  notificaciones: [],
  mensajesContacto: [],
  usuarios: [],
  auditoria: [],
  sesiones: [],
  config: {},
  pagination: { citas:null, pacientes:null, medicos:null },
  pages: { citas:1, pacientes:1, medicos:1 },
  calendarDate: new Date(),
  currentView: 'dashboard',
  notificationsInitialized: false,
  unreadNotifications: 0,
  notificationTimer: null,
  reportType: 'citas'
};

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

function repairMojibake(value) {
  if (typeof value !== 'string' || !/[ÃÂ]/.test(value)) return value;
  try {
    const bytes = Uint8Array.from([...value].map(char => char.charCodeAt(0)));
    const repaired = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return repaired.includes('�') ? value : repaired;
  } catch (_) {
    return value;
  }
}

function repairPayload(value) {
  if (Array.isArray(value)) return value.map(repairPayload);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, repairPayload(item)]));
  return repairMojibake(value);
}

function escapeHTML(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[char]));
}

function statusClass(status = '') {
  return `status-${String(status).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-')}`;
}

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDate(value) {
  if (!value) return '—';
  const parts = String(value).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 'Fecha no disponible';
  const [y, m, d] = parts;
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime()) || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return 'Fecha no disponible';
  return new Intl.DateTimeFormat('es-DO', { day:'2-digit', month:'short', year:'numeric' }).format(date);
}

function formatDateTime(value) {
  if (!value) return 'Ahora';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
  return new Intl.DateTimeFormat('es-DO', { dateStyle:'medium', timeStyle:'short' }).format(date);
}

function initials(a = '', b = '') {
  return `${a.trim()[0] || ''}${b.trim()[0] || ''}`.toUpperCase();
}

function notify(message, type = 'success', title = '') {
  const container = $('#toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icon = { error:'fa-circle-exclamation', info:'fa-circle-info', warning:'fa-triangle-exclamation', success:'fa-circle-check' }[type] || 'fa-circle-check';
  const defaultTitle = { error:'No fue posible completar la acción', info:'Información', warning:'Atención', success:'Operación completada' }[type] || 'Operación completada';
  toast.innerHTML = `<i class="fa-solid ${icon}"></i><div><strong>${escapeHTML(title || defaultTitle)}</strong><span>${escapeHTML(message)}</span></div>`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

function preferredTheme() {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme, persist = false) {
  const safeTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = safeTheme;
  if (persist) localStorage.setItem(THEME_KEY, safeTheme);
  const button = $('#themeToggle');
  if (button) {
    const dark = safeTheme === 'dark';
    button.innerHTML = `<i class="fa-solid ${dark ? 'fa-sun' : 'fa-moon'}"></i>`;
    button.setAttribute('aria-label', dark ? 'Activar modo claro' : 'Activar modo oscuro');
    button.title = dark ? 'Activar modo claro' : 'Activar modo oscuro';
  }
}

function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
}


function applySidebarCollapsed(collapsed, persist = false) {
  const desktop = window.matchMedia('(min-width: 1051px)').matches;
  const shouldCollapse = Boolean(collapsed) && desktop;
  document.documentElement.classList.toggle('sidebar-collapsed', shouldCollapse);
  const button = $('#sidebarCollapseToggle');
  if (button) {
    button.setAttribute('aria-expanded', String(!shouldCollapse));
    button.setAttribute('aria-label', shouldCollapse ? 'Expandir menú lateral' : 'Reducir menú lateral');
    button.title = shouldCollapse ? 'Expandir menú lateral' : 'Reducir menú lateral';
  }
  if (persist) localStorage.setItem(SIDEBAR_COLLAPSE_KEY, shouldCollapse ? '1' : '0');
}

function toggleSidebarCollapsed() {
  applySidebarCollapsed(!document.documentElement.classList.contains('sidebar-collapsed'), true);
}

function initializeSidebarCollapse() {
  $$('.side-link').forEach(link => {
    const label = link.querySelector('span')?.textContent?.trim();
    if (label) link.title = label;
  });
  const collapsed = localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
  applySidebarCollapsed(collapsed, false);
  window.addEventListener('resize', debounce(() => {
    const saved = localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
    applySidebarCollapsed(saved, false);
  }, 120));
}

function setMobileSearch(open, focus = false) {
  const search = $('.global-search');
  const button = $('#mobileSearchToggle');
  if (!search || !button) return;
  search.classList.toggle('mobile-show', Boolean(open));
  button.setAttribute('aria-expanded', String(Boolean(open)));
  button.innerHTML = `<i class="fa-solid ${open ? 'fa-xmark' : 'fa-magnifying-glass'}"></i>`;
  button.setAttribute('aria-label', open ? 'Cerrar buscador' : 'Abrir buscador');
  button.title = open ? 'Cerrar buscador' : 'Abrir buscador';
  if (open && focus) setTimeout(() => $('#globalSearch')?.focus(), 50);
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}), Authorization: `Bearer ${token}` };
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, { ...options, headers });
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(SESSION_KEY);
    location.href = 'login.html';
    throw new Error('Sesión expirada.');
  }
  const contentType = response.headers.get('content-type') || '';
  const rawData = contentType.includes('application/json') ? await response.json().catch(() => ({})) : response;
  const data = contentType.includes('application/json') ? repairPayload(rawData) : rawData;
  if (!response.ok) throw new Error(data.mensaje || 'No fue posible completar la solicitud.');
  return data;
}

async function logout() {
  try { await api('/api/auth/logout', { method:'POST' }); } catch (_) {}
  localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(SESSION_KEY);
  location.href = 'login.html';
}

const viewMeta = {
  dashboard: ['Resumen general', 'Panel de control'],
  citas: ['Administración de agenda', 'Citas médicas'],
  pacientes: ['Expedientes administrativos', 'Pacientes'],
  medicos: ['Equipo clínico', 'Médicos'],
  especialidades: ['Catálogo de consultas', 'Especialidades'],
  reportes: ['Análisis administrativo', 'Reportes'],
  calendario: ['Planificación mensual', 'Calendario'],
  notificaciones: ['Centro de avisos', 'Notificaciones'],
  usuarios: ['Seguridad del sistema', 'Usuarios y actividad'],
  configuracion: ['Preferencias generales', 'Configuración'],
  perfil: ['Cuenta administrativa', 'Mi perfil']
};

function showView(view) {
  if (!viewMeta[view]) return;
  if (['usuarios','configuracion'].includes(view) && state.user?.rol !== 'Administrador') {
    notify('Tu rol no tiene permisos para acceder a este módulo.', 'warning');
    view = 'dashboard';
  }
  state.currentView = view;
  $$('.admin-view').forEach(panel => panel.classList.toggle('active', panel.dataset.viewPanel === view));
  $$('.side-link').forEach(link => link.classList.toggle('active', link.dataset.view === view));
  $('#viewEyebrow').textContent = viewMeta[view][0];
  $('#viewTitle').textContent = viewMeta[view][1];
  $('#adminSidebar').classList.remove('open');
  $('#sidebarOverlay').classList.remove('show');
  $('#notificationPopup').classList.remove('show');
  $('#notificationToggle').setAttribute('aria-expanded', 'false');
  setMobileSearch(false);
  if (view === 'calendario') {
    if (!state.citasCalendario.length) loadCalendarAppointments().catch(error => notify(error.message, 'error'));
    else renderCalendar();
  }
  if (view === 'reportes') previewReport();
  if (view === 'notificaciones') loadContactMessages().catch(error => notify(error.message,'error'));
  if (view === 'usuarios' && state.user?.rol === 'Administrador') Promise.all([loadUsers(), loadAudit()]).catch(error => notify(error.message,'error'));
  if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  window.scrollTo({ top:0, behavior:'smooth' });
}

function setUser(user) {
  state.user = user;
  const full = `${user.nombres} ${user.apellidos}`;
  $('#sideUserName').textContent = full;
  $('#sideUserRole').textContent = user.rol;
  $('#topUserName').textContent = full;
  $('#topUserRole').textContent = user.rol;
  $('#welcomeName').textContent = user.nombres;
  $('#profileName').textContent = full;
  $('#profileRole').textContent = user.cargo || user.rol;
  $('#profileEmail').textContent = user.email;
  const admin = user.rol === 'Administrador';
  document.documentElement.dataset.userRole = admin ? 'administrador' : 'recepcionista';
  $$('[data-admin-only]').forEach(element => element.classList.toggle('role-hidden', !admin));
  if (!admin && ['usuarios','configuracion'].includes(state.currentView)) showView('dashboard');
}

function isAdmin() {
  return state.user?.rol === 'Administrador';
}

async function loadDashboard() {
  const data = await api('/api/dashboard');
  const m = data.metricas || {};
  $('#metricToday').textContent = m.citas_hoy || 0;
  $('#metricWeek').textContent = m.citas_semana || 0;
  $('#metricPatients').textContent = m.pacientes || 0;
  $('#metricAttended').textContent = m.atendidas || 0;
  const requested = Number(m.solicitadas || 0);
  $('#sideRequestedCount').textContent = requested;
  $('#sideRequestedCount').style.display = requested ? 'grid' : 'none';
  renderDashboardAppointments(data.proximas || []);
  renderStatusDonut(data.estados || []);
}

function renderDashboardAppointments(rows) {
  const tbody = $('#dashboardAppointments');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state"><i class="fa-regular fa-calendar-xmark"></i>No hay citas próximas.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(row => `<tr>
    <td><div class="table-user"><span class="table-avatar">${escapeHTML(row.paciente.slice(0,2).toUpperCase())}</span><div><strong>${escapeHTML(row.paciente)}</strong><span>${escapeHTML(row.codigo)}</span></div></div></td>
    <td>${escapeHTML(row.medico)}</td><td>${escapeHTML(row.especialidad)}</td>
    <td><strong>${formatDate(row.fecha_cita)}</strong><br><small>${escapeHTML(row.hora_cita)}</small></td>
    <td><span class="status-pill ${statusClass(row.estado)}">${escapeHTML(row.estado)}</span></td>
  </tr>`).join('');
}

function renderStatusDonut(rows) {
  const colors = { Programada:'#1768e8', Confirmada:'#18a86b', Atendida:'#7757e8', Cancelada:'#e65353', Solicitada:'#f59b23' };
  const total = rows.reduce((sum,r) => sum + Number(r.total), 0);
  $('#donutTotal').textContent = total;
  let cursor = 0;
  const stops = rows.map(row => {
    const start = cursor;
    cursor += total ? Number(row.total) / total * 100 : 0;
    return `${colors[row.estado] || '#8496a5'} ${start}% ${cursor}%`;
  });
  $('#statusDonut').style.background = total ? `conic-gradient(${stops.join(',')})` : '#edf2f6';
  $('#statusLegend').innerHTML = rows.map(row => `<div class="legend-item"><i style="background:${colors[row.estado] || '#8496a5'}"></i><span>${escapeHTML(row.estado)}</span><b>${row.total}</b></div>`).join('') || '<span class="empty-state">Sin datos</span>';
}

function normalizePaged(data) {
  if (Array.isArray(data)) return { datos:data, paginacion:{ pagina:1, limite:data.length || 1, total:data.length, paginas:1, tiene_anterior:false, tiene_siguiente:false } };
  return { datos:data?.datos || [], paginacion:data?.paginacion || { pagina:1, limite:1, total:0, paginas:1, tiene_anterior:false, tiene_siguiente:false } };
}

function renderPagination(containerId, meta, target) {
  const container = document.getElementById(containerId);
  if (!container) return;
  if (!meta || meta.paginas <= 1) { container.innerHTML = ''; return; }
  const pages = [];
  const start = Math.max(1, meta.pagina - 2);
  const end = Math.min(meta.paginas, meta.pagina + 2);
  pages.push(`<button type="button" data-page-target="${target}" data-page="${meta.pagina - 1}" ${meta.tiene_anterior ? '' : 'disabled'} aria-label="Página anterior"><i class="fa-solid fa-chevron-left"></i></button>`);
  if (start > 1) pages.push(`<button type="button" data-page-target="${target}" data-page="1">1</button><span>…</span>`);
  for (let page = start; page <= end; page += 1) pages.push(`<button type="button" data-page-target="${target}" data-page="${page}" class="${page === meta.pagina ? 'active' : ''}" aria-current="${page === meta.pagina ? 'page' : 'false'}">${page}</button>`);
  if (end < meta.paginas) pages.push(`<span>…</span><button type="button" data-page-target="${target}" data-page="${meta.paginas}">${meta.paginas}</button>`);
  pages.push(`<button type="button" data-page-target="${target}" data-page="${meta.pagina + 1}" ${meta.tiene_siguiente ? '' : 'disabled'} aria-label="Página siguiente"><i class="fa-solid fa-chevron-right"></i></button>`);
  container.innerHTML = pages.join('');
}

function specialtyKey(name = '') {
  return String(name).trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

async function loadSpecialties() {
  const rows = await api('/api/especialidades');
  const unique = new Map();
  rows.forEach(item => {
    const key = specialtyKey(item.nombre);
    const current = unique.get(key);
    if (!current || Number(item.id) < Number(current.id)) unique.set(key, item);
  });
  state.especialidades = [...unique.values()].sort((a,b) => a.nombre.localeCompare(b.nombre, 'es'));
  renderSpecialties();
}

function specialtyIcon(name = '') {
  const value = specialtyKey(name);
  if (value.includes('cardio')) return 'fa-heart-pulse';
  if (value.includes('gine')) return 'fa-venus';
  if (value.includes('laboratorio')) return 'fa-flask-vial';
  if (value.includes('medicina general') || value === 'general') return 'fa-user-doctor';
  if (value.includes('odonto')) return 'fa-tooth';
  if (value.includes('pedia')) return 'fa-child-reaching';
  if (value.includes('tele')) return 'fa-video';
  return 'fa-stethoscope';
}

function renderSpecialties() {
  const grid = $('#specialtiesGrid');
  if (!state.especialidades.length) { grid.innerHTML = '<div class="empty-state">No hay especialidades registradas.</div>'; return; }
  grid.innerHTML = state.especialidades.map((item) => `<article class="specialty-admin-card">
    <div class="specialty-admin-icon" aria-hidden="true"><i class="fa-solid ${specialtyIcon(item.nombre)}"></i></div>
    <h3>${escapeHTML(item.nombre)}</h3><p>${escapeHTML(item.descripcion || 'Sin descripción registrada.')}</p>
    <div class="specialty-meta"><span>${item.duracion_minutos} minutos</span><span>${item.medicos} médicos</span><span class="status-pill ${statusClass(item.estado)}">${item.estado}</span></div>
    <div class="specialty-admin-footer"><strong>RD$ ${Number(item.precio || 0).toLocaleString('es-DO')}</strong>${isAdmin() ? `<div><button class="action-btn" type="button" data-edit="especialidad" data-id="${item.id}" title="Editar especialidad" aria-label="Editar ${escapeHTML(item.nombre)}"><i class="fa-solid fa-pen"></i></button><button class="action-btn warning" type="button" data-toggle-specialty="${item.id}" data-specialty-state="${item.estado}" title="${item.estado==='Activa'?'Deshabilitar':'Habilitar'} especialidad" aria-label="${item.estado==='Activa'?'Deshabilitar':'Habilitar'} ${escapeHTML(item.nombre)}"><i class="fa-solid ${item.estado==='Activa'?'fa-ban':'fa-circle-check'}"></i></button><button class="action-btn danger" type="button" data-delete="especialidad" data-id="${item.id}" title="Eliminar especialidad" aria-label="Eliminar definitivamente ${escapeHTML(item.nombre)}"><i class="fa-solid fa-trash-can"></i></button></div>` : '<span class="readonly-label"><i class="fa-solid fa-eye"></i> Solo lectura</span>'}</div>
  </article>`).join('');
}

async function loadAllPatients() {
  state.allPacientes = await api('/api/pacientes');
}

async function loadPatients(q = '', page = state.pages.pacientes) {
  const params = new URLSearchParams({ paginado:'1', pagina:String(page), limite:'10' });
  if (q) params.set('q', q);
  const result = normalizePaged(await api(`/api/pacientes?${params.toString()}`));
  state.pacientes = result.datos;
  state.pagination.pacientes = result.paginacion;
  state.pages.pacientes = result.paginacion.pagina;
  renderPatients();
}

async function reloadPatients() {
  const q = $('#patientSearch')?.value.trim() || '';
  await Promise.all([loadAllPatients(), loadPatients(q, state.pages.pacientes)]);
}

function renderPatients() {
  const tbody = $('#patientsTable');
  const meta = state.pagination.pacientes;
  $('#patientsCount').textContent = `${meta?.total ?? state.pacientes.length} pacientes`;
  renderPagination('patientsPagination', meta, 'pacientes');
  if (!state.pacientes.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty-state"><i class="fa-solid fa-user-slash"></i>No se encontraron pacientes.</td></tr>'; return; }
  tbody.innerHTML = state.pacientes.map(p => `<tr>
    <td><div class="table-user"><span class="table-avatar">${initials(p.nombres,p.apellidos)}</span><div><strong>${escapeHTML(p.nombres)} ${escapeHTML(p.apellidos)}</strong><span>${escapeHTML(p.sexo || 'No especificado')}</span></div></div></td>
    <td>${escapeHTML(p.documento || 'No registrado')}</td>
    <td><strong>${escapeHTML(p.telefono)}</strong><br><small>${escapeHTML(p.email || 'Sin correo')}</small></td>
    <td>${formatDate(p.fecha_nacimiento)}</td><td>${escapeHTML(p.seguro || 'Sin seguro')}</td>
    <td><span class="status-pill ${statusClass(p.estado)}">${escapeHTML(p.estado)}</span></td>
    <td><div class="table-actions"><button class="action-btn" type="button" data-edit="paciente" data-id="${p.id}" title="Editar paciente" aria-label="Editar paciente"><i class="fa-solid fa-pen"></i></button><button class="action-btn danger" type="button" data-delete="paciente" data-id="${p.id}" title="Desactivar paciente" aria-label="Desactivar paciente"><i class="fa-solid fa-user-slash"></i></button></div></td>
  </tr>`).join('');
}

async function loadAllDoctors() {
  state.allMedicos = await api('/api/medicos');
}

async function loadDoctors(q = '', page = state.pages.medicos) {
  const params = new URLSearchParams({ paginado:'1', pagina:String(page), limite:'9' });
  if (q) params.set('q', q);
  const result = normalizePaged(await api(`/api/medicos?${params.toString()}`));
  state.medicos = result.datos;
  state.pagination.medicos = result.paginacion;
  state.pages.medicos = result.paginacion.pagina;
  renderDoctors();
}

async function reloadDoctors() {
  const q = $('#doctorSearch')?.value.trim() || '';
  await Promise.all([loadAllDoctors(), loadDoctors(q, state.pages.medicos)]);
}

function doctorIcon(specialty = '') {
  const value = specialty.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (value.includes('cardio')) return 'fa-heart-pulse';
  if (value.includes('pedia')) return 'fa-baby';
  if (value.includes('odonto')) return 'fa-tooth';
  if (value.includes('gine')) return 'fa-venus';
  if (value.includes('laboratorio')) return 'fa-flask-vial';
  if (value.includes('tele')) return 'fa-video';
  return 'fa-user-doctor';
}

function renderDoctors() {
  const grid = $('#doctorsGrid');
  renderPagination('doctorsPagination', state.pagination.medicos, 'medicos');
  if (!state.medicos.length) { grid.innerHTML = '<div class="empty-state">No se encontraron médicos.</div>'; return; }
  grid.innerHTML = state.medicos.map((m, index) => `<article class="doctor-card" style="--doctor-index:${index % 6}">
    <div class="doctor-head"><span class="doctor-avatar" aria-hidden="true"><i class="fa-solid ${doctorIcon(m.especialidad)}"></i></span><div><h3>${escapeHTML(m.nombre_completo)}</h3><span>${escapeHTML(m.especialidad)}</span></div></div>
    <div class="doctor-info"><span><i class="fa-solid fa-id-badge"></i>${escapeHTML(m.codigo)} · ${escapeHTML(m.exequatur || 'Sin exequátur')}</span><span><i class="fa-regular fa-envelope"></i>${escapeHTML(m.email || 'Sin correo')}</span><span><i class="fa-solid fa-phone"></i>${escapeHTML(m.telefono || 'Sin teléfono')}</span><span><i class="fa-regular fa-clock"></i>${escapeHTML(m.horario)}</span></div>
    <div class="doctor-footer"><span class="status-pill ${statusClass(m.estado)}">${escapeHTML(m.estado)}</span>${isAdmin() ? `<div class="table-actions"><button class="action-btn" type="button" data-edit="medico" data-id="${m.id}" title="Editar médico" aria-label="Editar médico"><i class="fa-solid fa-pen"></i></button><button class="action-btn danger" type="button" data-delete="medico" data-id="${m.id}" title="Desactivar médico" aria-label="Desactivar médico"><i class="fa-solid fa-ban"></i></button></div>` : '<span class="readonly-label"><i class="fa-solid fa-eye"></i> Solo lectura</span>'}</div>
  </article>`).join('');
}

async function loadAppointments(page = state.pages.citas) {
  const params = new URLSearchParams({ paginado:'1', pagina:String(page), limite:'12' });
  const q = $('#appointmentSearch')?.value.trim();
  const estado = $('#appointmentStatus')?.value;
  const desde = $('#appointmentFrom')?.value;
  const hasta = $('#appointmentTo')?.value;
  const archivadas = $('#appointmentArchive')?.value;
  if (!validDateRange(desde, hasta)) return;
  if (q) params.set('q', q); if (estado) params.set('estado', estado); if (desde) params.set('desde', desde); if (hasta) params.set('hasta', hasta); if (archivadas) params.set('archivadas', archivadas);
  const result = normalizePaged(await api(`/api/citas?${params.toString()}`));
  state.citas = result.datos;
  state.pagination.citas = result.paginacion;
  state.pages.citas = result.paginacion.pagina;
  renderAppointments();
}

async function loadCalendarAppointments() {
  state.citasCalendario = await api('/api/citas');
  renderCalendar();
}

function renderAppointments() {
  const tbody = $('#appointmentsTable');
  const meta = state.pagination.citas;
  $('#appointmentsCount').textContent = `${meta?.total ?? state.citas.length} registros`;
  renderPagination('appointmentsPagination', meta, 'citas');
  if (!state.citas.length) { tbody.innerHTML = '<tr><td colspan="9" class="empty-state"><i class="fa-regular fa-calendar-xmark"></i>No se encontraron citas.</td></tr>'; return; }
  tbody.innerHTML = state.citas.map(c => `<tr>
    <td><strong>${escapeHTML(c.codigo)}</strong></td>
    <td><div class="table-user"><span class="table-avatar">${escapeHTML(c.paciente.slice(0,2).toUpperCase())}</span><div><strong>${escapeHTML(c.paciente)}</strong><span>${escapeHTML(c.telefono)}</span></div></div></td>
    <td>${escapeHTML(c.especialidad)}</td><td>${escapeHTML(c.medico)}</td><td>${formatDate(c.fecha_cita)}</td><td>${escapeHTML(c.hora_cita)}</td>
    <td><span class="status-pill ${statusClass(c.estado)}">${escapeHTML(c.estado)}</span>${c.archivada ? '<small class="archived-note">Archivada</small>' : ''}</td><td>${escapeHTML(c.origen)}</td>
    <td>${c.archivada ? '<span class="readonly-label"><i class="fa-solid fa-box-archive"></i> Historial</span>' : `<div class="table-actions"><button class="action-btn" type="button" data-edit="cita" data-id="${c.id}" title="Editar cita" aria-label="Editar cita ${escapeHTML(c.codigo)}"><i class="fa-solid fa-pen"></i></button><button class="action-btn danger" type="button" data-delete="cita" data-id="${c.id}" title="Cancelar y archivar cita" aria-label="Archivar cita ${escapeHTML(c.codigo)}"><i class="fa-solid fa-box-archive"></i></button></div>`}</td>
  </tr>`).join('');
}

async function loadNotifications({ silent = false } = {}) {
  const previousUnread = state.unreadNotifications;
  state.notificaciones = await api('/api/notificaciones');
  const unread = state.notificaciones.filter(n => !n.leida).length;
  state.unreadNotifications = unread;
  renderNotifications();
  if (state.notificationsInitialized && !silent && unread > previousUnread) {
    notify(`Tienes ${unread - previousUnread} nueva${unread - previousUnread === 1 ? '' : 's'} notificación${unread - previousUnread === 1 ? '' : 'es'}.`, 'info', 'Nuevo aviso');
  }
  state.notificationsInitialized = true;
}

function notificationHTML(n, compact = false) {
  const icon = { info:'fa-circle-info', success:'fa-circle-check', warning:'fa-triangle-exclamation', danger:'fa-circle-exclamation' }[n.tipo] || 'fa-circle-info';
  const view = viewMeta[n.enlace] ? n.enlace : 'notificaciones';
  return `<article class="notification-item ${n.leida ? '' : 'unread'}" data-notification-open="${n.id}" data-notification-view="${view}" tabindex="0" role="button" aria-label="Abrir notificación: ${escapeHTML(n.titulo)}">
    <div class="notification-icon ${escapeHTML(n.tipo)}"><i class="fa-solid ${icon}"></i></div>
    <div class="notification-copy"><strong>${escapeHTML(n.titulo)}</strong><p>${escapeHTML(n.mensaje)}</p><span>${formatDateTime(n.creado_en)}</span></div>
    ${n.leida ? '<i class="notification-read-check fa-solid fa-check" title="Leída"></i>' : `<button type="button" data-read-notification="${n.id}">${compact ? 'Leer' : 'Marcar leída'}</button>`}
  </article>`;
}

function renderNotifications() {
  const unread = state.notificaciones.filter(n => !n.leida).length;
  $('#notificationBadge').textContent = unread;
  $('#notificationBadge').style.display = unread ? 'grid' : 'none';
  $('#sideNotifCount').textContent = unread;
  $('#sideNotifCount').style.display = unread ? 'grid' : 'none';
  $('#popupUnreadText').textContent = unread ? `${unread} sin leer` : 'Sin pendientes';
  $('#markAllRead').disabled = unread === 0;
  $('#markAllReadPage').disabled = unread === 0;
  document.title = unread ? `(${unread}) Panel administrativo | Vida Plena` : 'Panel administrativo | Vida Plena';
  $('#popupNotificationList').innerHTML = state.notificaciones.slice(0,6).map(n => notificationHTML(n,true)).join('') || '<div class="empty-state">No hay notificaciones.</div>';
  $('#notificationPageList').innerHTML = state.notificaciones.map(n => notificationHTML(n)).join('') || '<div class="empty-state">No hay notificaciones.</div>';
}

async function markNotification(id, { navigate = false, view = 'notificaciones' } = {}) {
  try {
    await api(`/api/notificaciones/${id}/leida`, { method:'PUT' });
    await loadNotifications({ silent: true });
    if (navigate) showView(view);
  } catch (error) {
    notify(error.message, 'error');
  }
}

async function markAllNotifications() {
  const buttons = [$('#markAllRead'), $('#markAllReadPage')];
  buttons.forEach(button => { if (button) button.disabled = true; });
  try {
    await api('/api/notificaciones/leidas/todas', { method:'PUT' });
    await loadNotifications({ silent: true });
    notify('Todas las notificaciones fueron marcadas como leídas.');
  } catch (error) {
    notify(error.message, 'error');
  }
}

async function loadContactMessages() {
  state.mensajesContacto = await api('/api/mensajes-contacto');
  renderContactMessages();
}

function renderContactMessages() {
  const list = $('#contactMessageList');
  if (!list) return;
  list.innerHTML = state.mensajesContacto.map(item => `<article class="contact-message-item">
    <div class="contact-message-head"><div><strong>${escapeHTML(item.nombre)}</strong><a href="mailto:${escapeHTML(item.correo)}">${escapeHTML(item.correo)}</a></div><span class="status-pill ${statusClass(item.estado)}">${escapeHTML(item.estado)}</span></div>
    <h4>${escapeHTML(item.asunto)}</h4><p>${escapeHTML(item.mensaje)}</p>
    <div class="contact-message-footer"><span>${formatDateTime(item.creado_en)}</span><select data-contact-status="${item.id}" aria-label="Cambiar estado del mensaje"><option ${item.estado==='Nuevo'?'selected':''}>Nuevo</option><option ${item.estado==='Leído'?'selected':''}>Leído</option><option ${item.estado==='Respondido'?'selected':''}>Respondido</option><option ${item.estado==='Archivado'?'selected':''}>Archivado</option></select></div>
  </article>`).join('') || '<div class="empty-state">No hay mensajes de contacto.</div>';
}

async function updateContactMessage(id, estado) {
  try {
    const result = await api(`/api/mensajes-contacto/${id}`, { method:'PUT', body:JSON.stringify({ estado }) });
    notify(result.mensaje);
    await loadContactMessages();
  } catch (error) { notify(error.message,'error'); }
}

async function loadUsers() {
  if (!isAdmin()) return;
  state.usuarios = await api('/api/usuarios');
  renderUsers();
}

function renderUsers() {
  const tbody = $('#usersTable');
  if (!tbody) return;
  $('#usersCount').textContent = `${state.usuarios.length} usuario${state.usuarios.length === 1 ? '' : 's'}`;
  if (!state.usuarios.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No hay usuarios registrados.</td></tr>';
    return;
  }
  tbody.innerHTML = state.usuarios.map(user => `<tr>
    <td><div class="table-user"><span class="table-avatar">${initials(user.nombres,user.apellidos)}</span><div><strong>${escapeHTML(user.nombres)} ${escapeHTML(user.apellidos)}</strong><span>${escapeHTML(user.telefono || 'Sin teléfono')}</span></div></div></td>
    <td>${escapeHTML(user.email)}</td><td><span class="role-pill">${escapeHTML(user.rol)}</span></td><td>${escapeHTML(user.cargo || '—')}</td>
    <td>${Number(user.sesiones_activas || 0)}</td><td>${user.ultimo_acceso ? formatDateTime(user.ultimo_acceso) : 'Nunca'}</td>
    <td><span class="status-pill ${statusClass(user.estado)}">${escapeHTML(user.estado)}</span></td>
    <td><div class="table-actions"><button class="action-btn" type="button" data-edit="usuario" data-id="${user.id}" title="Editar usuario"><i class="fa-solid fa-pen"></i></button>${Number(user.id) === Number(state.user?.id) ? '' : `<button class="action-btn danger" type="button" data-delete="usuario" data-id="${user.id}" title="Desactivar usuario"><i class="fa-solid fa-user-lock"></i></button>`}</div></td>
  </tr>`).join('');
}

async function loadAudit() {
  if (!isAdmin()) return;
  state.auditoria = await api('/api/auditoria?limite=50');
  const tbody = $('#auditTable');
  if (!tbody) return;
  tbody.innerHTML = state.auditoria.map(item => `<tr><td>${formatDateTime(item.creado_en)}</td><td>${escapeHTML(item.usuario)}</td><td><span class="audit-action">${escapeHTML(item.accion.replaceAll('_',' '))}</span></td><td>${escapeHTML(item.entidad)}</td><td>${escapeHTML(item.entidad_id || '—')}</td></tr>`).join('') || '<tr><td colspan="5" class="empty-state">Todavía no hay actividad registrada.</td></tr>';
}

function sessionDevice(agent = '') {
  const value = String(agent).toLowerCase();
  if (value.includes('mobile') || value.includes('android') || value.includes('iphone')) return ['fa-mobile-screen-button','Dispositivo móvil'];
  if (value.includes('tablet') || value.includes('ipad')) return ['fa-tablet-screen-button','Tableta'];
  return ['fa-computer','Computadora'];
}

async function loadSessions() {
  state.sesiones = await api('/api/perfil/sesiones');
  renderSessions();
}

function renderSessions() {
  const list = $('#sessionList');
  if (!list) return;
  list.innerHTML = state.sesiones.map(session => {
    const [icon,device] = sessionDevice(session.agente);
    return `<article class="session-item ${session.actual ? 'current' : ''}"><i class="fa-solid ${icon}"></i><div><strong>${device}${session.actual ? ' · Sesión actual' : ''}</strong><span>${escapeHTML(session.ip || 'IP no disponible')} · Inició ${formatDateTime(session.creado_en)}</span><small>Expira ${formatDateTime(session.expira_en)}</small></div>${session.actual ? '<span class="current-session">Actual</span>' : `<button type="button" data-revoke-session="${session.id}" title="Cerrar esta sesión" aria-label="Cerrar esta sesión"><i class="fa-solid fa-xmark"></i></button>`}</article>`;
  }).join('') || '<div class="empty-state">No hay sesiones activas.</div>';
  const extra = state.sesiones.filter(session => !session.actual).length;
  const button = $('#closeOtherSessions');
  if (button) button.disabled = extra === 0;
}

async function revokeSession(id) {
  try {
    const result = await api(`/api/perfil/sesiones/${id}`, { method:'DELETE' });
    notify(result.mensaje);
    await loadSessions();
  } catch (error) { notify(error.message,'error'); }
}

async function closeOtherSessions() {
  try {
    const result = await api('/api/perfil/sesiones', { method:'DELETE' });
    notify(result.mensaje);
    await loadSessions();
  } catch (error) { notify(error.message,'error'); }
}

async function loadConfig() {
  state.config = await api('/api/configuracion');
  const form = $('#settingsForm');
  Object.entries(state.config).forEach(([key,value]) => {
    const field = form.elements[key];
    if (!field) return;
    if (field.type === 'checkbox') field.checked = String(value) === 'true';
    else field.value = value || '';
  });
}

function fillProfile() {
  const f = $('#profileForm');
  ['nombres','apellidos','telefono','cargo','email'].forEach(key => { if (f.elements[key]) f.elements[key].value = state.user[key] || ''; });
}

function validDateRange(from, to) {
  if (!from || !to || from <= to) return true;
  notify('La fecha inicial no puede ser posterior a la fecha final.', 'error');
  return false;
}

const REPORT_TYPES = {
  citas: {
    endpoint: '/api/reportes/resumen', exportPath: 'citas', status: true,
    kicker: 'Reporte de citas médicas', title: 'Información operativa lista para entregar',
    text: 'Consulta cada cita con paciente, médico, especialidad, fecha y estado.'
  },
  medicos: {
    endpoint: '/api/reportes/medicos/resumen', exportPath: 'medicos', status: false,
    kicker: 'Rendimiento del equipo médico', title: 'Carga de trabajo, atención y cancelaciones',
    text: 'Identifica al personal con mayor demanda, médicos subutilizados y tasas de cancelación.'
  },
  especialidades: {
    endpoint: '/api/reportes/especialidades/resumen', exportPath: 'especialidades', status: false,
    kicker: 'Demanda por especialidad', title: 'Capacidad clínica frente a la demanda real',
    text: 'Compara citas, médicos activos y presión asistencial para cada especialidad.'
  }
};

function reportParams() {
  const p = new URLSearchParams();
  if ($('#reportFrom').value) p.set('desde', $('#reportFrom').value);
  if ($('#reportTo').value) p.set('hasta', $('#reportTo').value);
  if (state.reportType === 'citas' && $('#reportStatus').value) p.set('estado', $('#reportStatus').value);
  return p;
}

function setReportMetrics(items) {
  items.forEach((item, index) => {
    const position = index + 1;
    $(`#reportMetricLabel${position}`).textContent = item.label;
    $(`#reportMetricValue${position}`).textContent = item.value;
  });
}

function renderReportInsights(items = []) {
  const styles = [
    { icon:'fa-chart-line', tone:'primary' },
    { icon:'fa-triangle-exclamation', tone:'warning' },
    { icon:'fa-lightbulb', tone:'info' }
  ];
  $('#reportInsights').innerHTML = (items.length ? items : ['No hay información suficiente para generar hallazgos.'])
    .slice(0,3)
    .map((item,index) => {
      const style = styles[index] || { icon:'fa-circle-info', tone:'info' };
      return `<article class="report-insight-card insight-${style.tone}"><span class="report-insight-icon"><i class="fa-solid ${style.icon}" aria-hidden="true"></i></span><p>${escapeHTML(item)}</p></article>`;
    }).join('');
}

function setReportType(type, { preview = true } = {}) {
  if (!REPORT_TYPES[type]) return;
  state.reportType = type;
  const config = REPORT_TYPES[type];
  $$('[data-report-type]').forEach(button => {
    const active = button.dataset.reportType === type;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  $('#reportHeroKicker').textContent = config.kicker;
  $('#reportHeroTitle').textContent = config.title;
  $('#reportHeroText').textContent = config.text;
  $('#reportStatus').disabled = !config.status;
  $('#reportStatusWrap').classList.toggle('disabled-filter', !config.status);
  $('#reportStatusHelp').textContent = config.status ? 'Filtra el detalle de citas por estado.' : 'El análisis agregado considera todos los estados para calcular tasas y carga.';
  if (!config.status) $('#reportStatus').value = '';
  if (preview) previewReport();
}

function renderAppointmentsReport(data) {
  setReportMetrics([
    {label:'Total de citas',value:data.resumen.total || 0},
    {label:'Confirmadas',value:data.resumen.Confirmada || 0},
    {label:'Atendidas',value:data.resumen.Atendida || 0},
    {label:'Canceladas',value:data.resumen.Cancelada || 0}
  ]);
  $('#reportPreviewHead').innerHTML = '<tr><th>Código</th><th>Paciente</th><th>Especialidad</th><th>Médico</th><th>Fecha</th><th>Estado</th></tr>';
  $('#reportPreviewTable').innerHTML = data.registros.slice(0,20).map(r => `<tr><td><strong>${escapeHTML(r.codigo)}</strong></td><td>${escapeHTML(r.paciente)}</td><td>${escapeHTML(r.especialidad)}</td><td>${escapeHTML(r.medico)}</td><td>${formatDate(r.fecha_cita)}</td><td><span class="status-pill ${statusClass(r.estado)}">${escapeHTML(r.estado)}</span></td></tr>`).join('') || '<tr><td colspan="6" class="empty-state">Sin registros para los filtros seleccionados.</td></tr>';
  const total = data.resumen.total || 0;
  const attended = data.resumen.Atendida || 0;
  const cancelled = data.resumen.Cancelada || 0;
  renderReportInsights([
    total ? `${attended} de ${total} cita(s) fueron atendidas (${((attended/total)*100).toFixed(1)}%).` : 'No hay citas dentro del rango seleccionado.',
    total ? `${cancelled} cita(s) fueron canceladas (${((cancelled/total)*100).toFixed(1)}%).` : 'No hay cancelaciones para analizar.',
    `La vista previa muestra hasta 20 registros; la exportación incluye el conjunto completo.`
  ]);
  return data.registros.length;
}

function renderDoctorsReport(data) {
  setReportMetrics([
    {label:'Médicos evaluados',value:data.resumen.total_medicos || 0},
    {label:'Con actividad',value:data.resumen.medicos_con_actividad || 0},
    {label:'Total de citas',value:data.resumen.total_citas || 0},
    {label:'Cancelación global',value:`${data.resumen.tasa_cancelacion_global || 0}%`}
  ]);
  $('#reportPreviewHead').innerHTML = '<tr><th>Médico</th><th>Especialidad</th><th>Total</th><th>Atendidas</th><th>Canceladas</th><th>Tasa</th><th>Prom./semana</th><th>Prom./mes</th></tr>';
  $('#reportPreviewTable').innerHTML = data.registros.slice(0,20).map(r => `<tr><td><strong>${escapeHTML(r.medico)}</strong><small class="report-row-note">${escapeHTML(r.codigo)} · ${escapeHTML(r.estado)}</small></td><td>${escapeHTML(r.especialidad)}</td><td>${r.total_citas}</td><td>${r.atendidas}</td><td>${r.canceladas}</td><td><span class="performance-rate ${r.tasa_cancelacion >= 30 ? 'high' : r.tasa_cancelacion >= 15 ? 'medium' : 'low'}">${r.tasa_cancelacion}%</span></td><td>${r.promedio_semana}</td><td>${r.promedio_mes}</td></tr>`).join('') || '<tr><td colspan="8" class="empty-state">No hay médicos para analizar.</td></tr>';
  renderReportInsights(data.hallazgos);
  return data.registros.length;
}

function renderSpecialtiesReport(data) {
  setReportMetrics([
    {label:'Especialidades',value:data.resumen.total_especialidades || 0},
    {label:'Médicos activos',value:data.resumen.medicos_activos || 0},
    {label:'Total de citas',value:data.resumen.total_citas || 0},
    {label:'Mayor demanda',value:data.resumen.mayor_demanda || 'Sin datos'}
  ]);
  $('#reportPreviewHead').innerHTML = '<tr><th>Especialidad</th><th>Médicos activos</th><th>Total médicos</th><th>Citas</th><th>Atendidas</th><th>Canceladas</th><th>Demanda</th><th>Citas/médico</th></tr>';
  $('#reportPreviewTable').innerHTML = data.registros.slice(0,20).map(r => `<tr><td><strong>${escapeHTML(r.especialidad)}</strong><small class="report-row-note">${escapeHTML(r.estado)}</small></td><td>${r.medicos_activos}</td><td>${r.total_medicos}</td><td>${r.total_citas}</td><td>${r.atendidas}</td><td>${r.canceladas}</td><td><span class="demand-share">${r.participacion_demanda}%</span></td><td>${r.citas_por_medico_activo}</td></tr>`).join('') || '<tr><td colspan="8" class="empty-state">No hay especialidades para analizar.</td></tr>';
  renderReportInsights(data.hallazgos);
  return data.registros.length;
}

async function previewReport() {
  if (!token || !$('#reportPreviewTable')) return;
  if (!validDateRange($('#reportFrom').value, $('#reportTo').value)) return;
  const config = REPORT_TYPES[state.reportType];
  $('#previewReport').disabled = true;
  try {
    const query = reportParams().toString();
    const data = await api(`${config.endpoint}${query ? `?${query}` : ''}`);
    const count = state.reportType === 'citas' ? renderAppointmentsReport(data) : state.reportType === 'medicos' ? renderDoctorsReport(data) : renderSpecialtiesReport(data);
    $('#reportPreviewCount').textContent = `${count} registro${count === 1 ? '' : 's'}`;
    const from = $('#reportFrom').value; const to = $('#reportTo').value;
    $('#reportRangeText').textContent = from || to ? `${from ? formatDate(from) : 'Inicio'} — ${to ? formatDate(to) : 'Hoy'}` : 'Rango completo';
  } catch (error) { notify(error.message,'error'); }
  finally { $('#previewReport').disabled = false; }
}

async function downloadReport(type) {
  if (!validDateRange($('#reportFrom').value, $('#reportTo').value)) return;
  const config = REPORT_TYPES[state.reportType];
  const button = type === 'pdf' ? $('#downloadPdf') : $('#downloadExcel');
  button.disabled = true;
  try {
    const query = reportParams().toString();
    const response = await api(`/api/reportes/${config.exportPath}/${type}${query ? `?${query}` : ''}`);
    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="?([^";]+)"?/);
    const filename = match ? match[1] : `reporte-${config.exportPath}.${type === 'excel' ? 'xlsx' : 'pdf'}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Reporte de ${config.exportPath} en ${type.toUpperCase()} generado correctamente.`);
  } catch (error) { notify(error.message,'error'); }
  finally { button.disabled = false; }
}

function renderCalendar() {
  const grid = $('#calendarGrid');
  if (!grid) return;
  const base = state.calendarDate;
  const year = base.getFullYear(); const month = base.getMonth();
  $('#calendarTitle').textContent = new Intl.DateTimeFormat('es-DO',{month:'long',year:'numeric'}).format(base).replace(/^./,c=>c.toUpperCase());
  const first = new Date(year,month,1); const start = new Date(year,month,1-first.getDay());
  const todayKey = localDateKey();
  const cells = [];
  for (let i=0;i<42;i++) {
    const day = new Date(start); day.setDate(start.getDate()+i);
    const key = `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
    const events = state.citasCalendario.filter(c => c.fecha_cita === key);
    cells.push(`<div class="calendar-day ${day.getMonth() === month ? '' : 'outside'} ${key === todayKey ? 'today' : ''}"><span class="day-number">${day.getDate()}</span><div class="calendar-events">${events.slice(0,3).map(e=>`<button type="button" class="calendar-event ${statusClass(e.estado).replace('status-','')}" data-edit="cita" data-id="${e.id}" title="${escapeHTML(e.paciente)} · ${escapeHTML(e.hora_cita)}">${escapeHTML(e.hora_cita)} ${escapeHTML(e.paciente)}</button>`).join('')}${events.length>3?`<small>+${events.length-3} más</small>`:''}</div></div>`);
  }
  grid.innerHTML = cells.join('');
}

const schemas = {
  paciente: {
    title:'Paciente', eyebrow:'Expediente administrativo', endpoint:'/api/pacientes',
    fields: [
      ['documento','Documento','text','Ej.: 001-0000001-1'],['nombres','Nombres *','text','Nombres'],['apellidos','Apellidos *','text','Apellidos'],['fecha_nacimiento','Fecha de nacimiento','date',''],
      ['sexo','Sexo','select',['No especificado','Femenino','Masculino','Otro']],['telefono','Teléfono *','tel','(809) 555-0101'],['email','Correo electrónico','email','correo@ejemplo.com'],['seguro','Seguro médico','text','Ej.: SENASA'],
      ['direccion','Dirección','textarea','Dirección del paciente','full'],['estado','Estado','select',['Activo','Inactivo']]
    ]
  },
  medico: {
    title:'Médico', eyebrow:'Equipo clínico', endpoint:'/api/medicos',
    fields: [
      ['codigo','Código *','text','MED-001'],['nombres','Nombres *','text','Nombres'],['apellidos','Apellidos *','text','Apellidos'],['especialidad_id','Especialidad *','specialty'],
      ['exequatur','Exequátur','text','EXQ-00000'],['telefono','Teléfono','tel','(809) 555-0101'],['email','Correo electrónico','email','medico@vidaplena.do'],['estado','Estado','select',['Activo','Inactivo']],
      ['horario','Horario','textarea','Lunes a viernes...','full']
    ]
  },
  especialidad: {
    title:'Especialidad', eyebrow:'Catálogo clínico', endpoint:'/api/especialidades',
    fields: [
      ['nombre','Nombre *','text','Nombre de la especialidad'],['precio','Precio RD$','number','0'],['duracion_minutos','Duración en minutos','number','30'],['estado','Estado','select',['Activa','Inactiva']],['descripcion','Descripción','textarea','Descripción de la consulta','full']
    ]
  },
  cita: {
    title:'Cita médica', eyebrow:'Agenda clínica', endpoint:'/api/citas',
    fields: [
      ['codigo','Código','text','Se genera automáticamente'],['paciente_id','Paciente *','patient'],['especialidad_id','Especialidad *','specialty'],['medico_id','Médico *','doctor'],
      ['fecha_cita','Fecha *','date',''],['hora_cita','Hora *','time',''],['estado','Estado','select',['Solicitada','Programada','Confirmada','Atendida','Cancelada']],['origen','Origen','select',['Panel','Web']],
      ['observaciones','Observaciones','textarea','Motivo de consulta o información adicional','full']
    ]
  },
  usuario: {
    title:'Usuario', eyebrow:'Seguridad del sistema', endpoint:'/api/usuarios',
    fields: [
      ['nombres','Nombres *','text','Nombres'],['apellidos','Apellidos *','text','Apellidos'],['email','Correo electrónico *','email','usuario@vidaplena.do'],['telefono','Teléfono','tel','(809) 555-0101'],
      ['rol','Rol','select',['Recepcionista','Administrador']],['estado','Estado','select',['Activo','Inactivo']],['cargo','Cargo','text','Ej.: Recepcionista'],['password','Contraseña','userpassword','Mínimo 10 caracteres','full']
    ]
  }
};

function fieldHTML(field, record = {}) {
  const [name,label,type,options,extra] = field;
  const value = record[name] ?? '';
  const full = extra === 'full' || type === 'textarea' ? 'full' : '';
  if (type === 'select') return `<div class="modal-field ${full}"><label>${label}</label><select name="${name}">${options.map(o=>`<option value="${escapeHTML(o)}" ${String(value)===String(o)?'selected':''}>${escapeHTML(o)}</option>`).join('')}</select></div>`;
  if (type === 'specialty') return `<div class="modal-field"><label>${label}</label><select name="${name}" required><option value="">Seleccionar</option>${state.especialidades.filter(e=>e.estado==='Activa'||Number(e.id)===Number(value)).map(e=>`<option value="${e.id}" ${Number(value)===Number(e.id)?'selected':''}>${escapeHTML(e.nombre)}</option>`).join('')}</select></div>`;
  if (type === 'patient') return `<div class="modal-field"><label>${label}</label><select name="${name}" required><option value="">Seleccionar</option>${state.allPacientes.filter(p=>p.estado==='Activo'||Number(p.id)===Number(value)).map(p=>`<option value="${p.id}" ${Number(value)===Number(p.id)?'selected':''}>${escapeHTML(p.nombres)} ${escapeHTML(p.apellidos)} · ${escapeHTML(p.telefono)}</option>`).join('')}</select></div>`;
  if (type === 'doctor') return `<div class="modal-field"><label>${label}</label><select name="${name}" required><option value="">Seleccionar</option>${state.allMedicos.filter(m=>m.estado==='Activo'||Number(m.id)===Number(value)).map(m=>`<option value="${m.id}" data-specialty="${m.especialidad_id}" ${Number(value)===Number(m.id)?'selected':''}>${escapeHTML(m.nombre_completo)} · ${escapeHTML(m.especialidad)}</option>`).join('')}</select></div>`;
  if (type === 'textarea') return `<div class="modal-field ${full}"><label>${label}</label><textarea name="${name}" rows="3" placeholder="${escapeHTML(options || '')}">${escapeHTML(value)}</textarea></div>`;
  if (type === 'userpassword') return `<div class="modal-field full"><label>${record.id ? 'Nueva contraseña (opcional)' : 'Contraseña inicial *'}</label><input name="${name}" type="password" minlength="10" placeholder="${escapeHTML(options || '')}" ${record.id ? '' : 'required'} autocomplete="new-password"><small class="field-help">Debe incluir mayúscula, minúscula, número y símbolo.</small></div>`;
  return `<div class="modal-field ${full}"><label>${label}</label><input name="${name}" type="${type}" value="${escapeHTML(value)}" placeholder="${escapeHTML(options || '')}" ${label.includes('*')?'required':''} ${name==='precio'?'min="0" step="0.01"':''}></div>`;
}

function getRecord(entity,id) {
  const list = entity === 'cita' ? [...state.citas, ...state.citasCalendario.filter(item => !state.citas.some(current => Number(current.id) === Number(item.id)))]
    : entity === 'paciente' ? state.allPacientes
    : entity === 'medico' ? state.allMedicos
    : entity === 'usuario' ? state.usuarios
    : state.especialidades;
  return list.find(item => Number(item.id) === Number(id)) || {};
}

function openModal(entity, id = null) {
  const schema = schemas[entity]; if (!schema) return;
  if (['medico','especialidad','usuario'].includes(entity) && !isAdmin()) {
    notify('Tu rol no tiene permisos para modificar este módulo.', 'warning');
    return;
  }
  const record = id ? getRecord(entity,id) : {};
  $('#modalEntity').value = entity; $('#modalRecordId').value = id || '';
  $('#modalEyebrow').textContent = schema.eyebrow;
  $('#modalTitle').textContent = `${id ? 'Editar' : 'Nuevo'} ${schema.title.toLowerCase()}`;
  $('#modalFields').innerHTML = schema.fields.map(field => fieldHTML(field,record)).join('');
  $('#modalMessage').textContent = '';
  $('#adminModal').classList.add('show'); $('#adminModal').setAttribute('aria-hidden','false');
  document.body.style.overflow = 'hidden';
  if (entity === 'cita') {
    const specialtySelect = $('#modalForm [name="especialidad_id"]');
    const doctorSelect = $('#modalForm [name="medico_id"]');
    const filterDoctors = () => {
      const selected = doctorSelect.value;
      [...doctorSelect.options].forEach((option,index) => { if (!index) return; option.hidden = specialtySelect.value && option.dataset.specialty !== specialtySelect.value; });
      if (doctorSelect.selectedOptions[0]?.hidden) doctorSelect.value = selected && !doctorSelect.selectedOptions[0]?.hidden ? selected : '';
    };
    specialtySelect.addEventListener('change', filterDoctors); filterDoctors();
  }
  const dateField = $('#modalForm [name="fecha_cita"]');
  if (dateField && !id) dateField.min = localDateKey();
  const timeField = $('#modalForm [name="hora_cita"]');
  if (timeField) {
    timeField.min = state.config.hora_apertura || '07:00';
    timeField.max = state.config.hora_cierre || '19:00';
    timeField.title = `Horario permitido: ${timeField.min} a ${timeField.max}`;
  }
  requestAnimationFrame(() => $('#modalFields input:not([type="hidden"]), #modalFields select, #modalFields textarea')?.focus());
}

function closeModal() {
  $('#adminModal').classList.remove('show'); $('#adminModal').setAttribute('aria-hidden','true'); document.body.style.overflow = '';
}

async function saveModal(event) {
  event.preventDefault();
  const entity = $('#modalEntity').value; const id = $('#modalRecordId').value; const schema = schemas[entity];
  const form = $('#modalForm'); if (!form.checkValidity()) { form.reportValidity(); return; }
  const data = Object.fromEntries(new FormData(form).entries()); delete data.modalEntity; delete data.modalRecordId;
  const submit = $('#modalSubmit'); submit.disabled = true; submit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando...';
  try {
    const result = await api(`${schema.endpoint}${id ? `/${id}` : ''}`, { method:id?'PUT':'POST', body:JSON.stringify(data) });
    closeModal(); notify(result.mensaje);
    if (entity === 'cita') { await Promise.all([loadAppointments(),loadCalendarAppointments(),loadDashboard(),loadNotifications({ silent:true })]); }
    if (entity === 'paciente') { await reloadPatients(); await loadDashboard(); }
    if (entity === 'medico') { await reloadDoctors(); await loadDashboard(); }
    if (entity === 'especialidad') { await loadSpecialties(); await reloadDoctors(); }
    if (entity === 'usuario') { await Promise.all([loadUsers(),loadAudit()]); }
  } catch (error) { $('#modalMessage').textContent = error.message; }
  finally { submit.disabled = false; submit.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Guardar'; }
}


async function toggleSpecialty(id, currentState) {
  if (!isAdmin()) { notify('Tu rol no tiene permisos para cambiar el estado de las especialidades.', 'warning'); return; }
  const nextState = currentState === 'Activa' ? 'Inactiva' : 'Activa';
  const action = nextState === 'Activa' ? 'habilitar' : 'deshabilitar';
  if (!confirm(`¿Deseas ${action} esta especialidad?`)) return;
  try {
    const result = await api(`/api/especialidades/${id}/estado`, { method:'PATCH', body:JSON.stringify({ estado:nextState }) });
    notify(result.mensaje);
    await Promise.all([loadSpecialties(), reloadDoctors(), loadDashboard()]);
  } catch (error) { notify(error.message, 'error'); }
}

async function deleteRecord(entity,id) {
  const labels = { paciente:'este paciente', medico:'este médico', usuario:'este usuario' };
  const question = entity === 'cita'
    ? '¿Deseas cancelar y archivar esta cita? El historial no se eliminará.'
    : entity === 'especialidad'
      ? '¿Deseas eliminar definitivamente esta especialidad? Solo será posible si no tiene citas asociadas. Los médicos sin historial vinculados a ella también se eliminarán.'
      : `¿Deseas desactivar ${labels[entity]}?`;
  if (!confirm(question)) return;
  try {
    const result = await api(`${schemas[entity].endpoint}/${id}`, { method:'DELETE' });
    notify(result.mensaje);
    if (entity === 'cita') await Promise.all([loadAppointments(),loadCalendarAppointments(),loadDashboard(),loadNotifications({ silent:true })]);
    if (entity === 'paciente') await reloadPatients();
    if (entity === 'medico') await reloadDoctors();
    if (entity === 'especialidad') { await loadSpecialties(); await reloadDoctors(); }
    if (entity === 'usuario') { await Promise.all([loadUsers(),loadAudit()]); }
  } catch (error) { notify(error.message,'error'); }
}

async function globalSearch(value) {
  const box = $('#searchResults');
  if (value.trim().length < 2) { box.classList.remove('show'); box.innerHTML=''; return; }
  try {
    const data = await api(`/api/buscar?q=${encodeURIComponent(value.trim())}`);
    const groups = [
      ['Citas','fa-calendar-check',data.citas.map(x=>({view:'citas',title:`${x.codigo} · ${x.paciente}`,sub:`${x.medico} · ${x.estado}`}))],
      ['Pacientes','fa-user',data.pacientes.map(x=>({view:'pacientes',title:`${x.nombres} ${x.apellidos}`,sub:`${x.telefono} · ${x.email || 'Sin correo'}`}))],
      ['Médicos','fa-user-doctor',data.medicos.map(x=>({view:'medicos',title:`${x.nombres} ${x.apellidos}`,sub:x.especialidad}))]
    ];
    box.innerHTML = groups.filter(g=>g[2].length).map(([name,icon,items])=>`<div class="search-group"><span>${name}</span>${items.map(i=>`<button class="search-item" data-search-view="${i.view}"><i class="fa-solid ${icon}"></i><div><strong>${escapeHTML(i.title)}</strong><span>${escapeHTML(i.sub)}</span></div></button>`).join('')}</div>`).join('') || '<div class="empty-state">No encontramos resultados.</div>';
    box.classList.add('show');
  } catch (_) { box.classList.remove('show'); }
}

function debounce(fn, delay = 300) { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); }; }

function safeAction(action) {
  Promise.resolve().then(action).catch(error => notify(error.message || 'No fue posible completar la acción.', 'error'));
}

function bindEvents() {
  document.addEventListener('click', event => {
    const view = event.target.closest('[data-go-view]'); if (view) showView(view.dataset.goView);
    const side = event.target.closest('.side-link'); if (side) showView(side.dataset.view);
    const create = event.target.closest('[data-new]'); if (create) openModal(create.dataset.new);
    const edit = event.target.closest('[data-edit]'); if (edit) openModal(edit.dataset.edit,edit.dataset.id);
    const del = event.target.closest('[data-delete]'); if (del) deleteRecord(del.dataset.delete,del.dataset.id);
    const specialtyToggle = event.target.closest('[data-toggle-specialty]'); if (specialtyToggle) toggleSpecialty(specialtyToggle.dataset.toggleSpecialty, specialtyToggle.dataset.specialtyState);
    const pageButton = event.target.closest('[data-page-target]');
    if (pageButton && !pageButton.disabled) {
      const target = pageButton.dataset.pageTarget;
      const page = Number(pageButton.dataset.page);
      if (Number.isInteger(page) && page > 0) {
        state.pages[target] = page;
        if (target === 'citas') safeAction(() => loadAppointments(page));
        if (target === 'pacientes') safeAction(() => loadPatients($('#patientSearch').value.trim(), page));
        if (target === 'medicos') safeAction(() => loadDoctors($('#doctorSearch').value.trim(), page));
      }
    }
    const revoke = event.target.closest('[data-revoke-session]'); if (revoke) revokeSession(revoke.dataset.revokeSession);
    const read = event.target.closest('[data-read-notification]');
    if (read) { event.stopPropagation(); markNotification(read.dataset.readNotification); return; }
    const notification = event.target.closest('[data-notification-open]');
    if (notification) { markNotification(notification.dataset.notificationOpen, { navigate:true, view:notification.dataset.notificationView }); return; }
    const searchItem = event.target.closest('[data-search-view]'); if (searchItem) { showView(searchItem.dataset.searchView); $('#searchResults').classList.remove('show'); $('#globalSearch').value=''; setMobileSearch(false); }
    if (event.target.closest('[data-modal-close]')) closeModal();
    if (!event.target.closest('.global-search')) $('#searchResults').classList.remove('show');
    if (!event.target.closest('.topbar-popup-wrap')) { $('#notificationPopup').classList.remove('show'); $('#notificationToggle').setAttribute('aria-expanded','false'); }
  });
  document.addEventListener('change', event => { const select = event.target.closest('[data-contact-status]'); if (select) updateContactMessage(select.dataset.contactStatus, select.value); });
  $('#mobileMenu').addEventListener('click',()=>{$('#adminSidebar').classList.add('open');$('#sidebarOverlay').classList.add('show');});
  $('#sidebarOverlay').addEventListener('click',()=>{$('#adminSidebar').classList.remove('open');$('#sidebarOverlay').classList.remove('show');});
  $('#sidebarLogout').addEventListener('click',logout); $('#profileLogout').addEventListener('click',logout);
  $('#profileShortcut').addEventListener('click',()=>showView('perfil'));
  $('#themeToggle').addEventListener('click', toggleTheme);
  $('#sidebarCollapseToggle')?.addEventListener('click', toggleSidebarCollapsed);
  $('#mobileSearchToggle').addEventListener('click', () => setMobileSearch(!$('.global-search').classList.contains('mobile-show'), true));
  $('#notificationToggle').addEventListener('click',e=>{e.stopPropagation();const open=$('#notificationPopup').classList.toggle('show');$('#notificationToggle').setAttribute('aria-expanded',String(open));});
  $('#markAllRead').addEventListener('click',markAllNotifications); $('#markAllReadPage').addEventListener('click',markAllNotifications);
  $('#refreshAudit')?.addEventListener('click',()=>safeAction(loadAudit));
  $('#refreshContactMessages')?.addEventListener('click',()=>safeAction(loadContactMessages));
  $('#closeOtherSessions')?.addEventListener('click',closeOtherSessions);
  $('#modalForm').addEventListener('submit',saveModal);
  $('#refreshAppointments').addEventListener('click',()=>{state.pages.citas=1;safeAction(()=>loadAppointments(1));}); $('#refreshPatients').addEventListener('click',()=>{state.pages.pacientes=1;safeAction(()=>loadPatients($('#patientSearch').value,1));}); $('#refreshDoctors').addEventListener('click',()=>{state.pages.medicos=1;safeAction(()=>loadDoctors($('#doctorSearch').value,1));});
  const reloadAppointmentFilters = () => { state.pages.citas=1; safeAction(()=>loadAppointments(1)); };
  $('#appointmentSearch').addEventListener('input',debounce(reloadAppointmentFilters)); $('#appointmentStatus').addEventListener('change',reloadAppointmentFilters); $('#appointmentFrom').addEventListener('change',reloadAppointmentFilters); $('#appointmentTo').addEventListener('change',reloadAppointmentFilters); $('#appointmentArchive').addEventListener('change',reloadAppointmentFilters);
  $('#patientSearch').addEventListener('input',debounce(e=>{state.pages.pacientes=1;safeAction(()=>loadPatients(e.target.value,1));})); $('#doctorSearch').addEventListener('input',debounce(e=>{state.pages.medicos=1;safeAction(()=>loadDoctors(e.target.value,1));}));
  $('#globalSearch').addEventListener('input',debounce(e=>globalSearch(e.target.value),250));
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setMobileSearch(true, true);}
    if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-notification-open]')){e.preventDefault();markNotification(e.target.dataset.notificationOpen,{navigate:true,view:e.target.dataset.notificationView});}
    if(e.key==='Escape'){closeModal();$('#notificationPopup').classList.remove('show');$('#notificationToggle').setAttribute('aria-expanded','false');$('#searchResults').classList.remove('show');setMobileSearch(false);$('#adminSidebar').classList.remove('open');$('#sidebarOverlay').classList.remove('show');}
  });
  window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);if(viewMeta[view]&&view!==state.currentView)showView(view);});
  $$('[data-report-type]').forEach(button=>button.addEventListener('click',()=>setReportType(button.dataset.reportType)));
  $('#previewReport').addEventListener('click',previewReport); $('#downloadPdf').addEventListener('click',()=>downloadReport('pdf')); $('#downloadExcel').addEventListener('click',()=>downloadReport('excel'));
  $('#calendarPrev').addEventListener('click',()=>{state.calendarDate.setMonth(state.calendarDate.getMonth()-1);renderCalendar();});
  $('#calendarNext').addEventListener('click',()=>{state.calendarDate.setMonth(state.calendarDate.getMonth()+1);renderCalendar();});
  $('#calendarToday').addEventListener('click',()=>{state.calendarDate=new Date();renderCalendar();});
  $('#settingsForm').addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target).entries());data.notificar_citas_web=e.target.elements.notificar_citas_web.checked?'true':'false';try{const r=await api('/api/configuracion',{method:'PUT',body:JSON.stringify(data)});notify(r.mensaje);await loadConfig();}catch(error){notify(error.message,'error');}});
  $('#profileForm').addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target).entries());try{const r=await api('/api/perfil',{method:'PUT',body:JSON.stringify(data)});setUser(r.usuario);fillProfile();notify(r.mensaje);}catch(error){notify(error.message,'error');}});
  $('#passwordForm').addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target).entries());if(data.nueva!==data.confirmacion){notify('La confirmación no coincide con la nueva contraseña.','error');return;}if(!(data.nueva.length>=10&&/[a-z]/.test(data.nueva)&&/[A-Z]/.test(data.nueva)&&/\d/.test(data.nueva)&&/[^A-Za-z0-9]/.test(data.nueva))){notify('La contraseña debe incluir mayúscula, minúscula, número y símbolo.','error');return;}try{const r=await api('/api/perfil/password',{method:'PUT',body:JSON.stringify({actual:data.actual,nueva:data.nueva})});e.target.reset();notify(r.mensaje);await loadSessions();}catch(error){notify(error.message,'error');}});
}

async function init() {
  if (!token) { location.href='login.html'; return; }
  applyTheme(preferredTheme());
  initializeSidebarCollapse();
  bindEvents();
  $('#welcomeDate').textContent = new Intl.DateTimeFormat('es-DO',{weekday:'long',day:'numeric',month:'long'}).format(new Date()).replace(/^./,c=>c.toUpperCase());
  try {
    const user = await api('/api/auth/me'); setUser(user); fillProfile();
    await Promise.all([loadSpecialties(),loadAllPatients(),loadPatients('',1),loadAllDoctors(),loadDoctors('',1),loadAppointments(1),loadCalendarAppointments(),loadNotifications({ silent:true }),loadContactMessages(),loadConfig(),loadDashboard(),loadSessions()]);
    if (isAdmin()) await Promise.all([loadUsers(),loadAudit()]);
    setReportType('citas', { preview:false });
    await previewReport();
    const initialView = location.hash.slice(1);
    if (viewMeta[initialView]) showView(initialView);
    state.notificationTimer = setInterval(() => { if (document.visibilityState === 'visible') loadNotifications().catch(()=>{}); }, 30000);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')loadNotifications({silent:true}).catch(()=>{});});
    setTimeout(()=>$('#adminLoader').classList.add('hide'),250);
  } catch (error) {
    console.error(error);
    $('#adminLoader').classList.add('hide');
    notify(error.message,'error');
  }
}

document.addEventListener('DOMContentLoaded', init);
