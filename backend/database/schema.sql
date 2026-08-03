-- ============================================================
SET client_encoding TO 'UTF8';

-- CENTRO MÉDICO VIDA PLENA — ESQUEMA COMPLETO V6
-- Base de datos sugerida: clinica_vida_plena
-- Credenciales iniciales del panel:
-- Correo: admin@vidaplena.do
-- Contraseña: Admin123*
-- ============================================================

CREATE TABLE IF NOT EXISTS especialidades (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(80) NOT NULL UNIQUE,
    descripcion VARCHAR(260),
    precio NUMERIC(10,2) NOT NULL DEFAULT 0,
    duracion_minutos INTEGER NOT NULL DEFAULT 30 CHECK (duracion_minutos BETWEEN 10 AND 240),
    estado VARCHAR(15) NOT NULL DEFAULT 'Activa' CHECK (estado IN ('Activa', 'Inactiva')),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Compatibilidad con instalaciones creadas con la versión anterior.
ALTER TABLE especialidades ADD COLUMN IF NOT EXISTS precio NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE especialidades ADD COLUMN IF NOT EXISTS duracion_minutos INTEGER NOT NULL DEFAULT 30;
ALTER TABLE especialidades ADD COLUMN IF NOT EXISTS estado VARCHAR(15) NOT NULL DEFAULT 'Activa';
ALTER TABLE especialidades ADD COLUMN IF NOT EXISTS creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE especialidades ADD COLUMN IF NOT EXISTS actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE especialidades ALTER COLUMN descripcion TYPE VARCHAR(260);

CREATE TABLE IF NOT EXISTS pacientes (
    id SERIAL PRIMARY KEY,
    documento VARCHAR(25) UNIQUE,
    nombres VARCHAR(60) NOT NULL,
    apellidos VARCHAR(60) NOT NULL,
    fecha_nacimiento DATE,
    sexo VARCHAR(20) DEFAULT 'No especificado',
    telefono VARCHAR(20) NOT NULL,
    email VARCHAR(120),
    direccion VARCHAR(220),
    seguro VARCHAR(100),
    estado VARCHAR(15) NOT NULL DEFAULT 'Activo' CHECK (estado IN ('Activo', 'Inactivo')),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS medicos (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(20) NOT NULL UNIQUE,
    nombres VARCHAR(60) NOT NULL,
    apellidos VARCHAR(60) NOT NULL,
    especialidad_id INTEGER NOT NULL REFERENCES especialidades(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    exequatur VARCHAR(40) UNIQUE,
    telefono VARCHAR(20),
    email VARCHAR(120),
    horario VARCHAR(180) DEFAULT 'Lunes a viernes, 8:00 a. m. - 5:00 p. m.',
    estado VARCHAR(15) NOT NULL DEFAULT 'Activo' CHECK (estado IN ('Activo', 'Inactivo')),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS usuarios (
    id SERIAL PRIMARY KEY,
    nombres VARCHAR(60) NOT NULL,
    apellidos VARCHAR(60) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    telefono VARCHAR(20),
    rol VARCHAR(30) NOT NULL DEFAULT 'Administrador',
    cargo VARCHAR(80) DEFAULT 'Administrador del sistema',
    avatar VARCHAR(220),
    password_salt VARCHAR(64) NOT NULL,
    password_hash VARCHAR(180) NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'Activo' CHECK (estado IN ('Activo', 'Inactivo')),
    ultimo_acceso TIMESTAMP,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_rol_check;
UPDATE usuarios SET rol='Recepcionista' WHERE rol NOT IN ('Administrador', 'Recepcionista');
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('Administrador', 'Recepcionista'));
ALTER TABLE usuarios ALTER COLUMN avatar DROP DEFAULT;
UPDATE usuarios SET avatar = NULL WHERE avatar IS NOT NULL;

CREATE TABLE IF NOT EXISTS sesiones (
    id SERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    ip VARCHAR(80),
    agente VARCHAR(300),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_en TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS citas (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(20) NOT NULL UNIQUE,
    paciente VARCHAR(125) NOT NULL,
    paciente_id INTEGER REFERENCES pacientes(id) ON UPDATE CASCADE ON DELETE SET NULL,
    especialidad_id INTEGER NOT NULL REFERENCES especialidades(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    medico VARCHAR(125) NOT NULL,
    medico_id INTEGER REFERENCES medicos(id) ON UPDATE CASCADE ON DELETE SET NULL,
    fecha_cita DATE NOT NULL,
    hora_cita TIME NOT NULL,
    telefono VARCHAR(20) NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'Programada'
        CHECK (estado IN ('Solicitada', 'Programada', 'Confirmada', 'Atendida', 'Cancelada')),
    observaciones VARCHAR(500),
    origen VARCHAR(20) NOT NULL DEFAULT 'Panel' CHECK (origen IN ('Web', 'Panel')),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE citas ALTER COLUMN codigo TYPE VARCHAR(20);
ALTER TABLE citas ALTER COLUMN paciente TYPE VARCHAR(125);
ALTER TABLE citas ALTER COLUMN medico TYPE VARCHAR(125);
ALTER TABLE citas ADD COLUMN IF NOT EXISTS paciente_id INTEGER REFERENCES pacientes(id) ON UPDATE CASCADE ON DELETE SET NULL;
ALTER TABLE citas ADD COLUMN IF NOT EXISTS medico_id INTEGER REFERENCES medicos(id) ON UPDATE CASCADE ON DELETE SET NULL;
ALTER TABLE citas ADD COLUMN IF NOT EXISTS origen VARCHAR(20) NOT NULL DEFAULT 'Panel';
ALTER TABLE citas ADD COLUMN IF NOT EXISTS archivada BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE citas ADD COLUMN IF NOT EXISTS archivada_en TIMESTAMP;
ALTER TABLE citas ADD COLUMN IF NOT EXISTS archivada_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE citas ALTER COLUMN observaciones TYPE VARCHAR(500);
ALTER TABLE citas DROP CONSTRAINT IF EXISTS citas_estado_check;
ALTER TABLE citas ADD CONSTRAINT citas_estado_check
  CHECK (estado IN ('Solicitada', 'Programada', 'Confirmada', 'Atendida', 'Cancelada'));
ALTER TABLE citas DROP CONSTRAINT IF EXISTS citas_origen_check;
ALTER TABLE citas ADD CONSTRAINT citas_origen_check CHECK (origen IN ('Web', 'Panel'));

-- Evita cruces de horario únicamente entre citas activas y permite reutilizar
-- un horario cuando una cita fue cancelada.
ALTER TABLE citas DROP CONSTRAINT IF EXISTS uq_cita_medico_horario;
DROP INDEX IF EXISTS uq_cita_medico_horario_activa;
CREATE UNIQUE INDEX uq_cita_medico_horario_activa
ON citas(medico_id, fecha_cita, hora_cita)
WHERE medico_id IS NOT NULL AND estado <> 'Cancelada' AND archivada = FALSE;

CREATE TABLE IF NOT EXISTS notificaciones (
    id SERIAL PRIMARY KEY,
    usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    titulo VARCHAR(120) NOT NULL,
    mensaje VARCHAR(320) NOT NULL,
    tipo VARCHAR(20) NOT NULL DEFAULT 'info' CHECK (tipo IN ('info', 'success', 'warning', 'danger')),
    enlace VARCHAR(120),
    leida BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS configuracion (
    clave VARCHAR(80) PRIMARY KEY,
    valor TEXT,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE IF NOT EXISTS mensajes_contacto (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    correo VARCHAR(120) NOT NULL,
    asunto VARCHAR(160) NOT NULL,
    mensaje TEXT NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'Nuevo' CHECK (estado IN ('Nuevo','Leído','Respondido','Archivado')),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auditoria (
    id BIGSERIAL PRIMARY KEY,
    usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    accion VARCHAR(40) NOT NULL,
    entidad VARCHAR(50) NOT NULL,
    entidad_id VARCHAR(60),
    detalle JSONB,
    ip VARCHAR(80),
    agente VARCHAR(300),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS intentos_login (
    clave_hash VARCHAR(64) PRIMARY KEY,
    intentos INTEGER NOT NULL DEFAULT 0,
    bloqueado_hasta TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO especialidades (nombre, descripcion, precio, duracion_minutos) VALUES
('Cardiología', 'Evaluación y seguimiento del sistema cardiovascular.', 2000, 45),
('Medicina General', 'Consulta inicial, prevención y seguimiento integral.', 1200, 30),
('Odontología', 'Evaluación y cuidado preventivo de la salud bucal.', 1000, 45),
('Pediatría', 'Atención médica para niños y adolescentes.', 1500, 30),
('Laboratorio Clínico', 'Toma de muestras y apoyo diagnóstico.', 600, 20),
('Ginecología', 'Prevención y seguimiento de la salud femenina.', 1700, 40),
('Telemedicina', 'Orientación y seguimiento médico a distancia.', 900, 30)
ON CONFLICT (nombre) DO UPDATE SET
  descripcion = EXCLUDED.descripcion,
  precio = EXCLUDED.precio,
  duracion_minutos = EXCLUDED.duracion_minutos;

INSERT INTO pacientes (documento, nombres, apellidos, fecha_nacimiento, sexo, telefono, email, direccion, seguro)
VALUES
('001-0000001-1', 'María', 'Rodríguez', '1992-04-12', 'Femenino', '(809) 555-0101', 'maria@example.com', 'Santo Domingo', 'SENASA'),
('001-0000002-2', 'Carlos', 'Martínez', '1984-09-21', 'Masculino', '(809) 555-0102', 'carlos@example.com', 'Santo Domingo Este', 'Humano'),
('001-0000003-3', 'Ana', 'López', '2015-01-08', 'Femenino', '(809) 555-0103', 'familia.lopez@example.com', 'Distrito Nacional', 'Universal')
ON CONFLICT (documento) DO NOTHING;

-- Pacientes adicionales para poblar citas y reportes de demostración.
INSERT INTO pacientes (documento, nombres, apellidos, fecha_nacimiento, sexo, telefono, email, direccion, seguro)
VALUES
('001-0000004-4', 'Laura', 'Méndez', '1990-06-18', 'Femenino', '(809) 555-0104', 'laura.mendez@example.com', 'Santo Domingo', 'SENASA'),
('001-0000005-5', 'Pedro', 'Ramírez', '1978-11-03', 'Masculino', '(809) 555-0105', 'pedro.ramirez@example.com', 'Santo Domingo Norte', 'Humano'),
('001-0000006-6', 'Elena', 'García', '1987-02-27', 'Femenino', '(809) 555-0106', 'elena.garcia@example.com', 'Distrito Nacional', 'Universal'),
('001-0000007-7', 'José', 'Castillo', '1995-08-14', 'Masculino', '(809) 555-0107', 'jose.castillo@example.com', 'Santo Domingo Este', 'Mapfre'),
('001-0000008-8', 'Daniela', 'Reyes', '1993-12-09', 'Femenino', '(809) 555-0108', 'daniela.reyes@example.com', 'Los Alcarrizos', 'SENASA'),
('001-0000009-9', 'Andrés', 'Peña', '1981-05-24', 'Masculino', '(809) 555-0109', 'andres.pena@example.com', 'Distrito Nacional', 'ARS Palic'),
('001-0000010-0', 'Claudia', 'Santos', '1998-03-30', 'Femenino', '(809) 555-0110', 'claudia.santos@example.com', 'Santo Domingo Oeste', 'Humano'),
('001-0000011-1', 'Miguel', 'Herrera', '1972-07-11', 'Masculino', '(809) 555-0111', 'miguel.herrera@example.com', 'Santo Domingo', 'Universal'),
('001-0000012-2', 'Rosa', 'Núñez', '1989-10-19', 'Femenino', '(809) 555-0112', 'rosa.nunez@example.com', 'Boca Chica', 'SENASA'),
('001-0000013-3', 'Samuel', 'Ortiz', '2012-04-06', 'Masculino', '(809) 555-0113', 'familia.ortiz@example.com', 'Santo Domingo Este', 'Humano'),
('001-0000014-4', 'Valentina', 'Cruz', '1996-01-22', 'Femenino', '(809) 555-0114', 'valentina.cruz@example.com', 'Distrito Nacional', 'Mapfre'),
('001-0000015-5', 'Fernando', 'Díaz', '1985-09-16', 'Masculino', '(809) 555-0115', 'fernando.diaz@example.com', 'Santo Domingo Norte', 'ARS Palic')
ON CONFLICT (documento) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  fecha_nacimiento=EXCLUDED.fecha_nacimiento,
  sexo=EXCLUDED.sexo,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  direccion=EXCLUDED.direccion,
  seguro=EXCLUDED.seguro,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-001', 'Laura', 'Gómez', id, 'EXQ-10001', '(809) 555-0201', 'laura.gomez@vidaplena.do', 'Lunes a viernes, 8:00 a. m. - 3:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Medicina General'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-006', 'Andrés', 'Castillo', id, 'EXQ-10006', '(809) 555-0206', 'andres.castillo@vidaplena.do', 'Lunes a viernes, 9:00 a. m. - 5:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Medicina General'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-007', 'Natalia', 'Peña', id, 'EXQ-10007', '(809) 555-0207', 'natalia.pena@vidaplena.do', 'Martes a sábado, 8:00 a. m. - 4:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Medicina General'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-002', 'Javier', 'Núñez', id, 'EXQ-10002', '(809) 555-0202', 'javier.nunez@vidaplena.do', 'Lunes, miércoles y viernes, 9:00 a. m. - 5:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Cardiología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-008', 'Ricardo', 'Santos', id, 'EXQ-10008', '(809) 555-0208', 'ricardo.santos@vidaplena.do', 'Martes y jueves, 8:00 a. m. - 6:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Cardiología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-009', 'Elena', 'Vargas', id, 'EXQ-10009', '(809) 555-0209', 'elena.vargas@vidaplena.do', 'Lunes a viernes, 7:00 a. m. - 1:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Cardiología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-003', 'Sofía', 'Herrera', id, 'EXQ-10003', '(809) 555-0203', 'sofia.herrera@vidaplena.do', 'Martes a sábado, 8:00 a. m. - 2:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Pediatría'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-010', 'Camila', 'Reyes', id, 'EXQ-10010', '(809) 555-0210', 'camila.reyes@vidaplena.do', 'Lunes a viernes, 10:00 a. m. - 6:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Pediatría'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-011', 'Miguel', 'De la Cruz', id, 'EXQ-10011', '(809) 555-0211', 'miguel.delacruz@vidaplena.do', 'Lunes, miércoles y sábado, 8:00 a. m. - 4:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Pediatría'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-004', 'Claudia', 'Díaz', id, 'EXQ-10004', '(809) 555-0204', 'claudia.diaz@vidaplena.do', 'Lunes a viernes, 10:00 a. m. - 6:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Odontología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-012', 'Roberto', 'Méndez', id, 'EXQ-10012', '(809) 555-0212', 'roberto.mendez@vidaplena.do', 'Martes a sábado, 8:00 a. m. - 3:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Odontología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-013', 'Valeria', 'Jiménez', id, 'EXQ-10013', '(809) 555-0213', 'valeria.jimenez@vidaplena.do', 'Lunes, miércoles y viernes, 7:00 a. m. - 2:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Odontología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-005', 'Marta', 'López', id, 'EXQ-10005', '(809) 555-0205', 'marta.lopez@vidaplena.do', 'Lunes a jueves, 8:00 a. m. - 4:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Ginecología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-014', 'Gabriela', 'Ortiz', id, 'EXQ-10014', '(809) 555-0214', 'gabriela.ortiz@vidaplena.do', 'Martes a sábado, 9:00 a. m. - 5:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Ginecología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-015', 'Patricia', 'Ramírez', id, 'EXQ-10015', '(809) 555-0215', 'patricia.ramirez@vidaplena.do', 'Lunes, miércoles y viernes, 8:00 a. m. - 6:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Ginecología'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-016', 'Daniel', 'Paredes', id, 'EXQ-10016', '(809) 555-0216', 'daniel.paredes@vidaplena.do', 'Lunes a viernes, 7:00 a. m. - 3:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Laboratorio Clínico'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-017', 'Lucía', 'Fernández', id, 'EXQ-10017', '(809) 555-0217', 'lucia.fernandez@vidaplena.do', 'Martes a sábado, 8:00 a. m. - 4:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Laboratorio Clínico'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-018', 'Samuel', 'Rosario', id, 'EXQ-10018', '(809) 555-0218', 'samuel.rosario@vidaplena.do', 'Lunes a viernes, 11:00 a. m. - 7:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Laboratorio Clínico'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-019', 'Adriana', 'Cabrera', id, 'EXQ-10019', '(809) 555-0219', 'adriana.cabrera@vidaplena.do', 'Lunes a viernes, 8:00 a. m. - 4:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Telemedicina'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-020', 'José', 'Peralta', id, 'EXQ-10020', '(809) 555-0220', 'jose.peralta@vidaplena.do', 'Martes a sábado, 10:00 a. m. - 6:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Telemedicina'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;

INSERT INTO medicos (codigo, nombres, apellidos, especialidad_id, exequatur, telefono, email, horario, estado)
SELECT 'MED-021', 'Carolina', 'Bautista', id, 'EXQ-10021', '(809) 555-0221', 'carolina.bautista@vidaplena.do', 'Lunes, miércoles y viernes, 9:00 a. m. - 7:00 p. m.', 'Activo'
FROM especialidades WHERE nombre='Telemedicina'
ON CONFLICT (codigo) DO UPDATE SET
  nombres=EXCLUDED.nombres,
  apellidos=EXCLUDED.apellidos,
  especialidad_id=EXCLUDED.especialidad_id,
  exequatur=EXCLUDED.exequatur,
  telefono=EXCLUDED.telefono,
  email=EXCLUDED.email,
  horario=EXCLUDED.horario,
  actualizado_en=CURRENT_TIMESTAMP;
-- Hash Scrypt de la contraseña inicial Admin123*.
INSERT INTO usuarios (
  nombres, apellidos, email, telefono, rol, cargo, password_salt, password_hash
) VALUES (
  'Kevin Alexander', 'Pichardo', 'admin@vidaplena.do', '(809) 555-0145', 'Administrador',
  'Administrador general',
  'ecd4998c92ea4da6c4f0395bb824ce06',
  'b08af6352dfa42a0f71daefc0b3aab92f364d1c7166c8d29d5ddfa39dc769610fbd510b744ad6c01ce8e2ba069e350fb1dfcd1d977dce17fec3325fff828b938'
) ON CONFLICT (email) DO NOTHING;

INSERT INTO configuracion (clave, valor) VALUES
('nombre_centro', 'Centro Médico Vida Plena'),
('telefono', '+1 (809) 555-0145'),
('correo', 'contacto@clinicavidaplena.do'),
('direccion', 'Av. Salud No. 24, Santo Domingo, República Dominicana'),
('horario', 'Lunes a sábado, 7:00 a. m. - 7:00 p. m.'),
('duracion_sesion_horas', '12'),
('notificar_citas_web', 'true'),
('hora_apertura', '07:00'),
('hora_cierre', '19:00'),
('migracion_utf8_completada', 'true')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-001', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Laura Gómez', m.id, CURRENT_DATE + 1, '09:00', p.telefono, 'Confirmada', 'Consulta de seguimiento general.', 'Panel'
FROM pacientes p, especialidades e, medicos m
WHERE p.documento='001-0000001-1' AND e.nombre='Medicina General' AND m.codigo='MED-001'
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-002', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. Javier Núñez', m.id, CURRENT_DATE + 2, '11:30', p.telefono, 'Programada', 'Evaluación cardiovascular preventiva.', 'Panel'
FROM pacientes p, especialidades e, medicos m
WHERE p.documento='001-0000002-2' AND e.nombre='Cardiología' AND m.codigo='MED-002'
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-003', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Sofía Herrera', m.id, CURRENT_DATE - 1, '15:00', p.telefono, 'Atendida', 'Control pediátrico rutinario.', 'Panel'
FROM pacientes p, especialidades e, medicos m
WHERE p.documento='001-0000003-3' AND e.nombre='Pediatría' AND m.codigo='MED-003'
ON CONFLICT (codigo) DO NOTHING;



-- Quince citas de demostración con fechas y estados variados.
-- Se insertan una sola vez gracias al código único de cada cita.
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-101', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. Andrés Castillo', m.id, CURRENT_DATE + 3, '08:30', p.telefono, 'Solicitada', 'Consulta general solicitada desde recepción.', 'Web'
FROM pacientes p JOIN medicos m ON m.codigo='MED-006' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000004-4'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-102', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. Ricardo Santos', m.id, CURRENT_DATE + 5, '10:00', p.telefono, 'Programada', 'Evaluación cardiovascular preventiva.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-008' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000005-5'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-103', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Camila Reyes', m.id, CURRENT_DATE + 4, '12:00', p.telefono, 'Confirmada', 'Control pediátrico y revisión de crecimiento.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-010' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000006-6'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-104', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. Roberto Méndez', m.id, CURRENT_DATE + 7, '09:30', p.telefono, 'Programada', 'Evaluación odontológica y limpieza preventiva.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-012' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000007-7'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-105', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Gabriela Ortiz', m.id, CURRENT_DATE + 8, '11:00', p.telefono, 'Solicitada', 'Consulta preventiva de ginecología.', 'Web'
FROM pacientes p JOIN medicos m ON m.codigo='MED-014' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000008-8'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-106', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. Daniel Paredes', m.id, CURRENT_DATE + 2, '07:30', p.telefono, 'Confirmada', 'Toma de muestra para analítica general.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-016' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000009-9'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-107', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Adriana Cabrera', m.id, CURRENT_DATE + 1, '13:00', p.telefono, 'Programada', 'Seguimiento médico mediante videollamada.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-019' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000010-0'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-108', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Natalia Peña', m.id, CURRENT_DATE - 4, '14:30', p.telefono, 'Atendida', 'Consulta general completada satisfactoriamente.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-007' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000011-1'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-109', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Elena Vargas', m.id, CURRENT_DATE + 12, '08:00', p.telefono, 'Solicitada', 'Control de presión y valoración cardiológica.', 'Web'
FROM pacientes p JOIN medicos m ON m.codigo='MED-009' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000012-2'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-110', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. Miguel De la Cruz', m.id, CURRENT_DATE - 3, '10:30', p.telefono, 'Atendida', 'Control pediátrico realizado.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-011' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000013-3'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-111', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Valeria Jiménez', m.id, CURRENT_DATE - 5, '12:30', p.telefono, 'Atendida', 'Limpieza dental y orientación preventiva.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-013' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000014-4'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-112', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Patricia Ramírez', m.id, CURRENT_DATE - 2, '15:30', p.telefono, 'Cancelada', 'Consulta cancelada por la paciente.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-015' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000008-8'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-113', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Lucía Fernández', m.id, CURRENT_DATE - 6, '16:00', p.telefono, 'Cancelada', 'Toma de muestra reprogramada por el paciente.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-017' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000015-5'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-114', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dr. José Peralta', m.id, CURRENT_DATE + 14, '16:30', p.telefono, 'Confirmada', 'Seguimiento de resultados por telemedicina.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-020' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000012-2'
ON CONFLICT DO NOTHING;
INSERT INTO citas (codigo, paciente, paciente_id, especialidad_id, medico, medico_id, fecha_cita, hora_cita, telefono, estado, observaciones, origen)
SELECT 'CIT-115', p.nombres || ' ' || p.apellidos, p.id, e.id, 'Dra. Laura Gómez', m.id, CURRENT_DATE - 1, '17:00', p.telefono, 'Cancelada', 'Consulta general cancelada antes de la atención.', 'Panel'
FROM pacientes p JOIN medicos m ON m.codigo='MED-001' JOIN especialidades e ON e.id=m.especialidad_id WHERE p.documento='001-0000005-5'
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_citas_especialidad ON citas(especialidad_id);
CREATE INDEX IF NOT EXISTS idx_citas_medico ON citas(medico_id);
CREATE INDEX IF NOT EXISTS idx_citas_paciente_id ON citas(paciente_id);
CREATE INDEX IF NOT EXISTS idx_citas_estado ON citas(estado);
CREATE INDEX IF NOT EXISTS idx_citas_fecha ON citas(fecha_cita);
CREATE INDEX IF NOT EXISTS idx_pacientes_nombre ON pacientes(nombres, apellidos);
CREATE INDEX IF NOT EXISTS idx_medicos_especialidad ON medicos(especialidad_id);
CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario ON notificaciones(usuario_id, leida, creado_en);
CREATE INDEX IF NOT EXISTS idx_sesiones_token ON sesiones(token_hash);
CREATE INDEX IF NOT EXISTS idx_citas_archivada ON citas(archivada, fecha_cita);
CREATE INDEX IF NOT EXISTS idx_mensajes_contacto_estado ON mensajes_contacto(estado, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_usuario_fecha ON auditoria(usuario_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_entidad ON auditoria(entidad, entidad_id);
CREATE INDEX IF NOT EXISTS idx_intentos_login_bloqueo ON intentos_login(bloqueado_hasta);


-- ============================================================
-- CORRECCIÓN SEGURA DE TEXTOS IMPORTADOS CON CODIFICACIÓN DOBLE
-- Corrige casos como "LÃ³pez" o "GinecologÃ­a" sin alterar textos válidos.
-- ============================================================
CREATE OR REPLACE FUNCTION reparar_texto_utf8(valor TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    IF valor IS NULL OR valor !~ '[ÃÂ]' THEN
        RETURN valor;
    END IF;
    BEGIN
        RETURN convert_from(convert_to(valor, 'LATIN1'), 'UTF8');
    EXCEPTION WHEN OTHERS THEN
        RETURN valor;
    END;
END;
$$;


-- Fusiona especialidades repetidas por mayúsculas, espacios o codificación antigua.
-- Conserva el registro de menor ID y reasigna médicos y citas antes de borrar duplicados.
DO $$
DECLARE
    grupo RECORD;
    duplicado RECORD;
BEGIN
    FOR grupo IN
        SELECT TRANSLATE(LOWER(BTRIM(reparar_texto_utf8(nombre))), 'áéíóúüñ', 'aeiouun') AS clave, MIN(id) AS conservar_id
        FROM especialidades
        GROUP BY TRANSLATE(LOWER(BTRIM(reparar_texto_utf8(nombre))), 'áéíóúüñ', 'aeiouun')
        HAVING COUNT(*) > 1
    LOOP
        FOR duplicado IN
            SELECT id FROM especialidades
            WHERE TRANSLATE(LOWER(BTRIM(reparar_texto_utf8(nombre))), 'áéíóúüñ', 'aeiouun') = grupo.clave
              AND id <> grupo.conservar_id
        LOOP
            UPDATE medicos SET especialidad_id = grupo.conservar_id WHERE especialidad_id = duplicado.id;
            UPDATE citas SET especialidad_id = grupo.conservar_id WHERE especialidad_id = duplicado.id;
            DELETE FROM especialidades WHERE id = duplicado.id;
        END LOOP;
    END LOOP;
END;
$$;

UPDATE especialidades
SET nombre = reparar_texto_utf8(nombre),
    descripcion = reparar_texto_utf8(descripcion)
WHERE nombre ~ '[ÃÂ]' OR descripcion ~ '[ÃÂ]';

-- Normaliza los nombres oficiales después de fusionar variantes equivalentes.
UPDATE especialidades
SET nombre = CASE TRANSLATE(LOWER(BTRIM(nombre)), 'áéíóúüñ', 'aeiouun')
    WHEN 'cardiologia' THEN 'Cardiología'
    WHEN 'medicina general' THEN 'Medicina General'
    WHEN 'odontologia' THEN 'Odontología'
    WHEN 'pediatria' THEN 'Pediatría'
    WHEN 'laboratorio clinico' THEN 'Laboratorio Clínico'
    WHEN 'ginecologia' THEN 'Ginecología'
    WHEN 'telemedicina' THEN 'Telemedicina'
    ELSE BTRIM(nombre)
END;

DROP INDEX IF EXISTS uq_especialidades_nombre_normalizado;
CREATE UNIQUE INDEX uq_especialidades_nombre_normalizado
ON especialidades (TRANSLATE(LOWER(BTRIM(nombre)), 'áéíóúüñ', 'aeiouun'));

UPDATE pacientes
SET nombres = reparar_texto_utf8(nombres),
    apellidos = reparar_texto_utf8(apellidos),
    direccion = reparar_texto_utf8(direccion),
    seguro = reparar_texto_utf8(seguro)
WHERE nombres ~ '[ÃÂ]' OR apellidos ~ '[ÃÂ]' OR direccion ~ '[ÃÂ]' OR seguro ~ '[ÃÂ]';

UPDATE medicos
SET nombres = reparar_texto_utf8(nombres),
    apellidos = reparar_texto_utf8(apellidos),
    horario = reparar_texto_utf8(horario)
WHERE nombres ~ '[ÃÂ]' OR apellidos ~ '[ÃÂ]' OR horario ~ '[ÃÂ]';

UPDATE usuarios
SET nombres = reparar_texto_utf8(nombres),
    apellidos = reparar_texto_utf8(apellidos),
    cargo = reparar_texto_utf8(cargo)
WHERE nombres ~ '[ÃÂ]' OR apellidos ~ '[ÃÂ]' OR cargo ~ '[ÃÂ]';

UPDATE citas
SET paciente = reparar_texto_utf8(paciente),
    medico = reparar_texto_utf8(medico),
    observaciones = reparar_texto_utf8(observaciones)
WHERE paciente ~ '[ÃÂ]' OR medico ~ '[ÃÂ]' OR observaciones ~ '[ÃÂ]';

UPDATE notificaciones
SET titulo = reparar_texto_utf8(titulo),
    mensaje = reparar_texto_utf8(mensaje)
WHERE titulo ~ '[ÃÂ]' OR mensaje ~ '[ÃÂ]';

UPDATE configuracion
SET valor = reparar_texto_utf8(valor)
WHERE valor ~ '[ÃÂ]';

UPDATE mensajes_contacto
SET nombre = reparar_texto_utf8(nombre),
    asunto = reparar_texto_utf8(asunto),
    mensaje = reparar_texto_utf8(mensaje)
WHERE nombre ~ '[ÃÂ]' OR asunto ~ '[ÃÂ]' OR mensaje ~ '[ÃÂ]';

