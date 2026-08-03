const express = require('express');
const path = require('path');
const crypto = require('crypto');
const cors = require('cors');
const helmet = require('helmet');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const pool = require('./db');
require('dotenv').config();
require('dotenv').config({ path: path.join(__dirname, '.env.local'), override: false });

const app = express();
const PORT = Number(process.env.PORT || 3000);
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');
const ESTADOS_CITA = ['Solicitada', 'Programada', 'Confirmada', 'Atendida', 'Cancelada'];
const SYSTEM_TIMEZONE = process.env.DB_TIMEZONE || 'America/Santo_Domingo';
const HORA_APERTURA_PREDETERMINADA = '07:00';
const HORA_CIERRE_PREDETERMINADA = '19:00';
const LOGIN_MAX_INTENTOS = Math.min(20, Math.max(3, Number(process.env.LOGIN_MAX_INTENTOS || 5) || 5));
const LOGIN_BLOQUEO_MINUTOS = Math.min(1440, Math.max(1, Number(process.env.LOGIN_BLOQUEO_MINUTOS || 15) || 15));
const RECAPTCHA_ENABLED = String(process.env.RECAPTCHA_ENABLED || 'true').toLowerCase() !== 'false';
const RECAPTCHA_SECRET_KEY = String(process.env.RECAPTCHA_SECRET_KEY || '').trim();
const RECAPTCHA_VERIFY_TIMEOUT_MS = Math.min(20000, Math.max(2000, Number(process.env.RECAPTCHA_VERIFY_TIMEOUT_MS || 8000) || 8000));
const HORARIO_CACHE_MS = 60_000;
let horarioCache = { apertura: HORA_APERTURA_PREDETERMINADA, cierre: HORA_CIERRE_PREDETERMINADA, actualizado: 0 };

app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
app.use(cors());
app.use(express.json({ limit: '300kb' }));
app.use(express.urlencoded({ extended: false }));
app.use((req, res, next) => { res.charset = 'utf-8'; next(); });

function texto(valor, max = 500) {
  return repararMojibake(String(valor ?? '').trim().slice(0, max));
}

function repararMojibake(valor) {
  if (typeof valor !== 'string' || !/[ÃÂ]/.test(valor)) return valor;
  try {
    const reparado = Buffer.from(valor, 'latin1').toString('utf8');
    return reparado.includes('�') ? valor : reparado;
  } catch {
    return valor;
  }
}

function repararObjeto(valor) {
  if (Array.isArray(valor)) return valor.map(repararObjeto);
  if (valor && typeof valor === 'object' && !(valor instanceof Date) && !Buffer.isBuffer(valor)) {
    return Object.fromEntries(Object.entries(valor).map(([clave, dato]) => [clave, repararObjeto(dato)]));
  }
  return repararMojibake(valor);
}

async function repararCodificacionExistente() {
  await pool.query(`
    CREATE OR REPLACE FUNCTION reparar_texto_utf8(valor TEXT)
    RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
    BEGIN
      IF valor IS NULL OR valor !~ '[ÃÂ]' THEN RETURN valor; END IF;
      BEGIN
        RETURN convert_from(convert_to(valor, 'LATIN1'), 'UTF8');
      EXCEPTION WHEN OTHERS THEN
        RETURN valor;
      END;
    END;
    $$;
    ALTER TABLE citas DROP CONSTRAINT IF EXISTS uq_cita_medico_horario;
    DROP INDEX IF EXISTS uq_cita_medico_horario_activa;
    CREATE UNIQUE INDEX uq_cita_medico_horario_activa ON citas(medico_id, fecha_cita, hora_cita) WHERE medico_id IS NOT NULL AND estado <> 'Cancelada' AND archivada = FALSE;
    DO $$
    DECLARE grupo RECORD; duplicado RECORD;
    BEGIN
      FOR grupo IN SELECT TRANSLATE(LOWER(BTRIM(reparar_texto_utf8(nombre))), 'áéíóúüñ', 'aeiouun') AS clave, MIN(id) AS conservar_id FROM especialidades GROUP BY TRANSLATE(LOWER(BTRIM(reparar_texto_utf8(nombre))), 'áéíóúüñ', 'aeiouun') HAVING COUNT(*) > 1 LOOP
        FOR duplicado IN SELECT id FROM especialidades WHERE TRANSLATE(LOWER(BTRIM(reparar_texto_utf8(nombre))), 'áéíóúüñ', 'aeiouun')=grupo.clave AND id<>grupo.conservar_id LOOP
          UPDATE medicos SET especialidad_id=grupo.conservar_id WHERE especialidad_id=duplicado.id;
          UPDATE citas SET especialidad_id=grupo.conservar_id WHERE especialidad_id=duplicado.id;
          DELETE FROM especialidades WHERE id=duplicado.id;
        END LOOP;
      END LOOP;
    END;
    $$;
    UPDATE especialidades SET nombre=reparar_texto_utf8(nombre), descripcion=reparar_texto_utf8(descripcion) WHERE nombre ~ '[ÃÂ]' OR descripcion ~ '[ÃÂ]';
    UPDATE especialidades SET nombre=CASE TRANSLATE(LOWER(BTRIM(nombre)), 'áéíóúüñ', 'aeiouun')
      WHEN 'cardiologia' THEN 'Cardiología' WHEN 'medicina general' THEN 'Medicina General'
      WHEN 'odontologia' THEN 'Odontología' WHEN 'pediatria' THEN 'Pediatría'
      WHEN 'laboratorio clinico' THEN 'Laboratorio Clínico' WHEN 'ginecologia' THEN 'Ginecología'
      WHEN 'telemedicina' THEN 'Telemedicina' ELSE BTRIM(nombre) END;
    DROP INDEX IF EXISTS uq_especialidades_nombre_normalizado;
    CREATE UNIQUE INDEX uq_especialidades_nombre_normalizado ON especialidades (TRANSLATE(LOWER(BTRIM(nombre)), 'áéíóúüñ', 'aeiouun'));
    UPDATE pacientes SET nombres=reparar_texto_utf8(nombres), apellidos=reparar_texto_utf8(apellidos), direccion=reparar_texto_utf8(direccion), seguro=reparar_texto_utf8(seguro) WHERE nombres ~ '[ÃÂ]' OR apellidos ~ '[ÃÂ]' OR direccion ~ '[ÃÂ]' OR seguro ~ '[ÃÂ]';
    UPDATE medicos SET nombres=reparar_texto_utf8(nombres), apellidos=reparar_texto_utf8(apellidos), horario=reparar_texto_utf8(horario) WHERE nombres ~ '[ÃÂ]' OR apellidos ~ '[ÃÂ]' OR horario ~ '[ÃÂ]';
    UPDATE usuarios SET nombres=reparar_texto_utf8(nombres), apellidos=reparar_texto_utf8(apellidos), cargo=reparar_texto_utf8(cargo) WHERE nombres ~ '[ÃÂ]' OR apellidos ~ '[ÃÂ]' OR cargo ~ '[ÃÂ]';
    UPDATE citas SET paciente=reparar_texto_utf8(paciente), medico=reparar_texto_utf8(medico), observaciones=reparar_texto_utf8(observaciones) WHERE paciente ~ '[ÃÂ]' OR medico ~ '[ÃÂ]' OR observaciones ~ '[ÃÂ]';
    UPDATE notificaciones SET titulo=reparar_texto_utf8(titulo), mensaje=reparar_texto_utf8(mensaje) WHERE titulo ~ '[ÃÂ]' OR mensaje ~ '[ÃÂ]';
    UPDATE configuracion SET valor=reparar_texto_utf8(valor) WHERE valor ~ '[ÃÂ]';
    UPDATE mensajes_contacto SET nombre=reparar_texto_utf8(nombre), asunto=reparar_texto_utf8(asunto), mensaje=reparar_texto_utf8(mensaje) WHERE nombre ~ '[ÃÂ]' OR asunto ~ '[ÃÂ]' OR mensaje ~ '[ÃÂ]';
  `);
}

function entero(valor) {
  const numero = Number(valor);
  return Number.isInteger(numero) ? numero : null;
}

function fechaValida(valor) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor || '')) return false;
  const fecha = new Date(`${valor}T00:00:00`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

function horaValida(valor) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(valor || '');
}

function fechaActualSistema() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SYSTEM_TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function horaActualSistema() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SYSTEM_TIMEZONE,
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.hour}:${values.minute}`;
}

function fechaHoraActualSistema() {
  return new Intl.DateTimeFormat('es-DO', {
    timeZone: SYSTEM_TIMEZONE,
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date());
}

async function obtenerHorarioAtencion(forzar = false) {
  if (!forzar && Date.now() - horarioCache.actualizado < HORARIO_CACHE_MS) return horarioCache;
  try {
    const { rows } = await pool.query("SELECT clave,valor FROM configuracion WHERE clave IN ('hora_apertura','hora_cierre')");
    const config = Object.fromEntries(rows.map(row => [row.clave, row.valor]));
    const apertura = horaValida(config.hora_apertura) ? config.hora_apertura : HORA_APERTURA_PREDETERMINADA;
    const cierre = horaValida(config.hora_cierre) ? config.hora_cierre : HORA_CIERRE_PREDETERMINADA;
    horarioCache = apertura < cierre
      ? { apertura, cierre, actualizado: Date.now() }
      : { apertura: HORA_APERTURA_PREDETERMINADA, cierre: HORA_CIERRE_PREDETERMINADA, actualizado: Date.now() };
  } catch {
    horarioCache = { apertura: HORA_APERTURA_PREDETERMINADA, cierre: HORA_CIERRE_PREDETERMINADA, actualizado: Date.now() };
  }
  return horarioCache;
}

function horaDentroDelHorario(valor, horario = horarioCache) {
  return horaValida(valor) && valor >= horario.apertura && valor <= horario.cierre;
}

function correoValido(valor) {
  return !valor || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor);
}

function telefonoValido(valor) {
  return /^[0-9+()\-\s]{7,20}$/.test(valor || '');
}

function sha256(valor) {
  return crypto.createHash('sha256').update(valor).digest('hex');
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function compararSeguro(a, b) {
  try {
    const bufferA = Buffer.from(a, 'hex');
    const bufferB = Buffer.from(b, 'hex');
    return bufferA.length > 0 && bufferA.length === bufferB.length && crypto.timingSafeEqual(bufferA, bufferB);
  } catch {
    return false;
  }
}

function crearToken() {
  return crypto.randomBytes(40).toString('hex');
}

function nombreMedico(fila) {
  const prefijo = fila.nombres && fila.nombres.toLowerCase().endsWith('a') ? 'Dra.' : 'Dr.';
  return `${prefijo} ${fila.nombres} ${fila.apellidos}`;
}

function codigoCita() {
  return `CIT-${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
}

async function autenticar(req, res, next) {
  try {
    const encabezado = req.headers.authorization || '';
    const token = encabezado.startsWith('Bearer ') ? encabezado.slice(7).trim() : '';
    if (!token) return res.status(401).json({ mensaje: 'Debes iniciar sesión para acceder al panel.' });

    const tokenHash = sha256(token);
    const { rows } = await pool.query(`
      SELECT u.id, u.nombres, u.apellidos, u.email, u.telefono, u.rol, u.cargo, u.avatar,
             s.id AS sesion_id, s.expira_en
      FROM sesiones s
      JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token_hash = $1 AND s.expira_en > CURRENT_TIMESTAMP AND u.estado = 'Activo'
    `, [tokenHash]);

    if (!rows.length) return res.status(401).json({ mensaje: 'La sesión expiró o no es válida.' });
    req.usuario = rows[0];
    req.tokenHash = tokenHash;
    next();
  } catch (error) {
    next(error);
  }
}


function autorizar(...roles) {
  return (req, res, next) => {
    if (!req.usuario || !roles.includes(req.usuario.rol)) {
      return res.status(403).json({ mensaje: 'Tu cuenta no tiene permisos para realizar esta acción.' });
    }
    next();
  };
}

const soloAdministrador = autorizar('Administrador');

function passwordSegura(password) {
  return typeof password === 'string'
    && password.length >= 10
    && /[a-z]/.test(password)
    && /[A-Z]/.test(password)
    && /\d/.test(password)
    && /[^A-Za-z0-9]/.test(password);
}

function paginacionDesdeQuery(query, limitePredeterminado = 12, limiteMaximo = 100) {
  const pagina = Math.max(1, entero(query.pagina) || 1);
  const limite = Math.min(limiteMaximo, Math.max(1, entero(query.limite) || limitePredeterminado));
  return { pagina, limite, offset: (pagina - 1) * limite };
}

function respuestaPaginada(rows, total, pagina, limite) {
  const registros = Number(total || 0);
  return {
    datos: repararObjeto(rows),
    paginacion: {
      pagina,
      limite,
      total: registros,
      paginas: Math.max(1, Math.ceil(registros / limite)),
      tiene_anterior: pagina > 1,
      tiene_siguiente: pagina * limite < registros
    }
  };
}

async function auditar(req, accion, entidad, entidadId = null, detalle = null) {
  try {
    await pool.query(`
      INSERT INTO auditoria(usuario_id,accion,entidad,entidad_id,detalle,ip,agente)
      VALUES($1,$2,$3,$4,$5::jsonb,$6,$7)
    `, [req?.usuario?.id || null, texto(accion, 40), texto(entidad, 50), entidadId == null ? null : String(entidadId), JSON.stringify(detalle || {}), req?.ip || null, texto(req?.headers?.['user-agent'], 300) || null]);
  } catch (error) {
    console.warn('No fue posible registrar la auditoría:', error.message);
  }
}

function claveIntentoLogin(email, ip) {
  return sha256(`${String(email || '').toLowerCase()}|${String(ip || '')}`);
}

async function verificarLimiteLogin(email, ip) {
  const clave = claveIntentoLogin(email, ip);
  const { rows } = await pool.query('SELECT intentos,bloqueado_hasta FROM intentos_login WHERE clave_hash=$1', [clave]);
  const registro = rows[0];
  if (registro?.bloqueado_hasta && new Date(registro.bloqueado_hasta).getTime() > Date.now()) {
    const segundos = Math.max(1, Math.ceil((new Date(registro.bloqueado_hasta).getTime() - Date.now()) / 1000));
    const error = new Error(`Demasiados intentos. Intenta nuevamente en ${Math.ceil(segundos / 60)} minuto(s).`);
    error.status = 429;
    error.retryAfter = segundos;
    throw error;
  }
  return clave;
}

async function registrarIntentoFallido(clave) {
  const { rows } = await pool.query(`
    INSERT INTO intentos_login(clave_hash,intentos,bloqueado_hasta,actualizado_en)
    VALUES($1,1,NULL,CURRENT_TIMESTAMP)
    ON CONFLICT(clave_hash) DO UPDATE SET
      intentos = CASE WHEN intentos_login.bloqueado_hasta IS NOT NULL AND intentos_login.bloqueado_hasta <= CURRENT_TIMESTAMP THEN 1 ELSE intentos_login.intentos + 1 END,
      bloqueado_hasta = CASE
        WHEN (CASE WHEN intentos_login.bloqueado_hasta IS NOT NULL AND intentos_login.bloqueado_hasta <= CURRENT_TIMESTAMP THEN 1 ELSE intentos_login.intentos + 1 END) >= $2
        THEN CURRENT_TIMESTAMP + ($3 || ' minutes')::interval
        ELSE NULL
      END,
      actualizado_en = CURRENT_TIMESTAMP
    RETURNING intentos,bloqueado_hasta
  `, [clave, LOGIN_MAX_INTENTOS, LOGIN_BLOQUEO_MINUTOS]);
  return rows[0];
}

async function limpiarIntentosLogin(clave) {
  await pool.query('DELETE FROM intentos_login WHERE clave_hash=$1', [clave]);
}

function validarPaciente(body) {
  const data = {
    documento: texto(body.documento, 25) || null,
    nombres: texto(body.nombres, 60),
    apellidos: texto(body.apellidos, 60),
    fecha_nacimiento: texto(body.fecha_nacimiento, 10) || null,
    sexo: texto(body.sexo, 20) || 'No especificado',
    telefono: texto(body.telefono, 20),
    email: texto(body.email, 120).toLowerCase() || null,
    direccion: texto(body.direccion, 220) || null,
    seguro: texto(body.seguro, 100) || null,
    estado: texto(body.estado, 15) || 'Activo'
  };
  const errores = [];
  if (data.nombres.length < 2) errores.push('Los nombres son obligatorios.');
  if (data.apellidos.length < 2) errores.push('Los apellidos son obligatorios.');
  if (!telefonoValido(data.telefono)) errores.push('El teléfono no es válido.');
  if (!correoValido(data.email)) errores.push('El correo no es válido.');
  if (data.fecha_nacimiento && !fechaValida(data.fecha_nacimiento)) errores.push('La fecha de nacimiento no es válida.');
  if (!['Activo', 'Inactivo'].includes(data.estado)) errores.push('El estado del paciente no es válido.');
  return { data, errores };
}

function validarMedico(body) {
  const data = {
    codigo: texto(body.codigo, 20).toUpperCase(),
    nombres: texto(body.nombres, 60),
    apellidos: texto(body.apellidos, 60),
    especialidad_id: entero(body.especialidad_id),
    exequatur: texto(body.exequatur, 40) || null,
    telefono: texto(body.telefono, 20) || null,
    email: texto(body.email, 120).toLowerCase() || null,
    horario: texto(body.horario, 180) || 'Lunes a viernes, 8:00 a. m. - 5:00 p. m.',
    estado: texto(body.estado, 15) || 'Activo'
  };
  const errores = [];
  if (!/^[A-Z0-9-]{3,20}$/.test(data.codigo)) errores.push('El código del médico no es válido.');
  if (data.nombres.length < 2 || data.apellidos.length < 2) errores.push('El nombre completo del médico es obligatorio.');
  if (!data.especialidad_id) errores.push('La especialidad es obligatoria.');
  if (data.telefono && !telefonoValido(data.telefono)) errores.push('El teléfono no es válido.');
  if (!correoValido(data.email)) errores.push('El correo no es válido.');
  if (!['Activo', 'Inactivo'].includes(data.estado)) errores.push('El estado no es válido.');
  return { data, errores };
}

function validarEspecialidad(body) {
  const data = {
    nombre: texto(body.nombre, 80),
    descripcion: texto(body.descripcion, 260) || null,
    precio: Number(body.precio || 0),
    duracion_minutos: entero(body.duracion_minutos) || 30,
    estado: texto(body.estado, 15) || 'Activa'
  };
  const errores = [];
  if (data.nombre.length < 3) errores.push('El nombre de la especialidad es obligatorio.');
  if (!Number.isFinite(data.precio) || data.precio < 0) errores.push('El precio no es válido.');
  if (data.duracion_minutos < 10 || data.duracion_minutos > 240) errores.push('La duración debe estar entre 10 y 240 minutos.');
  if (!['Activa', 'Inactiva'].includes(data.estado)) errores.push('El estado no es válido.');
  return { data, errores };
}

async function obtenerDatosCita(body) {
  const pacienteId = entero(body.paciente_id);
  const medicoId = entero(body.medico_id);
  const especialidadId = entero(body.especialidad_id);
  const fechaCita = texto(body.fecha_cita, 10);
  const horaCita = texto(body.hora_cita, 5);
  const estado = texto(body.estado, 20) || 'Programada';
  const observaciones = texto(body.observaciones, 500) || null;
  const origenSolicitado = texto(body.origen, 20) || 'Panel';
  const origen = ['Panel', 'Web'].includes(origenSolicitado) ? origenSolicitado : 'Panel';
  const errores = [];
  const horario = await obtenerHorarioAtencion();

  if (!pacienteId) errores.push('Selecciona un paciente.');
  if (!medicoId) errores.push('Selecciona un médico.');
  if (!especialidadId) errores.push('Selecciona una especialidad.');
  if (!fechaValida(fechaCita)) errores.push('La fecha de la cita no es válida.');
  if (!horaValida(horaCita)) errores.push('La hora de la cita no es válida.');
  else if (!horaDentroDelHorario(horaCita, horario)) errores.push(`La cita debe programarse entre las ${horario.apertura} y las ${horario.cierre}.`);
  if (!ESTADOS_CITA.includes(estado)) errores.push('El estado de la cita no es válido.');
  if (errores.length) return { errores };

  const [pacienteRes, medicoRes, especialidadRes] = await Promise.all([
    pool.query('SELECT id, nombres, apellidos, telefono FROM pacientes WHERE id=$1', [pacienteId]),
    pool.query('SELECT id, nombres, apellidos, especialidad_id FROM medicos WHERE id=$1', [medicoId]),
    pool.query('SELECT id, nombre FROM especialidades WHERE id=$1', [especialidadId])
  ]);

  if (!pacienteRes.rowCount) errores.push('El paciente seleccionado no existe.');
  if (!medicoRes.rowCount) errores.push('El médico seleccionado no existe.');
  if (!especialidadRes.rowCount) errores.push('La especialidad seleccionada no existe.');
  if (medicoRes.rowCount && medicoRes.rows[0].especialidad_id !== especialidadId) errores.push('El médico no pertenece a la especialidad seleccionada.');
  if (errores.length) return { errores };

  const paciente = pacienteRes.rows[0];
  const medico = medicoRes.rows[0];
  return {
    errores,
    data: {
      paciente_id: pacienteId,
      paciente: `${paciente.nombres} ${paciente.apellidos}`,
      telefono: paciente.telefono,
      medico_id: medicoId,
      medico: nombreMedico(medico),
      especialidad_id: especialidadId,
      fecha_cita: fechaCita,
      hora_cita: horaCita,
      estado,
      observaciones,
      codigo: texto(body.codigo, 20).toUpperCase() || codigoCita(),
      origen
    }
  };
}

function construirFiltrosReporte(query = {}, alias = 'c') {
  if (query.desde && !fechaValida(query.desde)) {
    const error = new Error('La fecha inicial no es válida.'); error.status = 400; throw error;
  }
  if (query.hasta && !fechaValida(query.hasta)) {
    const error = new Error('La fecha final no es válida.'); error.status = 400; throw error;
  }
  if (query.desde && query.hasta && query.desde > query.hasta) {
    const error = new Error('La fecha inicial no puede ser posterior a la fecha final.'); error.status = 400; throw error;
  }
  if (query.estado && !ESTADOS_CITA.includes(query.estado)) {
    const error = new Error('El estado seleccionado no es válido.'); error.status = 400; throw error;
  }
  const condiciones = [];
  const valores = [];
  if (query.estado) {
    valores.push(query.estado);
    condiciones.push(`${alias}.estado = $${valores.length}`);
  }
  if (query.desde) {
    valores.push(query.desde);
    condiciones.push(`${alias}.fecha_cita >= $${valores.length}`);
  }
  if (query.hasta) {
    valores.push(query.hasta);
    condiciones.push(`${alias}.fecha_cita <= $${valores.length}`);
  }
  return { condiciones, valores };
}

function fechaISOReporte(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  const dato = String(valor);
  return /^\d{4}-\d{2}-\d{2}/.test(dato) ? dato.slice(0, 10) : null;
}

function periodoReporte(rows, query = {}) {
  const fechasInicio = rows.map(row => fechaISOReporte(row.primera_fecha)).filter(Boolean).sort();
  const fechasFinal = rows.map(row => fechaISOReporte(row.ultima_fecha)).filter(Boolean).sort();
  const desde = query.desde || fechasInicio[0] || fechaActualSistema();
  const hasta = query.hasta || fechasFinal.at(-1) || desde;
  const dias = Math.max(1, Math.floor((new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000) + 1);
  return { desde, hasta, dias, semanas: Math.max(1, dias / 7), meses: Math.max(1, dias / 30.4375) };
}

async function consultaReporte(query = {}) {
  const { condiciones, valores } = construirFiltrosReporte(query, 'c');
  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  return pool.query(`
    SELECT c.codigo, c.paciente, e.nombre AS especialidad, c.medico,
           TO_CHAR(c.fecha_cita,'YYYY-MM-DD') AS fecha_cita,
           TO_CHAR(c.hora_cita,'HH24:MI') AS hora_cita,
           c.telefono, c.estado, c.observaciones, c.origen, c.creado_en
    FROM citas c JOIN especialidades e ON e.id=c.especialidad_id
    ${where}
    ORDER BY c.fecha_cita DESC, c.hora_cita DESC
  `, valores);
}

async function consultaReporteMedicos(query = {}) {
  const { condiciones, valores } = construirFiltrosReporte(query, 'c');
  const filtrosJoin = condiciones.length ? `AND ${condiciones.join(' AND ')}` : '';
  const { rows } = await pool.query(`
    SELECT m.id, m.codigo, CONCAT(m.nombres,' ',m.apellidos) AS medico,
           e.nombre AS especialidad, m.estado,
           COUNT(c.id)::int AS total_citas,
           COUNT(c.id) FILTER (WHERE c.estado='Solicitada')::int AS solicitadas,
           COUNT(c.id) FILTER (WHERE c.estado='Programada')::int AS programadas,
           COUNT(c.id) FILTER (WHERE c.estado='Confirmada')::int AS confirmadas,
           COUNT(c.id) FILTER (WHERE c.estado='Atendida')::int AS atendidas,
           COUNT(c.id) FILTER (WHERE c.estado='Cancelada')::int AS canceladas,
           MIN(c.fecha_cita) AS primera_fecha, MAX(c.fecha_cita) AS ultima_fecha
    FROM medicos m
    JOIN especialidades e ON e.id=m.especialidad_id
    LEFT JOIN citas c ON c.medico_id=m.id ${filtrosJoin}
    GROUP BY m.id,m.codigo,m.nombres,m.apellidos,e.nombre,m.estado
    ORDER BY total_citas DESC, medico
  `, valores);
  const rango = periodoReporte(rows, query);
  const registros = rows.map(row => {
    const total = Number(row.total_citas || 0);
    const canceladas = Number(row.canceladas || 0);
    return {
      ...row,
      tasa_cancelacion: total ? Number(((canceladas / total) * 100).toFixed(1)) : 0,
      promedio_semana: Number((total / rango.semanas).toFixed(1)),
      promedio_mes: Number((total / rango.meses).toFixed(1))
    };
  });
  const conActividad = registros.filter(row => row.total_citas > 0);
  const mayorCarga = conActividad[0] || null;
  const mayorCancelacion = [...conActividad].sort((a,b) => b.tasa_cancelacion - a.tasa_cancelacion || b.canceladas - a.canceladas)[0] || null;
  const subutilizado = [...registros].filter(row => row.estado === 'Activo').sort((a,b) => a.total_citas - b.total_citas || a.medico.localeCompare(b.medico))[0] || null;
  const totalCitas = registros.reduce((acc,row) => acc + row.total_citas, 0);
  const totalCanceladas = registros.reduce((acc,row) => acc + row.canceladas, 0);
  return {
    rango,
    registros,
    resumen: {
      total_medicos: registros.length,
      medicos_con_actividad: conActividad.length,
      total_citas: totalCitas,
      tasa_cancelacion_global: totalCitas ? Number(((totalCanceladas / totalCitas) * 100).toFixed(1)) : 0,
      mayor_carga: mayorCarga?.medico || 'Sin datos',
      mayor_carga_citas: mayorCarga?.total_citas || 0
    },
    hallazgos: [
      mayorCarga ? `${mayorCarga.medico} concentra la mayor carga con ${mayorCarga.total_citas} cita(s).` : 'No hay citas dentro del rango seleccionado.',
      mayorCancelacion ? `${mayorCancelacion.medico} presenta la tasa de cancelación más alta: ${mayorCancelacion.tasa_cancelacion}%.` : 'No hay cancelaciones para analizar.',
      subutilizado ? `${subutilizado.medico} es el médico activo con menor carga: ${subutilizado.total_citas} cita(s).` : 'No hay médicos activos para comparar.'
    ]
  };
}

async function consultaReporteEspecialidades(query = {}) {
  const { condiciones, valores } = construirFiltrosReporte(query, 'c');
  const filtrosJoin = condiciones.length ? `AND ${condiciones.join(' AND ')}` : '';
  const { rows } = await pool.query(`
    SELECT e.id, e.nombre AS especialidad, e.estado, e.precio,
           COUNT(DISTINCT m.id)::int AS total_medicos,
           COUNT(DISTINCT m.id) FILTER (WHERE m.estado='Activo')::int AS medicos_activos,
           COUNT(DISTINCT c.id)::int AS total_citas,
           COUNT(DISTINCT c.id) FILTER (WHERE c.estado='Solicitada')::int AS solicitadas,
           COUNT(DISTINCT c.id) FILTER (WHERE c.estado='Programada')::int AS programadas,
           COUNT(DISTINCT c.id) FILTER (WHERE c.estado='Confirmada')::int AS confirmadas,
           COUNT(DISTINCT c.id) FILTER (WHERE c.estado='Atendida')::int AS atendidas,
           COUNT(DISTINCT c.id) FILTER (WHERE c.estado='Cancelada')::int AS canceladas,
           MIN(c.fecha_cita) AS primera_fecha, MAX(c.fecha_cita) AS ultima_fecha
    FROM especialidades e
    LEFT JOIN medicos m ON m.especialidad_id=e.id
    LEFT JOIN citas c ON c.especialidad_id=e.id ${filtrosJoin}
    GROUP BY e.id,e.nombre,e.estado,e.precio
    ORDER BY total_citas DESC, especialidad
  `, valores);
  const totalCitas = rows.reduce((acc,row) => acc + Number(row.total_citas || 0), 0);
  const registros = rows.map(row => ({
    ...row,
    precio: Number(row.precio || 0),
    participacion_demanda: totalCitas ? Number(((Number(row.total_citas || 0) / totalCitas) * 100).toFixed(1)) : 0,
    citas_por_medico_activo: Number((Number(row.total_citas || 0) / Math.max(1, Number(row.medicos_activos || 0))).toFixed(1))
  }));
  const conDemanda = registros.filter(row => row.total_citas > 0);
  const mayorDemanda = conDemanda[0] || null;
  const cuelloBotella = [...conDemanda].sort((a,b) => b.citas_por_medico_activo - a.citas_por_medico_activo)[0] || null;
  const menorDemanda = [...registros].filter(row => row.estado === 'Activa').sort((a,b) => a.total_citas - b.total_citas || a.especialidad.localeCompare(b.especialidad))[0] || null;
  return {
    rango: periodoReporte(rows, query),
    registros,
    resumen: {
      total_especialidades: registros.length,
      medicos_activos: registros.reduce((acc,row) => acc + Number(row.medicos_activos || 0), 0),
      total_citas: totalCitas,
      mayor_demanda: mayorDemanda?.especialidad || 'Sin datos',
      mayor_demanda_citas: mayorDemanda?.total_citas || 0
    },
    hallazgos: [
      mayorDemanda ? `${mayorDemanda.especialidad} lidera la demanda con ${mayorDemanda.total_citas} cita(s), equivalente al ${mayorDemanda.participacion_demanda}%.` : 'No hay citas dentro del rango seleccionado.',
      cuelloBotella ? `${cuelloBotella.especialidad} registra ${cuelloBotella.citas_por_medico_activo} cita(s) por médico activo y requiere seguimiento de capacidad.` : 'No hay datos suficientes para detectar cuellos de botella.',
      menorDemanda ? `${menorDemanda.especialidad} es la especialidad activa con menor demanda: ${menorDemanda.total_citas} cita(s).` : 'No hay especialidades activas para comparar.'
    ]
  };
}

// ------------------------- Salud y acceso público -------------------------
app.get('/api/salud', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ estado: 'ok', base_de_datos: 'conectada', sistema: 'Vida Plena V8' });
  } catch {
    res.status(503).json({ estado: 'error', mensaje: 'No hay conexión con PostgreSQL.' });
  }
});

app.get('/api/public/especialidades', async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT id,nombre,descripcion,precio,duracion_minutos FROM especialidades WHERE estado='Activa' ORDER BY nombre");
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});

app.get('/api/public/medicos', async (req, res, next) => {
  try {
    const especialidad = entero(req.query.especialidad_id);
    const valores = [];
    let filtro = "m.estado='Activo'";
    if (especialidad) { valores.push(especialidad); filtro += ` AND m.especialidad_id=$${valores.length}`; }
    const { rows } = await pool.query(`
      SELECT m.id,m.codigo,m.nombres,m.apellidos,m.especialidad_id,e.nombre AS especialidad,m.horario
      FROM medicos m JOIN especialidades e ON e.id=m.especialidad_id
      WHERE ${filtro} ORDER BY m.nombres,m.apellidos
    `, valores);
    res.json(repararObjeto(rows.map(row => ({ ...row, nombre_completo: nombreMedico(row) }))));
  } catch (error) { next(error); }
});


app.get('/api/public/configuracion', async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT clave,valor FROM configuracion WHERE clave IN ('nombre_centro','telefono','correo','direccion','horario','hora_apertura','hora_cierre')");
    const configuracion = Object.fromEntries(rows.map(row => [row.clave, row.valor]));
    const horario = await obtenerHorarioAtencion();
    res.json(repararObjeto({ ...configuracion, hora_apertura: horario.apertura, hora_cierre: horario.cierre }));
  } catch (error) { next(error); }
});

app.post('/api/public/contacto', async (req, res, next) => {
  let client;
  try {
    client = await pool.connect();
    const nombre = texto(req.body.nombre, 120);
    const correo = texto(req.body.correo, 120).toLowerCase();
    const asunto = texto(req.body.asunto, 160);
    const mensaje = texto(req.body.mensaje, 2000);
    const errores = [];
    if (nombre.length < 3) errores.push('Escribe tu nombre completo.');
    if (!correoValido(correo) || !correo) errores.push('Escribe un correo electrónico válido.');
    if (asunto.length < 4) errores.push('Escribe el asunto del mensaje.');
    if (mensaje.length < 10) errores.push('El mensaje debe tener al menos 10 caracteres.');
    if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });

    await client.query('BEGIN');
    const { rows } = await client.query(`
      INSERT INTO mensajes_contacto(nombre,correo,asunto,mensaje)
      VALUES($1,$2,$3,$4) RETURNING id
    `, [nombre, correo, asunto, mensaje]);
    await client.query(`
      INSERT INTO notificaciones(usuario_id,titulo,mensaje,tipo,enlace)
      SELECT id,'Nuevo mensaje de contacto',$1,'info','notificaciones'
      FROM usuarios WHERE estado='Activo'
    `, [`${nombre}: ${asunto}`]);
    await client.query('COMMIT');
    await auditar(req, 'CREAR', 'mensajes_contacto', rows[0].id, { correo, asunto });
    res.status(201).json({ mensaje: 'Tu mensaje fue enviado correctamente. Nuestro equipo se pondrá en contacto contigo.' });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
});

app.post('/api/public/citas', async (req, res, next) => {
  let client;
  try {
    client = await pool.connect();
    const nombres = texto(req.body.nombres, 60);
    const apellidos = texto(req.body.apellidos, 60);
    const telefono = texto(req.body.telefono, 20);
    const email = texto(req.body.email, 120).toLowerCase() || null;
    const especialidadId = entero(req.body.especialidad_id);
    let medicoId = entero(req.body.medico_id);
    const fecha = texto(req.body.fecha_cita, 10);
    const hora = texto(req.body.hora_cita, 5);
    const observaciones = texto(req.body.observaciones, 500) || null;
    const errores = [];
    const horario = await obtenerHorarioAtencion();

    if (nombres.length < 2 || apellidos.length < 2) errores.push('Escribe el nombre completo del paciente.');
    if (!telefonoValido(telefono)) errores.push('El teléfono no es válido.');
    if (!correoValido(email)) errores.push('El correo no es válido.');
    if (!especialidadId) errores.push('Selecciona una especialidad.');
    if (!fechaValida(fecha) || !horaValida(hora)) errores.push('Selecciona una fecha y hora válidas.');
    else if (!horaDentroDelHorario(hora, horario)) errores.push(`La cita debe solicitarse entre las ${horario.apertura} y las ${horario.cierre}.`);
    if (fechaValida(fecha) && fecha < fechaActualSistema()) errores.push('La fecha de la cita no puede estar en el pasado.');
    if (fechaValida(fecha) && fecha === fechaActualSistema() && horaValida(hora) && hora <= horaActualSistema()) errores.push('La hora seleccionada ya pasó.');
    if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });

    await client.query('BEGIN');
    let pacienteRes;
    if (email) pacienteRes = await client.query('SELECT * FROM pacientes WHERE LOWER(email)=LOWER($1) LIMIT 1', [email]);
    if (!pacienteRes?.rowCount) pacienteRes = await client.query('SELECT * FROM pacientes WHERE telefono=$1 LIMIT 1', [telefono]);
    let paciente = pacienteRes.rows[0];
    if (!paciente) {
      const creado = await client.query(`
        INSERT INTO pacientes(nombres,apellidos,telefono,email,estado)
        VALUES($1,$2,$3,$4,'Activo') RETURNING *
      `, [nombres, apellidos, telefono, email]);
      paciente = creado.rows[0];
    } else {
      await client.query('UPDATE pacientes SET nombres=$1,apellidos=$2,email=COALESCE($3,email),actualizado_en=CURRENT_TIMESTAMP WHERE id=$4', [nombres, apellidos, email, paciente.id]);
    }

    let medicoRes;
    if (medicoId) {
      medicoRes = await client.query(`
        SELECT m.* FROM medicos m
        WHERE m.id=$1 AND m.especialidad_id=$2 AND m.estado='Activo'
          AND NOT EXISTS (SELECT 1 FROM citas c WHERE c.medico_id=m.id AND c.fecha_cita=$3 AND c.hora_cita=$4 AND c.estado<>'Cancelada' AND c.archivada=FALSE)
      `, [medicoId, especialidadId, fecha, hora]);
    } else {
      medicoRes = await client.query(`
        SELECT m.* FROM medicos m
        WHERE m.especialidad_id=$1 AND m.estado='Activo'
          AND NOT EXISTS (SELECT 1 FROM citas c WHERE c.medico_id=m.id AND c.fecha_cita=$2 AND c.hora_cita=$3 AND c.estado<>'Cancelada' AND c.archivada=FALSE)
        ORDER BY m.id LIMIT 1
      `, [especialidadId, fecha, hora]);
    }
    if (!medicoRes.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ mensaje: 'No hay un médico disponible para esa especialidad en la fecha y hora seleccionadas.' });
    }
    const medico = medicoRes.rows[0];
    medicoId = medico.id;

    const codigo = codigoCita();
    const cita = await client.query(`
      INSERT INTO citas(codigo,paciente,paciente_id,especialidad_id,medico,medico_id,fecha_cita,hora_cita,telefono,estado,observaciones,origen)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'Solicitada',$10,'Web') RETURNING id,codigo
    `, [codigo, `${nombres} ${apellidos}`, paciente.id, especialidadId, nombreMedico(medico), medicoId, fecha, hora, telefono, observaciones]);

    const configAviso = await client.query("SELECT valor FROM configuracion WHERE clave='notificar_citas_web'");
    if (String(configAviso.rows[0]?.valor || 'true') === 'true') {
      await client.query(`
        INSERT INTO notificaciones(usuario_id,titulo,mensaje,tipo,enlace)
        SELECT id,'Nueva cita solicitada',$1,'info','citas' FROM usuarios WHERE estado='Activo'
      `, [`${nombres} ${apellidos} solicitó una cita para el ${fecha} a las ${hora}.`]);
    }
    await client.query('COMMIT');
    await auditar(req, 'CREAR', 'citas', cita.rows[0].id, { codigo: cita.rows[0].codigo, origen: 'Web' });
    res.status(201).json({ mensaje: 'Tu solicitud fue enviada correctamente. El centro confirmará la cita.', codigo: cita.rows[0].codigo });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
});

async function verificarRecaptcha(token, ip) {
  if (!RECAPTCHA_ENABLED) return { success: true, disabled: true };
  if (!RECAPTCHA_SECRET_KEY) {
    const error = new Error('La verificación reCAPTCHA no está configurada en el servidor.');
    error.status = 503;
    throw error;
  }
  if (!token || typeof token !== 'string') return { success: false, reason: 'missing-input-response' };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RECAPTCHA_VERIFY_TIMEOUT_MS);
  try {
    const body = new URLSearchParams({ secret: RECAPTCHA_SECRET_KEY, response: token });
    if (ip) body.set('remoteip', String(ip).replace(/^::ffff:/, ''));
    const respuesta = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body,
      signal: controller.signal
    });
    if (!respuesta.ok) {
      const error = new Error('Google reCAPTCHA no respondió correctamente.');
      error.status = 502;
      throw error;
    }
    const resultado = await respuesta.json();
    return {
      success: resultado.success === true,
      hostname: resultado.hostname || null,
      errors: Array.isArray(resultado['error-codes']) ? resultado['error-codes'] : []
    };
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeoutError = new Error('La verificación reCAPTCHA tardó demasiado. Inténtalo nuevamente.');
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// ------------------------- Autenticación -------------------------
app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email = texto(req.body.email, 120).toLowerCase();
    const password = String(req.body.password || '');
    const recaptchaToken = String(req.body.recaptchaToken || '');
    const claveIntento = await verificarLimiteLogin(email, req.ip);

    const captcha = await verificarRecaptcha(recaptchaToken, req.ip);
    if (!captcha.success) {
      await auditar(req, 'RECAPTCHA_FALLIDO', 'usuarios', null, { email, errores: captcha.errors || [captcha.reason] });
      return res.status(400).json({ mensaje: 'Completa correctamente la verificación “No soy un robot”.' });
    }

    const { rows } = await pool.query("SELECT * FROM usuarios WHERE LOWER(email)=LOWER($1) AND estado='Activo'", [email]);
    const usuario = rows[0];
    const credencialesValidas = usuario && compararSeguro(hashPassword(password, usuario.password_salt), usuario.password_hash);

    if (!credencialesValidas) {
      const intento = await registrarIntentoFallido(claveIntento);
      await auditar(req, 'LOGIN_FALLIDO', 'usuarios', usuario?.id || null, { email });
      if (intento?.bloqueado_hasta) {
        res.setHeader('Retry-After', String(LOGIN_BLOQUEO_MINUTOS * 60));
        return res.status(429).json({ mensaje: `Demasiados intentos fallidos. Acceso bloqueado durante ${LOGIN_BLOQUEO_MINUTOS} minutos.` });
      }
      return res.status(401).json({ mensaje: 'Correo o contraseña incorrectos.' });
    }

    await limpiarIntentosLogin(claveIntento);
    const token = crearToken();
    const configSesion = await pool.query("SELECT valor FROM configuracion WHERE clave='duracion_sesion_horas'");
    const horasConfiguradas = Number(configSesion.rows[0]?.valor || process.env.SESSION_HOURS || 12);
    const horas = Number.isFinite(horasConfiguradas) ? Math.min(168, Math.max(1, horasConfiguradas)) : 12;
    await pool.query('DELETE FROM sesiones WHERE expira_en <= CURRENT_TIMESTAMP');
    const sesion = await pool.query(`
      INSERT INTO sesiones(usuario_id,token_hash,ip,agente,expira_en)
      VALUES($1,$2,$3,$4,CURRENT_TIMESTAMP + ($5 || ' hours')::interval)
      RETURNING id
    `, [usuario.id, sha256(token), req.ip, texto(req.headers['user-agent'], 300), horas]);
    await pool.query('UPDATE usuarios SET ultimo_acceso=CURRENT_TIMESTAMP WHERE id=$1', [usuario.id]);
    req.usuario = usuario;
    await auditar(req, 'LOGIN_EXITOSO', 'sesiones', sesion.rows[0].id, { email: usuario.email, rol: usuario.rol });
    res.json({
      mensaje: 'Inicio de sesión correcto.', token,
      usuario: { id: usuario.id, nombres: usuario.nombres, apellidos: usuario.apellidos, email: usuario.email, rol: usuario.rol, cargo: usuario.cargo, avatar: usuario.avatar }
    });
  } catch (error) {
    if (error.status === 429 && error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
    next(error);
  }
});

app.get('/api/auth/me', autenticar, (req, res) => res.json(repararObjeto(req.usuario)));
app.post('/api/auth/logout', autenticar, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM sesiones WHERE token_hash=$1', [req.tokenHash]);
    await auditar(req, 'LOGOUT', 'sesiones', req.usuario.sesion_id);
    res.json({ mensaje: 'Sesión cerrada correctamente.' });
  } catch (error) { next(error); }
});

// ------------------------- Dashboard -------------------------
app.get('/api/dashboard', autenticar, async (req, res, next) => {
  try {
    const [metricas, estados, proximas, recientes] = await Promise.all([
      pool.query(`SELECT
        (SELECT COUNT(*) FROM citas WHERE fecha_cita=CURRENT_DATE AND archivada=FALSE) AS citas_hoy,
        (SELECT COUNT(*) FROM citas WHERE fecha_cita BETWEEN CURRENT_DATE AND CURRENT_DATE+6 AND archivada=FALSE) AS citas_semana,
        (SELECT COUNT(*) FROM pacientes WHERE estado='Activo') AS pacientes,
        (SELECT COUNT(*) FROM citas WHERE estado='Atendida' AND archivada=FALSE) AS atendidas,
        (SELECT COUNT(*) FROM citas WHERE estado='Solicitada' AND archivada=FALSE) AS solicitadas,
        (SELECT COUNT(*) FROM medicos WHERE estado='Activo') AS medicos,
        (SELECT COUNT(*) FROM especialidades WHERE estado='Activa') AS especialidades`),
      pool.query('SELECT estado,COUNT(*)::int AS total FROM citas WHERE archivada=FALSE GROUP BY estado ORDER BY estado'),
      pool.query(`SELECT c.id,c.codigo,c.paciente,c.medico,e.nombre AS especialidad,TO_CHAR(c.fecha_cita,'YYYY-MM-DD') AS fecha_cita,TO_CHAR(c.hora_cita,'HH24:MI') AS hora_cita,c.estado FROM citas c JOIN especialidades e ON e.id=c.especialidad_id WHERE c.fecha_cita>=CURRENT_DATE AND c.estado<>'Cancelada' AND c.archivada=FALSE ORDER BY c.fecha_cita,c.hora_cita LIMIT 6`),
      pool.query(`SELECT TO_CHAR(fecha_cita,'YYYY-MM-DD') AS fecha,COUNT(*)::int AS total FROM citas WHERE fecha_cita >= CURRENT_DATE-6 AND archivada=FALSE GROUP BY fecha_cita ORDER BY fecha_cita`)
    ]);
    res.json(repararObjeto({ metricas: metricas.rows[0], estados: estados.rows, proximas: proximas.rows, actividad: recientes.rows }));
  } catch (error) { next(error); }
});

// ------------------------- Pacientes -------------------------
app.get('/api/pacientes', autenticar, async (req, res, next) => {
  try {
    const q = texto(req.query.q, 100);
    const valores = [];
    let where = '';
    if (q) {
      valores.push(`%${q}%`);
      where = `WHERE CONCAT_WS(' ',nombres,apellidos,documento,telefono,email) ILIKE $1`;
    }
    const baseSql = `SELECT *,TO_CHAR(fecha_nacimiento,'YYYY-MM-DD') AS fecha_nacimiento FROM pacientes ${where}`;
    if (req.query.paginado !== '1') {
      const { rows } = await pool.query(`${baseSql} ORDER BY id DESC`, valores);
      return res.json(repararObjeto(rows));
    }
    const { pagina, limite, offset } = paginacionDesdeQuery(req.query, 10, 50);
    const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM pacientes ${where}`, valores);
    const consultaValores = [...valores, limite, offset];
    const { rows } = await pool.query(`${baseSql} ORDER BY id DESC LIMIT $${consultaValores.length - 1} OFFSET $${consultaValores.length}`, consultaValores);
    res.json(respuestaPaginada(rows, totalRes.rows[0].total, pagina, limite));
  } catch (error) { next(error); }
});

app.post('/api/pacientes', autenticar, async (req, res, next) => {
  const { data, errores } = validarPaciente(req.body);
  if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
  try {
    const { rows } = await pool.query(`INSERT INTO pacientes(documento,nombres,apellidos,fecha_nacimiento,sexo,telefono,email,direccion,seguro,estado) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, Object.values(data));
    await auditar(req, 'CREAR', 'pacientes', rows[0].id, { documento: rows[0].documento });
    res.status(201).json({ mensaje: 'Paciente registrado correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});
app.put('/api/pacientes/:id', autenticar, async (req, res, next) => {
  const { data, errores } = validarPaciente(req.body);
  if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
  try {
    const valores = [...Object.values(data), req.params.id];
    const { rows } = await pool.query(`UPDATE pacientes SET documento=$1,nombres=$2,apellidos=$3,fecha_nacimiento=$4,sexo=$5,telefono=$6,email=$7,direccion=$8,seguro=$9,estado=$10,actualizado_en=CURRENT_TIMESTAMP WHERE id=$11 RETURNING *`, valores);
    if (!rows.length) return res.status(404).json({ mensaje: 'Paciente no encontrado.' });
    await auditar(req, 'ACTUALIZAR', 'pacientes', rows[0].id, { estado: rows[0].estado });
    res.json({ mensaje: 'Paciente actualizado correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});
app.delete('/api/pacientes/:id', autenticar, async (req, res, next) => {
  try {
    const resultado = await pool.query("UPDATE pacientes SET estado='Inactivo',actualizado_en=CURRENT_TIMESTAMP WHERE id=$1 RETURNING id", [req.params.id]);
    if (!resultado.rowCount) return res.status(404).json({ mensaje: 'Paciente no encontrado.' });
    await auditar(req, 'DESACTIVAR', 'pacientes', resultado.rows[0].id);
    res.json({ mensaje: 'Paciente desactivado correctamente.' });
  } catch (error) { next(error); }
});

// ------------------------- Médicos -------------------------
app.get('/api/medicos', autenticar, async (req, res, next) => {
  try {
    const q = texto(req.query.q, 100);
    const valores = [];
    let where = '';
    if (q) { valores.push(`%${q}%`); where = `WHERE CONCAT_WS(' ',m.codigo,m.nombres,m.apellidos,m.email,e.nombre) ILIKE $1`; }
    const selectSql = `SELECT m.*,e.nombre AS especialidad FROM medicos m JOIN especialidades e ON e.id=m.especialidad_id ${where}`;
    if (req.query.paginado !== '1') {
      const { rows } = await pool.query(`${selectSql} ORDER BY m.id DESC`, valores);
      return res.json(repararObjeto(rows.map(r => ({ ...r, nombre_completo: nombreMedico(r) }))));
    }
    const { pagina, limite, offset } = paginacionDesdeQuery(req.query, 9, 36);
    const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM medicos m JOIN especialidades e ON e.id=m.especialidad_id ${where}`, valores);
    const consultaValores = [...valores, limite, offset];
    const { rows } = await pool.query(`${selectSql} ORDER BY m.id DESC LIMIT $${consultaValores.length - 1} OFFSET $${consultaValores.length}`, consultaValores);
    const datos = rows.map(r => ({ ...r, nombre_completo: nombreMedico(r) }));
    res.json(respuestaPaginada(datos, totalRes.rows[0].total, pagina, limite));
  } catch (error) { next(error); }
});

app.post('/api/medicos', autenticar, soloAdministrador, async (req, res, next) => {
  const { data, errores } = validarMedico(req.body);
  if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
  try {
    const { rows } = await pool.query(`INSERT INTO medicos(codigo,nombres,apellidos,especialidad_id,exequatur,telefono,email,horario,estado) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, Object.values(data));
    await auditar(req, 'CREAR', 'medicos', rows[0].id, { codigo: rows[0].codigo });
    res.status(201).json({ mensaje: 'Médico registrado correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});
app.put('/api/medicos/:id', autenticar, soloAdministrador, async (req, res, next) => {
  const { data, errores } = validarMedico(req.body);
  if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
  try {
    const { rows } = await pool.query(`UPDATE medicos SET codigo=$1,nombres=$2,apellidos=$3,especialidad_id=$4,exequatur=$5,telefono=$6,email=$7,horario=$8,estado=$9,actualizado_en=CURRENT_TIMESTAMP WHERE id=$10 RETURNING *`, [...Object.values(data), req.params.id]);
    if (!rows.length) return res.status(404).json({ mensaje: 'Médico no encontrado.' });
    await auditar(req, 'ACTUALIZAR', 'medicos', rows[0].id, { estado: rows[0].estado });
    res.json({ mensaje: 'Médico actualizado correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});
app.delete('/api/medicos/:id', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const resultado = await pool.query("UPDATE medicos SET estado='Inactivo',actualizado_en=CURRENT_TIMESTAMP WHERE id=$1 RETURNING id", [req.params.id]);
    if (!resultado.rowCount) return res.status(404).json({ mensaje: 'Médico no encontrado.' });
    await auditar(req, 'DESACTIVAR', 'medicos', resultado.rows[0].id);
    res.json({ mensaje: 'Médico desactivado correctamente.' });
  } catch (error) { next(error); }
});

// ------------------------- Especialidades -------------------------
app.get('/api/especialidades', autenticar, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT e.*,COUNT(m.id)::int AS medicos FROM especialidades e LEFT JOIN medicos m ON m.especialidad_id=e.id AND m.estado='Activo' GROUP BY e.id ORDER BY e.nombre`);
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});
app.post('/api/especialidades', autenticar, soloAdministrador, async (req, res, next) => {
  const { data, errores } = validarEspecialidad(req.body);
  if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
  try {
    const { rows } = await pool.query(`INSERT INTO especialidades(nombre,descripcion,precio,duracion_minutos,estado) VALUES($1,$2,$3,$4,$5) RETURNING *`, Object.values(data));
    await auditar(req, 'CREAR', 'especialidades', rows[0].id, { nombre: rows[0].nombre });
    res.status(201).json({ mensaje: 'Especialidad registrada correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});
app.put('/api/especialidades/:id', autenticar, soloAdministrador, async (req, res, next) => {
  const { data, errores } = validarEspecialidad(req.body);
  if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
  try {
    const { rows } = await pool.query(`UPDATE especialidades SET nombre=$1,descripcion=$2,precio=$3,duracion_minutos=$4,estado=$5,actualizado_en=CURRENT_TIMESTAMP WHERE id=$6 RETURNING *`, [...Object.values(data), req.params.id]);
    if (!rows.length) return res.status(404).json({ mensaje: 'Especialidad no encontrada.' });
    await auditar(req, 'ACTUALIZAR', 'especialidades', rows[0].id, { estado: rows[0].estado });
    res.json({ mensaje: 'Especialidad actualizada correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});

app.patch('/api/especialidades/:id/estado', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const id = entero(req.params.id);
    const estado = limpiar(req.body?.estado, 15);
    if (!id || !['Activa', 'Inactiva'].includes(estado)) {
      return res.status(400).json({ mensaje: 'El estado de la especialidad no es válido.' });
    }
    const { rows } = await pool.query(
      `UPDATE especialidades SET estado=$1,actualizado_en=CURRENT_TIMESTAMP WHERE id=$2 RETURNING id,nombre,estado`,
      [estado, id]
    );
    if (!rows.length) return res.status(404).json({ mensaje: 'Especialidad no encontrada.' });
    await auditar(req, estado === 'Activa' ? 'HABILITAR' : 'DESHABILITAR', 'especialidades', id, { nombre: rows[0].nombre, estado });
    res.json({
      mensaje: estado === 'Activa' ? 'Especialidad habilitada correctamente.' : 'Especialidad deshabilitada correctamente.',
      registro: rows[0]
    });
  } catch (error) { next(error); }
});
app.delete('/api/especialidades/:id', autenticar, soloAdministrador, async (req, res, next) => {
  let client;
  try {
    const id = entero(req.params.id);
    if (!id) return res.status(400).json({ mensaje: 'La especialidad no es válida.' });
    client = await pool.connect();
    await client.query('BEGIN');
    const especialidad = await client.query('SELECT id,nombre FROM especialidades WHERE id=$1 FOR UPDATE', [id]);
    if (!especialidad.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ mensaje: 'Especialidad no encontrada.' });
    }
    const relaciones = await client.query('SELECT COUNT(*)::int AS total FROM citas WHERE especialidad_id=$1 OR medico_id IN (SELECT id FROM medicos WHERE especialidad_id=$1)', [id]);
    if (relaciones.rows[0].total > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ mensaje: 'No se puede eliminar esta especialidad porque tiene citas asociadas. Puedes marcarla como Inactiva desde Editar para conservar el historial.' });
    }
    const medicos = await client.query('DELETE FROM medicos WHERE especialidad_id=$1 RETURNING id', [id]);
    await client.query('DELETE FROM especialidades WHERE id=$1', [id]);
    await client.query('COMMIT');
    await auditar(req, 'ELIMINAR', 'especialidades', id, { nombre: especialidad.rows[0].nombre, medicos_eliminados: medicos.rowCount });
    res.json({ mensaje: 'Especialidad y médicos sin historial eliminados definitivamente.' });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
});

// ------------------------- Citas -------------------------
app.get('/api/citas', autenticar, async (req, res, next) => {
  try {
    const condiciones = [];
    const valores = [];
    if (req.query.desde && req.query.hasta && fechaValida(req.query.desde) && fechaValida(req.query.hasta) && req.query.desde > req.query.hasta) {
      return res.status(400).json({ mensaje: 'La fecha inicial no puede ser posterior a la fecha final.' });
    }
    if (req.query.estado && !ESTADOS_CITA.includes(texto(req.query.estado, 20))) {
      return res.status(400).json({ mensaje: 'El estado utilizado como filtro no es válido.' });
    }
    const q = texto(req.query.q, 100);
    if (q) { valores.push(`%${q}%`); condiciones.push(`CONCAT_WS(' ',c.codigo,c.paciente,c.medico,e.nombre,c.telefono) ILIKE $${valores.length}`); }
    if (req.query.estado) { valores.push(texto(req.query.estado, 20)); condiciones.push(`c.estado=$${valores.length}`); }
    if (fechaValida(req.query.desde)) { valores.push(req.query.desde); condiciones.push(`c.fecha_cita >= $${valores.length}`); }
    if (fechaValida(req.query.hasta)) { valores.push(req.query.hasta); condiciones.push(`c.fecha_cita <= $${valores.length}`); }
    if (req.query.archivadas === 'true') condiciones.push('c.archivada=TRUE');
    else if (req.query.archivadas !== 'all') condiciones.push('c.archivada=FALSE');
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const selectSql = `
      SELECT c.id,c.codigo,c.paciente,c.paciente_id,c.especialidad_id,e.nombre AS especialidad,c.medico,c.medico_id,
             TO_CHAR(c.fecha_cita,'YYYY-MM-DD') AS fecha_cita,TO_CHAR(c.hora_cita,'HH24:MI') AS hora_cita,
             c.telefono,c.estado,c.observaciones,c.origen,c.archivada,c.archivada_en,c.creado_en,c.actualizado_en
      FROM citas c JOIN especialidades e ON e.id=c.especialidad_id ${where}`;
    if (req.query.paginado !== '1') {
      const { rows } = await pool.query(`${selectSql} ORDER BY c.fecha_cita DESC,c.hora_cita DESC,c.id DESC`, valores);
      return res.json(repararObjeto(rows));
    }
    const { pagina, limite, offset } = paginacionDesdeQuery(req.query, 12, 60);
    const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM citas c JOIN especialidades e ON e.id=c.especialidad_id ${where}`, valores);
    const consultaValores = [...valores, limite, offset];
    const { rows } = await pool.query(`${selectSql} ORDER BY c.fecha_cita DESC,c.hora_cita DESC,c.id DESC LIMIT $${consultaValores.length - 1} OFFSET $${consultaValores.length}`, consultaValores);
    res.json(respuestaPaginada(rows, totalRes.rows[0].total, pagina, limite));
  } catch (error) { next(error); }
});

app.post('/api/citas', autenticar, async (req, res, next) => {
  try {
    const { data, errores } = await obtenerDatosCita(req.body);
    if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
    if (data.fecha_cita < fechaActualSistema() || (data.fecha_cita === fechaActualSistema() && data.hora_cita <= horaActualSistema())) {
      return res.status(400).json({ mensaje: 'No puedes registrar una cita en una fecha u hora pasada.' });
    }
    const { rows } = await pool.query(`INSERT INTO citas(codigo,paciente,paciente_id,especialidad_id,medico,medico_id,fecha_cita,hora_cita,telefono,estado,observaciones,origen) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`, [data.codigo,data.paciente,data.paciente_id,data.especialidad_id,data.medico,data.medico_id,data.fecha_cita,data.hora_cita,data.telefono,data.estado,data.observaciones,data.origen]);
    await auditar(req, 'CREAR', 'citas', rows[0].id, { codigo: rows[0].codigo, origen: rows[0].origen });
    res.status(201).json({ mensaje: 'Cita registrada correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});
app.put('/api/citas/:id', autenticar, async (req, res, next) => {
  try {
    const { data, errores } = await obtenerDatosCita(req.body);
    if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
    const anterior = await pool.query('SELECT estado,archivada FROM citas WHERE id=$1', [req.params.id]);
    if (!anterior.rowCount) return res.status(404).json({ mensaje: 'Cita no encontrada.' });
    if (anterior.rows[0].archivada) return res.status(409).json({ mensaje: 'La cita está archivada y se conserva únicamente como historial.' });
    const { rows } = await pool.query(`UPDATE citas SET codigo=$1,paciente=$2,paciente_id=$3,especialidad_id=$4,medico=$5,medico_id=$6,fecha_cita=$7,hora_cita=$8,telefono=$9,estado=$10,observaciones=$11,origen=$12,actualizado_en=CURRENT_TIMESTAMP WHERE id=$13 RETURNING *`, [data.codigo,data.paciente,data.paciente_id,data.especialidad_id,data.medico,data.medico_id,data.fecha_cita,data.hora_cita,data.telefono,data.estado,data.observaciones,data.origen,req.params.id]);
    if (anterior.rows[0].estado !== data.estado) {
      await pool.query(`INSERT INTO notificaciones(usuario_id,titulo,mensaje,tipo,enlace) VALUES($1,$2,$3,$4,'citas')`, [req.usuario.id, 'Estado de cita actualizado', `${data.codigo} cambió de ${anterior.rows[0].estado} a ${data.estado}.`, data.estado === 'Cancelada' ? 'warning' : 'success']);
    }
    await auditar(req, 'ACTUALIZAR', 'citas', rows[0].id, { codigo: rows[0].codigo, estado_anterior: anterior.rows[0].estado, estado_nuevo: data.estado });
    res.json(repararObjeto({ mensaje: 'Cita actualizada correctamente.', registro: rows[0] }));
  } catch (error) { next(error); }
});
app.delete('/api/citas/:id', autenticar, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      UPDATE citas
      SET estado='Cancelada', archivada=TRUE, archivada_en=CURRENT_TIMESTAMP,
          archivada_por=$2, actualizado_en=CURRENT_TIMESTAMP
      WHERE id=$1 AND archivada=FALSE
      RETURNING id,codigo
    `, [req.params.id, req.usuario.id]);
    if (!rows.length) return res.status(404).json({ mensaje: 'La cita no existe o ya está archivada.' });
    await auditar(req, 'ARCHIVAR', 'citas', rows[0].id, { codigo: rows[0].codigo });
    res.json({ mensaje: 'Cita cancelada y archivada sin perder su historial.' });
  } catch (error) { next(error); }
});

// ------------------------- Buscador global -------------------------
app.get('/api/buscar', autenticar, async (req, res, next) => {
  try {
    const q = texto(req.query.q, 100);
    if (q.length < 2) return res.json({ citas: [], pacientes: [], medicos: [] });
    const patron = `%${q}%`;
    const limite = Math.min(12, Math.max(3, entero(req.query.limite) || 6));
    const [citas, pacientes, medicos] = await Promise.all([
      pool.query(`SELECT id,codigo,paciente,medico,estado,TO_CHAR(fecha_cita,'YYYY-MM-DD') AS fecha FROM citas WHERE archivada=FALSE AND CONCAT_WS(' ',codigo,paciente,medico,telefono) ILIKE $1 ORDER BY id DESC LIMIT $2`, [patron, limite]),
      pool.query(`SELECT id,nombres,apellidos,telefono,email FROM pacientes WHERE CONCAT_WS(' ',nombres,apellidos,documento,telefono,email) ILIKE $1 ORDER BY id DESC LIMIT $2`, [patron, limite]),
      pool.query(`SELECT m.id,m.nombres,m.apellidos,e.nombre AS especialidad FROM medicos m JOIN especialidades e ON e.id=m.especialidad_id WHERE CONCAT_WS(' ',m.nombres,m.apellidos,m.codigo,e.nombre) ILIKE $1 ORDER BY m.id DESC LIMIT $2`, [patron, limite])
    ]);
    res.json(repararObjeto({ citas: citas.rows, pacientes: pacientes.rows, medicos: medicos.rows }));
  } catch (error) { next(error); }
});

// ------------------------- Notificaciones -------------------------
app.get('/api/notificaciones', autenticar, async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM notificaciones WHERE usuario_id=$1 ORDER BY creado_en DESC LIMIT 40', [req.usuario.id]);
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});
app.put('/api/notificaciones/:id/leida', autenticar, async (req, res, next) => {
  try {
    const resultado = await pool.query('UPDATE notificaciones SET leida=TRUE WHERE id=$1 AND usuario_id=$2', [req.params.id, req.usuario.id]);
    if (!resultado.rowCount) return res.status(404).json({ mensaje: 'Notificación no encontrada.' });
    res.json({ mensaje: 'Notificación marcada como leída.' });
  } catch (error) { next(error); }
});
app.put('/api/notificaciones/leidas/todas', autenticar, async (req, res, next) => {
  try {
    await pool.query('UPDATE notificaciones SET leida=TRUE WHERE usuario_id=$1', [req.usuario.id]);
    res.json({ mensaje: 'Todas las notificaciones fueron marcadas como leídas.' });
  } catch (error) { next(error); }
});

// ------------------------- Usuarios, mensajes y auditoría -------------------------
app.get('/api/usuarios', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.id,u.nombres,u.apellidos,u.email,u.telefono,u.rol,u.cargo,u.avatar,u.estado,u.ultimo_acceso,u.creado_en,
             COUNT(s.id) FILTER (WHERE s.expira_en > CURRENT_TIMESTAMP)::int AS sesiones_activas
      FROM usuarios u LEFT JOIN sesiones s ON s.usuario_id=u.id
      GROUP BY u.id ORDER BY u.id
    `);
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});

app.post('/api/usuarios', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const nombres = texto(req.body.nombres, 60);
    const apellidos = texto(req.body.apellidos, 60);
    const email = texto(req.body.email, 120).toLowerCase();
    const telefono = texto(req.body.telefono, 20) || null;
    const rol = texto(req.body.rol, 30) || 'Recepcionista';
    const cargo = texto(req.body.cargo, 80) || rol;
    const estado = texto(req.body.estado, 15) || 'Activo';
    const password = String(req.body.password || '');
    const errores = [];
    if (nombres.length < 2 || apellidos.length < 2) errores.push('El nombre completo es obligatorio.');
    if (!correoValido(email) || !email) errores.push('El correo no es válido.');
    if (telefono && !telefonoValido(telefono)) errores.push('El teléfono no es válido.');
    if (!['Administrador','Recepcionista'].includes(rol)) errores.push('El rol no es válido.');
    if (!['Activo','Inactivo'].includes(estado)) errores.push('El estado no es válido.');
    if (!passwordSegura(password)) errores.push('La contraseña debe tener al menos 10 caracteres, mayúscula, minúscula, número y símbolo.');
    if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(password, salt);
    const { rows } = await pool.query(`
      INSERT INTO usuarios(nombres,apellidos,email,telefono,rol,cargo,password_salt,password_hash,estado)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
      RETURNING id,nombres,apellidos,email,telefono,rol,cargo,avatar,estado,creado_en
    `, [nombres,apellidos,email,telefono,rol,cargo,salt,hash,estado]);
    await auditar(req, 'CREAR', 'usuarios', rows[0].id, { email, rol });
    res.status(201).json({ mensaje: 'Usuario creado correctamente.', registro: rows[0] });
  } catch (error) { next(error); }
});

app.put('/api/usuarios/:id', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const id = entero(req.params.id);
    const nombres = texto(req.body.nombres, 60);
    const apellidos = texto(req.body.apellidos, 60);
    const email = texto(req.body.email, 120).toLowerCase();
    const telefono = texto(req.body.telefono, 20) || null;
    const rol = texto(req.body.rol, 30);
    const cargo = texto(req.body.cargo, 80) || rol;
    const estado = texto(req.body.estado, 15);
    const password = String(req.body.password || '');
    const errores = [];
    if (!id) errores.push('El usuario no es válido.');
    if (nombres.length < 2 || apellidos.length < 2) errores.push('El nombre completo es obligatorio.');
    if (!correoValido(email) || !email) errores.push('El correo no es válido.');
    if (telefono && !telefonoValido(telefono)) errores.push('El teléfono no es válido.');
    if (!['Administrador','Recepcionista'].includes(rol)) errores.push('El rol no es válido.');
    if (!['Activo','Inactivo'].includes(estado)) errores.push('El estado no es válido.');
    if (password && !passwordSegura(password)) errores.push('La contraseña debe tener al menos 10 caracteres, mayúscula, minúscula, número y símbolo.');
    if (id === req.usuario.id && (rol !== 'Administrador' || estado !== 'Activo')) errores.push('No puedes quitarte los permisos de administrador ni desactivar tu propia cuenta.');
    if (errores.length) return res.status(400).json({ mensaje: errores.join(' '), errores });

    let result;
    if (password) {
      const salt = crypto.randomBytes(16).toString('hex');
      result = await pool.query(`
        UPDATE usuarios SET nombres=$1,apellidos=$2,email=$3,telefono=$4,rol=$5,cargo=$6,estado=$7,
          password_salt=$8,password_hash=$9,actualizado_en=CURRENT_TIMESTAMP
        WHERE id=$10 RETURNING id,nombres,apellidos,email,telefono,rol,cargo,avatar,estado,ultimo_acceso
      `, [nombres,apellidos,email,telefono,rol,cargo,estado,salt,hashPassword(password,salt),id]);
      await pool.query('DELETE FROM sesiones WHERE usuario_id=$1 AND id<>$2', [id, id === req.usuario.id ? req.usuario.sesion_id : -1]);
    } else {
      result = await pool.query(`
        UPDATE usuarios SET nombres=$1,apellidos=$2,email=$3,telefono=$4,rol=$5,cargo=$6,estado=$7,actualizado_en=CURRENT_TIMESTAMP
        WHERE id=$8 RETURNING id,nombres,apellidos,email,telefono,rol,cargo,avatar,estado,ultimo_acceso
      `, [nombres,apellidos,email,telefono,rol,cargo,estado,id]);
    }
    if (!result.rowCount) return res.status(404).json({ mensaje: 'Usuario no encontrado.' });
    if (estado === 'Inactivo') await pool.query('DELETE FROM sesiones WHERE usuario_id=$1', [id]);
    await auditar(req, 'ACTUALIZAR', 'usuarios', id, { email, rol, estado, cambio_password: Boolean(password) });
    res.json({ mensaje: 'Usuario actualizado correctamente.', registro: result.rows[0] });
  } catch (error) { next(error); }
});

app.delete('/api/usuarios/:id', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const id = entero(req.params.id);
    if (!id) return res.status(400).json({ mensaje: 'Usuario no válido.' });
    if (id === req.usuario.id) return res.status(400).json({ mensaje: 'No puedes desactivar tu propia cuenta.' });
    const { rows } = await pool.query("UPDATE usuarios SET estado='Inactivo',actualizado_en=CURRENT_TIMESTAMP WHERE id=$1 RETURNING id,email", [id]);
    if (!rows.length) return res.status(404).json({ mensaje: 'Usuario no encontrado.' });
    await pool.query('DELETE FROM sesiones WHERE usuario_id=$1', [id]);
    await auditar(req, 'DESACTIVAR', 'usuarios', id, { email: rows[0].email });
    res.json({ mensaje: 'Usuario desactivado y sus sesiones fueron cerradas.' });
  } catch (error) { next(error); }
});

app.get('/api/auditoria', autenticar, soloAdministrador, async (req, res, next) => {
  try {
    const limite = Math.min(100, Math.max(10, entero(req.query.limite) || 40));
    const { rows } = await pool.query(`
      SELECT a.id,a.accion,a.entidad,a.entidad_id,a.detalle,a.ip,a.creado_en,
             COALESCE(u.nombres || ' ' || u.apellidos,'Sistema o visitante') AS usuario
      FROM auditoria a LEFT JOIN usuarios u ON u.id=a.usuario_id
      ORDER BY a.creado_en DESC LIMIT $1
    `, [limite]);
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});

app.get('/api/mensajes-contacto', autenticar, async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM mensajes_contacto ORDER BY creado_en DESC LIMIT 100');
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});

app.put('/api/mensajes-contacto/:id', autenticar, async (req, res, next) => {
  try {
    const estado = texto(req.body.estado, 20);
    if (!['Nuevo','Leído','Respondido','Archivado'].includes(estado)) return res.status(400).json({ mensaje: 'El estado del mensaje no es válido.' });
    const { rows } = await pool.query('UPDATE mensajes_contacto SET estado=$1,actualizado_en=CURRENT_TIMESTAMP WHERE id=$2 RETURNING id,estado', [estado, req.params.id]);
    if (!rows.length) return res.status(404).json({ mensaje: 'Mensaje no encontrado.' });
    await auditar(req, 'ACTUALIZAR', 'mensajes_contacto', rows[0].id, { estado });
    res.json({ mensaje: 'Estado del mensaje actualizado.', registro: rows[0] });
  } catch (error) { next(error); }
});

// ------------------------- Configuración y perfil -------------------------
app.get('/api/configuracion', autenticar, async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT clave,valor FROM configuracion ORDER BY clave');
    res.json(repararObjeto(Object.fromEntries(rows.map(row => [row.clave, row.valor]))));
  } catch (error) { next(error); }
});
app.put('/api/configuracion', autenticar, soloAdministrador, async (req, res, next) => {
  const permitidas = ['nombre_centro','telefono','correo','direccion','horario','duracion_sesion_horas','notificar_citas_web','hora_apertura','hora_cierre'];
  let client;
  try {
    client = await pool.connect();
    const actual = await obtenerHorarioAtencion();
    const apertura = Object.prototype.hasOwnProperty.call(req.body, 'hora_apertura') ? texto(req.body.hora_apertura, 5) : actual.apertura;
    const cierre = Object.prototype.hasOwnProperty.call(req.body, 'hora_cierre') ? texto(req.body.hora_cierre, 5) : actual.cierre;
    if (!horaValida(apertura) || !horaValida(cierre) || apertura >= cierre) {
      return res.status(400).json({ mensaje: 'El horario debe tener una hora de apertura válida y una hora de cierre posterior.' });
    }
    const horasSesion = Number(req.body.duracion_sesion_horas || 12);
    if (!Number.isFinite(horasSesion) || horasSesion < 1 || horasSesion > 168) {
      return res.status(400).json({ mensaje: 'La duración de sesión debe estar entre 1 y 168 horas.' });
    }
    await client.query('BEGIN');
    for (const clave of permitidas) {
      if (Object.prototype.hasOwnProperty.call(req.body, clave)) {
        await client.query(`INSERT INTO configuracion(clave,valor,actualizado_en) VALUES($1,$2,CURRENT_TIMESTAMP) ON CONFLICT(clave) DO UPDATE SET valor=EXCLUDED.valor,actualizado_en=CURRENT_TIMESTAMP`, [clave, texto(req.body[clave], 500)]);
      }
    }
    await client.query('COMMIT');
    horarioCache.actualizado = 0;
    await obtenerHorarioAtencion(true);
    await auditar(req, 'ACTUALIZAR', 'configuracion', 'general', { hora_apertura: apertura, hora_cierre: cierre });
    res.json({ mensaje: 'Configuración guardada correctamente.' });
  } catch (error) { if (client) await client.query('ROLLBACK').catch(() => {}); next(error); } finally { client?.release(); }
});

app.get('/api/perfil', autenticar, async (req, res) => res.json(repararObjeto(req.usuario)));
app.get('/api/perfil/sesiones', autenticar, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT id,ip,agente,creado_en,expira_en,(id=$2) AS actual
      FROM sesiones WHERE usuario_id=$1 AND expira_en>CURRENT_TIMESTAMP
      ORDER BY creado_en DESC
    `, [req.usuario.id, req.usuario.sesion_id]);
    res.json(repararObjeto(rows));
  } catch (error) { next(error); }
});
app.delete('/api/perfil/sesiones/:id', autenticar, async (req, res, next) => {
  try {
    const id = entero(req.params.id);
    if (!id) return res.status(400).json({ mensaje: 'La sesión no es válida.' });
    if (id === Number(req.usuario.sesion_id)) return res.status(400).json({ mensaje: 'Utiliza el botón Cerrar sesión para finalizar la sesión actual.' });
    const resultado = await pool.query('DELETE FROM sesiones WHERE id=$1 AND usuario_id=$2', [id,req.usuario.id]);
    if (!resultado.rowCount) return res.status(404).json({ mensaje: 'Sesión no encontrada.' });
    await auditar(req, 'CERRAR', 'sesiones', id);
    res.json({ mensaje: 'Sesión remota cerrada correctamente.' });
  } catch (error) { next(error); }
});
app.delete('/api/perfil/sesiones', autenticar, async (req, res, next) => {
  try {
    const resultado = await pool.query('DELETE FROM sesiones WHERE usuario_id=$1 AND id<>$2', [req.usuario.id,req.usuario.sesion_id]);
    await auditar(req, 'CERRAR_OTRAS', 'sesiones', req.usuario.id, { sesiones_cerradas: resultado.rowCount });
    res.json({ mensaje: `${resultado.rowCount} sesión(es) adicional(es) fueron cerradas.` });
  } catch (error) { next(error); }
});

app.put('/api/perfil', autenticar, async (req, res, next) => {
  try {
    const nombres = texto(req.body.nombres, 60);
    const apellidos = texto(req.body.apellidos, 60);
    const telefono = texto(req.body.telefono, 20) || null;
    const cargo = texto(req.body.cargo, 80) || null;
    if (nombres.length < 2 || apellidos.length < 2) return res.status(400).json({ mensaje: 'El nombre completo es obligatorio.' });
    if (telefono && !telefonoValido(telefono)) return res.status(400).json({ mensaje: 'El teléfono no es válido.' });
    const { rows } = await pool.query(`UPDATE usuarios SET nombres=$1,apellidos=$2,telefono=$3,cargo=$4,actualizado_en=CURRENT_TIMESTAMP WHERE id=$5 RETURNING id,nombres,apellidos,email,telefono,rol,cargo,avatar`, [nombres,apellidos,telefono,cargo,req.usuario.id]);
    await auditar(req, 'ACTUALIZAR', 'perfil', req.usuario.id);
    res.json(repararObjeto({ mensaje: 'Perfil actualizado correctamente.', usuario: rows[0] }));
  } catch (error) { next(error); }
});
app.put('/api/perfil/password', autenticar, async (req, res, next) => {
  try {
    const actual = String(req.body.actual || '');
    const nueva = String(req.body.nueva || '');
    if (!passwordSegura(nueva)) return res.status(400).json({ mensaje: 'La nueva contraseña debe tener al menos 10 caracteres, mayúscula, minúscula, número y símbolo.' });
    const { rows } = await pool.query('SELECT password_salt,password_hash FROM usuarios WHERE id=$1', [req.usuario.id]);
    const usuario = rows[0];
    if (!compararSeguro(hashPassword(actual, usuario.password_salt), usuario.password_hash)) return res.status(400).json({ mensaje: 'La contraseña actual no es correcta.' });
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(nueva, salt);
    await pool.query('UPDATE usuarios SET password_salt=$1,password_hash=$2,actualizado_en=CURRENT_TIMESTAMP WHERE id=$3', [salt,hash,req.usuario.id]);
    await pool.query('DELETE FROM sesiones WHERE usuario_id=$1 AND token_hash<>$2', [req.usuario.id, req.tokenHash]);
    await auditar(req, 'CAMBIAR_PASSWORD', 'usuarios', req.usuario.id);
    res.json({ mensaje: 'Contraseña actualizada correctamente. Las demás sesiones fueron cerradas.' });
  } catch (error) { next(error); }
});

// ------------------------- Reportes -------------------------
function aplicarEstiloHojaReporte(hoja, titulo, subtitulo, totalColumnas, filaEncabezado = 4) {
  const ultima = hoja.getColumn(totalColumnas).letter;
  hoja.mergeCells(`A1:${ultima}1`);
  hoja.getCell('A1').value = 'CENTRO MÉDICO VIDA PLENA';
  hoja.getCell('A1').font = { size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
  hoja.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2E5B' } };
  hoja.getCell('A1').alignment = { horizontal: 'center' };
  hoja.mergeCells(`A2:${ultima}2`);
  hoja.getCell('A2').value = titulo;
  hoja.getCell('A2').font = { size: 13, bold: true, color: { argb: 'FF087EA4' } };
  hoja.getCell('A2').alignment = { horizontal: 'center' };
  hoja.mergeCells(`A3:${ultima}3`);
  hoja.getCell('A3').value = `${subtitulo} · Generado el ${fechaHoraActualSistema()}`;
  hoja.getCell('A3').alignment = { horizontal: 'center' };
  hoja.getRow(filaEncabezado).eachCell(c => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087EA4' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  hoja.eachRow((fila, numero) => {
    if (numero <= filaEncabezado) return;
    fila.eachCell(c => {
      c.alignment = { vertical: 'middle', wrapText: true };
      c.border = { top: { style: 'thin', color: { argb: 'FFDDE7EE' } }, left: { style: 'thin', color: { argb: 'FFDDE7EE' } }, bottom: { style: 'thin', color: { argb: 'FFDDE7EE' } }, right: { style: 'thin', color: { argb: 'FFDDE7EE' } } };
    });
  });
  hoja.autoFilter = { from: `A${filaEncabezado}`, to: `${ultima}${filaEncabezado}` };
  hoja.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

function generarPdfTabla(res, { archivo, titulo, subtitulo, headers, columnas, filas, totalTexto }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${archivo}"`);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, info: { Title: titulo } });
  doc.pipe(res);
  const anchoPagina = 842;
  const anchoTabla = 786;
  const renderHeader = (inicioY = 88) => {
    doc.rect(0, 0, anchoPagina, 70).fill('#0b2e5b');
    doc.fillColor('#ffffff').fontSize(19).font('Helvetica-Bold').text('CENTRO MÉDICO VIDA PLENA', 30, 20);
    doc.fontSize(9.5).font('Helvetica').text(`${titulo} · ${fechaHoraActualSistema()}`, 30, 46);
    doc.fillColor('#102a43');
    doc.rect(28, inicioY - 6, anchoTabla, 28).fill('#087ea4');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.2);
    headers.forEach((header, i) => doc.text(header, columnas[i].x, inicioY, { width: columnas[i].w, height: 20, ellipsis: true, align: columnas[i].align || 'left' }));
    return inicioY + 28;
  };
  let y = renderHeader();
  doc.font('Helvetica').fontSize(7.1);
  filas.forEach((fila, index) => {
    if (y > 540) { doc.addPage(); y = renderHeader(); doc.font('Helvetica').fontSize(7.1); }
    if (index % 2 === 0) doc.rect(28, y - 4, anchoTabla, 23).fill('#f2f7fa');
    doc.fillColor('#183b56');
    fila.forEach((valor, i) => doc.text(String(valor ?? ''), columnas[i].x, y, { width: columnas[i].w, height: 18, ellipsis: true, align: columnas[i].align || 'left' }));
    y += 23;
  });
  doc.fillColor('#58738a').fontSize(8).text(totalTexto || `Total de registros: ${filas.length}`, 30, 568);
  if (subtitulo) doc.text(subtitulo, 270, 568, { width: 540, align: 'right' });
  doc.end();
}

app.get('/api/reportes/resumen', autenticar, async (req, res, next) => {
  try {
    const { rows } = await consultaReporte(req.query);
    const registros = repararObjeto(rows);
    const resumen = registros.reduce((acc, r) => { acc.total += 1; acc[r.estado] = (acc[r.estado] || 0) + 1; return acc; }, { total: 0 });
    res.json({ resumen, registros });
  } catch (error) { next(error); }
});

app.get('/api/reportes/medicos/resumen', autenticar, async (req, res, next) => {
  try { res.json(repararObjeto(await consultaReporteMedicos(req.query))); }
  catch (error) { next(error); }
});

app.get('/api/reportes/especialidades/resumen', autenticar, async (req, res, next) => {
  try { res.json(repararObjeto(await consultaReporteEspecialidades(req.query))); }
  catch (error) { next(error); }
});

app.get('/api/reportes/citas/excel', autenticar, async (req, res, next) => {
  try {
    const resultado = await consultaReporte(req.query);
    const rows = repararObjeto(resultado.rows);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Centro Médico Vida Plena';
    const hoja = workbook.addWorksheet('Reporte de Citas', { views: [{ state: 'frozen', ySplit: 4 }] });
    hoja.columns = [
      { key: 'codigo', width: 16 }, { key: 'paciente', width: 28 }, { key: 'especialidad', width: 22 },
      { key: 'medico', width: 28 }, { key: 'fecha_cita', width: 15 }, { key: 'hora_cita', width: 12 },
      { key: 'telefono', width: 18 }, { key: 'estado', width: 15 }, { key: 'origen', width: 12 }, { key: 'observaciones', width: 42 }
    ];
    hoja.mergeCells('A1:J1'); hoja.getCell('A1').value='CENTRO MÉDICO VIDA PLENA';
    hoja.getCell('A1').font={size:18,bold:true,color:{argb:'FFFFFFFF'}}; hoja.getCell('A1').fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF0B2E5B'}}; hoja.getCell('A1').alignment={horizontal:'center'};
    hoja.mergeCells('A2:J2'); hoja.getCell('A2').value='Reporte administrativo de citas médicas'; hoja.getCell('A2').font={size:13,bold:true,color:{argb:'FF087EA4'}}; hoja.getCell('A2').alignment={horizontal:'center'};
    hoja.mergeCells('A3:J3'); hoja.getCell('A3').value=`Generado el ${fechaHoraActualSistema()}`; hoja.getCell('A3').alignment={horizontal:'center'};
    ['Código','Paciente','Especialidad','Médico','Fecha','Hora','Teléfono','Estado','Origen','Observaciones'].forEach((v,i)=>hoja.getCell(4,i+1).value=v);
    hoja.getRow(4).eachCell(c=>{c.font={bold:true,color:{argb:'FFFFFFFF'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF087EA4'}};c.alignment={horizontal:'center'};});
    rows.forEach(r=>hoja.addRow(r));
    hoja.eachRow((fila,n)=>{if(n<5)return;fila.eachCell(c=>{c.alignment={vertical:'middle',wrapText:true};c.border={top:{style:'thin',color:{argb:'FFDDE7EE'}},left:{style:'thin',color:{argb:'FFDDE7EE'}},bottom:{style:'thin',color:{argb:'FFDDE7EE'}},right:{style:'thin',color:{argb:'FFDDE7EE'}}};});});
    hoja.autoFilter={from:'A4',to:'J4'}; hoja.pageSetup={orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
    const archivo=`reporte-citas-${fechaActualSistema()}.xlsx`;
    res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition',`attachment; filename="${archivo}"`);
    await workbook.xlsx.write(res); res.end();
  } catch (error) { next(error); }
});

app.get('/api/reportes/citas/pdf', autenticar, async (req, res, next) => {
  try {
    const resultado = await consultaReporte(req.query);
    const rows = repararObjeto(resultado.rows);
    const archivo=`reporte-citas-${fechaActualSistema()}.pdf`;
    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition',`attachment; filename="${archivo}"`);
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, info: { Title: 'Reporte de Citas Médicas' } });
    doc.pipe(res);
    doc.rect(0,0,842,72).fill('#0b2e5b');
    doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold').text('CENTRO MÉDICO VIDA PLENA',32,22);
    doc.fontSize(10).font('Helvetica').text(`Reporte de citas médicas · ${fechaHoraActualSistema()}`,32,48);
    doc.fillColor('#102a43');
    const columnas=[32,104,230,345,470,550,610,690];
    const anchos=[66,120,109,119,74,54,74,115];
    const headers=['Código','Paciente','Especialidad','Médico','Fecha','Hora','Estado','Teléfono'];
    let y=92;
    doc.rect(30,y-6,782,24).fill('#087ea4');
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8);
    headers.forEach((h,i)=>doc.text(h,columnas[i],y, {width:anchos[i],ellipsis:true}));
    y+=24; doc.font('Helvetica').fontSize(7.5);
    rows.forEach((r,index)=>{
      if(y>545){doc.addPage();y=40;doc.rect(30,y-6,782,24).fill('#087ea4');doc.fillColor('#fff').font('Helvetica-Bold');headers.forEach((h,i)=>doc.text(h,columnas[i],y,{width:anchos[i]}));y+=24;doc.font('Helvetica');}
      if(index%2===0) doc.rect(30,y-5,782,22).fill('#f2f7fa');
      doc.fillColor('#183b56');
      const valores=[r.codigo,r.paciente,r.especialidad,r.medico,r.fecha_cita,r.hora_cita,r.estado,r.telefono];
      valores.forEach((v,i)=>doc.text(String(v||''),columnas[i],y,{width:anchos[i],height:18,ellipsis:true}));
      y+=22;
    });
    doc.fillColor('#58738a').fontSize(8).text(`Total de registros: ${rows.length}`,32,570);
    doc.end();
  } catch (error) { next(error); }
});

app.get('/api/reportes/medicos/excel', autenticar, async (req, res, next) => {
  try {
    const data = await consultaReporteMedicos(req.query);
    const workbook = new ExcelJS.Workbook(); workbook.creator = 'Centro Médico Vida Plena';
    const hoja = workbook.addWorksheet('Rendimiento médico', { views: [{ state: 'frozen', ySplit: 4 }] });
    hoja.columns = [
      { header:'Código', key:'codigo', width:14 }, { header:'Médico', key:'medico', width:27 }, { header:'Especialidad', key:'especialidad', width:23 },
      { header:'Estado', key:'estado', width:13 }, { header:'Total', key:'total_citas', width:10 }, { header:'Solicitadas', key:'solicitadas', width:13 },
      { header:'Programadas', key:'programadas', width:14 }, { header:'Confirmadas', key:'confirmadas', width:14 }, { header:'Atendidas', key:'atendidas', width:12 },
      { header:'Canceladas', key:'canceladas', width:13 }, { header:'Cancelación %', key:'tasa_cancelacion', width:15 },
      { header:'Prom./semana', key:'promedio_semana', width:15 }, { header:'Prom./mes', key:'promedio_mes', width:13 }
    ];
    hoja.getRow(4).values = hoja.columns.map(col => col.header);
    data.registros.forEach(row => hoja.addRow(row));
    aplicarEstiloHojaReporte(hoja, 'Reporte de rendimiento y carga médica', `Rango: ${data.rango.desde} al ${data.rango.hasta}`, hoja.columns.length);
    const archivo = `reporte-medicos-${fechaActualSistema()}.xlsx`;
    res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition',`attachment; filename="${archivo}"`);
    await workbook.xlsx.write(res); res.end();
  } catch (error) { next(error); }
});

app.get('/api/reportes/medicos/pdf', autenticar, async (req, res, next) => {
  try {
    const data = await consultaReporteMedicos(req.query);
    const columns = [
      {x:30,w:112},{x:145,w:86},{x:234,w:42},{x:279,w:34,align:'center'},{x:316,w:34,align:'center'},{x:353,w:34,align:'center'},
      {x:390,w:34,align:'center'},{x:427,w:34,align:'center'},{x:464,w:34,align:'center'},{x:501,w:48,align:'center'},
      {x:552,w:48,align:'center'},{x:603,w:48,align:'center'},{x:654,w:60,align:'center'},{x:717,w:91}
    ];
    generarPdfTabla(res, {
      archivo:`reporte-medicos-${fechaActualSistema()}.pdf`, titulo:'Reporte de rendimiento médico',
      subtitulo:`Rango: ${data.rango.desde} al ${data.rango.hasta}`,
      headers:['Médico','Especialidad','Est.','Total','Sol.','Prog.','Conf.','Atend.','Canc.','Canc. %','Prom./sem.','Prom./mes','Código','Observación'],
      columnas:columns,
      filas:data.registros.map(r => [r.medico,r.especialidad,r.estado,r.total_citas,r.solicitadas,r.programadas,r.confirmadas,r.atendidas,r.canceladas,`${r.tasa_cancelacion}%`,r.promedio_semana,r.promedio_mes,r.codigo,r.total_citas===0?'Sin actividad':'Con actividad']),
      totalTexto:`Médicos: ${data.resumen.total_medicos} · Citas: ${data.resumen.total_citas}`
    });
  } catch (error) { next(error); }
});

app.get('/api/reportes/especialidades/excel', autenticar, async (req, res, next) => {
  try {
    const data = await consultaReporteEspecialidades(req.query);
    const workbook = new ExcelJS.Workbook(); workbook.creator = 'Centro Médico Vida Plena';
    const hoja = workbook.addWorksheet('Demanda especialidades', { views: [{ state: 'frozen', ySplit: 4 }] });
    hoja.columns = [
      { header:'Especialidad', key:'especialidad', width:25 }, { header:'Estado', key:'estado', width:13 }, { header:'Médicos activos', key:'medicos_activos', width:17 },
      { header:'Total médicos', key:'total_medicos', width:15 }, { header:'Total citas', key:'total_citas', width:13 }, { header:'Solicitadas', key:'solicitadas', width:13 },
      { header:'Programadas', key:'programadas', width:14 }, { header:'Confirmadas', key:'confirmadas', width:14 }, { header:'Atendidas', key:'atendidas', width:12 },
      { header:'Canceladas', key:'canceladas', width:13 }, { header:'Demanda %', key:'participacion_demanda', width:13 },
      { header:'Citas/médico activo', key:'citas_por_medico_activo', width:20 }, { header:'Precio RD$', key:'precio', width:14 }
    ];
    hoja.getRow(4).values = hoja.columns.map(col => col.header);
    data.registros.forEach(row => hoja.addRow(row));
    aplicarEstiloHojaReporte(hoja, 'Reporte de demanda por especialidad', `Rango: ${data.rango.desde} al ${data.rango.hasta}`, hoja.columns.length);
    hoja.getColumn('precio').numFmt = 'RD$ #,##0.00';
    const archivo = `reporte-especialidades-${fechaActualSistema()}.xlsx`;
    res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition',`attachment; filename="${archivo}"`);
    await workbook.xlsx.write(res); res.end();
  } catch (error) { next(error); }
});

app.get('/api/reportes/especialidades/pdf', autenticar, async (req, res, next) => {
  try {
    const data = await consultaReporteEspecialidades(req.query);
    const columns = [
      {x:30,w:112},{x:145,w:44},{x:192,w:38,align:'center'},{x:233,w:38,align:'center'},{x:274,w:38,align:'center'},
      {x:315,w:34,align:'center'},{x:352,w:34,align:'center'},{x:389,w:34,align:'center'},{x:426,w:34,align:'center'},
      {x:463,w:34,align:'center'},{x:500,w:48,align:'center'},{x:551,w:55,align:'center'},{x:609,w:60,align:'center'},{x:672,w:136}
    ];
    generarPdfTabla(res, {
      archivo:`reporte-especialidades-${fechaActualSistema()}.pdf`, titulo:'Reporte de demanda por especialidad',
      subtitulo:`Rango: ${data.rango.desde} al ${data.rango.hasta}`,
      headers:['Especialidad','Estado','Méd. act.','Méd. total','Citas','Sol.','Prog.','Conf.','At.','Canc.','Demanda %','Citas/méd.','Precio','Lectura administrativa'],
      columnas:columns,
      filas:data.registros.map(r => [r.especialidad,r.estado,r.medicos_activos,r.total_medicos,r.total_citas,r.solicitadas,r.programadas,r.confirmadas,r.atendidas,r.canceladas,`${r.participacion_demanda}%`,r.citas_por_medico_activo,`RD$ ${Number(r.precio).toLocaleString('es-DO')}`,r.medicos_activos===0&&r.total_citas>0?'Sin médico activo':r.citas_por_medico_activo>=5?'Alta carga por médico':'Capacidad estable']),
      totalTexto:`Especialidades: ${data.resumen.total_especialidades} · Citas: ${data.resumen.total_citas}`
    });
  } catch (error) { next(error); }
});

// ------------------------- Archivos y páginas -------------------------
app.use('/api', (req, res) => res.status(404).json({ mensaje: 'La ruta solicitada no existe.' }));
app.use(express.static(FRONTEND_DIR));
app.get('/login', (req, res) => res.sendFile(path.join(FRONTEND_DIR, 'login.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(FRONTEND_DIR, 'admin.html')));
app.get('*', (req, res) => res.sendFile(path.join(FRONTEND_DIR, 'index.html')));

app.use((error, req, res, next) => {
  console.error(error);
  if (error.code === '23505') {
    if (['uq_cita_medico_horario','uq_cita_medico_horario_activa'].includes(error.constraint)) return res.status(409).json({ mensaje: 'El médico ya tiene una cita en esa fecha y hora.' });
    return res.status(409).json({ mensaje: 'Ya existe un registro con esos datos únicos.' });
  }
  if (error.code === '23503') return res.status(400).json({ mensaje: 'El registro está relacionado con otros datos y no puede eliminarse.' });
  if (error.code === '23514') return res.status(400).json({ mensaje: 'Uno de los valores no cumple las reglas definidas para este registro.' });
  if (error.status) {
    if (error.status === 429 && error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
    return res.status(error.status).json({ mensaje: error.message });
  }
  res.status(500).json({ mensaje: 'Ocurrió un error interno en el servidor.' });
});

async function iniciarServidor() {
  try {
    await pool.query('SELECT 1');
    await pool.query("DELETE FROM sesiones WHERE expira_en <= CURRENT_TIMESTAMP");
    await pool.query("DELETE FROM intentos_login WHERE actualizado_en < CURRENT_TIMESTAMP - INTERVAL '2 days'");
    await obtenerHorarioAtencion(true);
    if (String(process.env.RUN_ENCODING_MIGRATION || 'false').toLowerCase() === 'true') {
      await repararCodificacionExistente();
      console.log('Migración opcional de codificación UTF-8 completada.');
    }
    app.listen(PORT, () => console.log(`Vida Plena V8 disponible en http://localhost:${PORT}`));
  } catch (error) {
    console.error('No fue posible iniciar Vida Plena porque PostgreSQL no está preparado:', error.message);
    await pool.end().catch(() => {});
    process.exitCode = 1;
  }
}

iniciarServidor();
