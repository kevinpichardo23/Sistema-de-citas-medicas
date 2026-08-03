'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const FRONTEND = path.join(ROOT, 'frontend');
const BACKEND = path.join(ROOT, 'backend');
const failures = [];
const notes = [];

function fail(message) { failures.push(message); }
function read(file) { return fs.readFileSync(file, 'utf8'); }
function exists(relative) { return fs.existsSync(path.join(ROOT, relative)); }

const required = [
  'frontend/index.html','frontend/login.html','frontend/admin.html',
  'frontend/css/style.css','frontend/css/login.css','frontend/css/admin.css','frontend/css/accessibility.css',
  'frontend/js/script.js','frontend/js/form.js','frontend/js/gallery.js',
  'frontend/js/public-booking.js','frontend/js/login.js','frontend/js/admin.js','frontend/js/accessibility.js',
  'backend/server.js','backend/db.js','backend/database/schema.sql'
];
required.forEach(file => { if (!exists(file)) fail(`Falta el archivo obligatorio: ${file}`); });

function stripQuery(value) { return value.split('#')[0].split('?')[0]; }
function localReference(value) {
  return value && !/^(?:https?:|data:|mailto:|tel:|#|javascript:)/i.test(value);
}

for (const name of ['index.html','login.html','admin.html']) {
  const file = path.join(FRONTEND, name);
  const html = read(file);
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length) fail(`${name} contiene IDs duplicados: ${[...new Set(duplicates)].join(', ')}`);

  for (const match of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) {
    const reference = stripQuery(match[1]);
    if (!localReference(reference) || reference.startsWith('/')) continue;
    const target = path.resolve(FRONTEND, reference);
    if (!fs.existsSync(target)) fail(`${name} referencia un archivo inexistente: ${reference}`);
  }

  const iconButtons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)];
  for (const [,attrs,body] of iconButtons) {
    const text = body.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!text && !/\b(?:aria-label|title)=["'][^"']+["']/i.test(attrs)) {
      fail(`${name} contiene un botón sin nombre accesible.`);
    }
  }
}

const adminHtml = read(path.join(FRONTEND, 'admin.html'));
for (const id of ['globalSearch','appointmentSearch','patientSearch','doctorSearch']) {
  const pattern = new RegExp(`<input[^>]*id=["']${id}["'][^>]*>`, 'i');
  const tag = adminHtml.match(pattern)?.[0] || '';
  if (!/\b(?:aria-label|aria-labelledby|title)=["'][^"']+["']/i.test(tag)) fail(`El campo ${id} no tiene nombre accesible.`);
}

for (const cssName of ['admin.css', 'accessibility.css']) {
  const css = read(path.join(FRONTEND, 'css', cssName));
  let balance = 0;
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (char === '{') balance++;
    if (char === '}') balance--;
    if (balance < 0) break;
  }
  if (balance !== 0) fail(`${cssName} contiene llaves desbalanceadas.`);
}

const accessibilityCss = read(path.join(FRONTEND, 'css', 'accessibility.css'));
const accessibilityJs = read(path.join(FRONTEND, 'js', 'accessibility.js'));
if (!accessibilityCss.includes('data-a11y-contrast="on"')) fail('El alto contraste no coincide con el estado on aplicado por JavaScript.');
if (!accessibilityCss.includes('data-a11y-controls="on"')) fail('Falta el estilo funcional de Controles grandes.');
if (!accessibilityCss.includes('data-a11y-motion="on"')) fail('La reducción de movimiento no coincide con el estado on aplicado por JavaScript.');
if (!accessibilityJs.includes("option('controls'")) fail('El menú no contiene la opción Controles grandes.');
if (accessibilityJs.includes("option('cursor'")) fail('La opción Cursor grande todavía aparece en el menú.');

const server = read(path.join(BACKEND, 'server.js'));
const requiredRoutes = [
  '/api/auth/login','/api/dashboard','/api/citas','/api/pacientes','/api/medicos',
  '/api/especialidades','/api/notificaciones','/api/configuracion','/api/perfil',
  '/api/reportes/citas/pdf','/api/reportes/citas/excel',
  '/api/reportes/medicos/pdf','/api/reportes/medicos/excel',
  '/api/reportes/especialidades/pdf','/api/reportes/especialidades/excel'
];
requiredRoutes.forEach(route => { if (!server.includes(route)) fail(`Falta la ruta esperada: ${route}`); });

const routePattern = /app\.(get|post|put|patch|delete)\(\s*['"](\/api\/[^'"]+)['"]([^\n]*)/g;
const sensitivePrefixes = ['/api/medicos','/api/especialidades','/api/usuarios','/api/configuracion'];
for (const match of server.matchAll(routePattern)) {
  const method = match[1];
  const route = match[2];
  const signature = match[3];
  const isPublic = route === '/api/salud' || route.startsWith('/api/public/') || route === '/api/auth/login';
  if (!isPublic && !signature.includes('autenticar')) fail(`La ruta protegida ${route} no declara el middleware autenticar.`);
  const isSensitiveMutation = method !== 'get' && sensitivePrefixes.some(prefix => route === prefix || route.startsWith(`${prefix}/`));
  if (isSensitiveMutation && !signature.includes('soloAdministrador')) fail(`La operación ${method.toUpperCase()} ${route} no exige rol Administrador.`);
}

const schema = read(path.join(BACKEND, 'database', 'schema.sql'));
const demoAppointments = new Set([...schema.matchAll(/SELECT\s+'(CIT-1\d{2})'/g)].map(match => match[1]));
if (demoAppointments.size < 15) fail(`El esquema contiene ${demoAppointments.size} citas de demostración; se esperaban al menos 15.`);
const seededDoctors = new Set([...schema.matchAll(/'(MED-\d{3})'/g)].map(match => match[1]));
if (seededDoctors.size < 21) fail(`El esquema contiene ${seededDoctors.size} códigos de médicos; se esperaban al menos 21.`);

const adminJs = read(path.join(FRONTEND, 'js', 'admin.js'));
for (const endpoint of ['/api/reportes/resumen','/api/reportes/medicos/resumen','/api/reportes/especialidades/resumen']) {
  if (!adminJs.includes(endpoint)) fail(`El panel no referencia el endpoint ${endpoint}.`);
}

if (failures.length) {
  console.error('\nVerificación del proyecto: FALLÓ');
  failures.forEach(item => console.error(`- ${item}`));
  process.exit(1);
}

notes.push(`${required.length} archivos obligatorios encontrados.`);
notes.push('HTML sin IDs duplicados ni botones anónimos detectados.');
notes.push('Referencias locales, CSS, rutas principales y datos demo verificados.');
console.log('\nVerificación del proyecto: APROBADA');
notes.forEach(item => console.log(`- ${item}`));
