# Centro Médico Vida Plena — Sistema Web y Panel Administrativo

Aplicación completa para la gestión de un centro médico, desarrollada con HTML5, CSS3, JavaScript, Node.js, Express y PostgreSQL. El proyecto contiene una página pública para visitantes y un panel administrativo protegido para el personal autorizado.

## Encargados del proyecto

- Kevin Alexander Pichardo — Desarrollador del proyecto.

## Flujo de acceso

### Página pública

La página principal permite:

- Consultar información del centro.
- Conocer servicios y especialidades.
- Revisar las instalaciones y la galería.
- Solicitar una cita médica.
- Acceder al inicio de sesión administrativo.

Los visitantes **no pueden** ver pacientes, médicos, citas internas, configuración ni reportes.

### Panel administrativo

Después de iniciar sesión se habilitan:

- Dashboard con métricas obtenidas desde PostgreSQL.
- Gestión completa de citas.
- Confirmación de solicitudes enviadas desde la página pública.
- CRUD de pacientes.
- CRUD de médicos.
- CRUD de especialidades.
- Calendario mensual de citas.
- Buscador global de citas, pacientes y médicos.
- Centro de notificaciones.
- Reportes filtrados en PDF y Excel.
- Configuración institucional y de notificaciones.
- Perfil del administrador y cambio de contraseña.
- Botón para cerrar sesión.
- Botón para volver a la página principal.

## Estructura

```text
Sistema-Gestion-Citas-Medicas-Vida-Plena/
├── frontend/
│   ├── index.html             # Página pública
│   ├── login.html             # Inicio de sesión
│   ├── admin.html             # Panel administrativo
│   ├── css/
│   │   ├── style.css
│   │   ├── login.css
│   │   ├── admin.css
│   │   ├── animations.css
│   │   └── responsive.css
│   ├── js/
│   │   ├── script.js
│   │   ├── gallery.js
│   │   ├── form.js
│   │   ├── public-booking.js
│   │   ├── login.js
│   │   └── admin.js
│   └── img/
├── backend/
│   ├── database/schema.sql
│   ├── .env.example
│   ├── db.js
│   ├── package.json
│   └── server.js
├── .gitignore
└── README.md
```

## Base de datos

El esquema incluye las siguientes tablas:

- `usuarios`
- `sesiones`
- `pacientes`
- `medicos`
- `especialidades`
- `citas`
- `notificaciones`
- `configuracion`

Las sesiones también se validan contra PostgreSQL. Las rutas administrativas requieren un token activo y no se pueden utilizar desde la página pública sin iniciar sesión.

## 1. Crear la base de datos

```powershell
psql -U postgres -c "CREATE DATABASE clinica_vida_plena;"
```

## 2. Crear o actualizar las tablas

Desde la carpeta principal del proyecto:

```powershell
psql -U postgres -d clinica_vida_plena -f backend/database/schema.sql
```

El archivo `schema.sql` es compatible con la estructura anterior: agrega las nuevas tablas y columnas necesarias. Como contiene datos de prueba, se recomienda utilizarlo inicialmente en una base de datos de desarrollo.

## 3. Configurar el backend

Entra a la carpeta del backend:

```powershell
cd backend
```

Crea el archivo `.env` basándote en `.env.example`:

```env
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=clinica_vida_plena
DB_USER=postgres
DB_PASSWORD=tu_contrasena
DB_TIMEZONE=America/Santo_Domingo
DB_POOL_MAX=10
SESSION_HOURS=12
```

## 4. Instalar dependencias

```powershell
npm install
```

Las dependencias principales son Express, PostgreSQL, ExcelJS y PDFKit.

## 5. Ejecutar

```powershell
npm start
```

Para desarrollo con reinicio automático:

```powershell
npm run dev
```

Abre:

```text
http://localhost:3000
```

No abras los archivos HTML con doble clic. El sistema debe ejecutarse desde Node.js para que funcionen el login, la base de datos, la solicitud pública y los reportes.

## Acceso administrativo inicial

```text
Correo: admin@vidaplena.do
Contraseña: Admin123*
```

Por seguridad, entra a **Mi perfil → Cambiar contraseña** después de la primera ejecución.

## Rutas principales

```text
/                 Página pública
/login.html       Inicio de sesión
/admin.html       Panel administrativo protegido
```

## API pública

- `GET /api/public/especialidades`
- `GET /api/public/medicos`
- `GET /api/public/configuracion`
- `POST /api/public/citas`
- `POST /api/public/contacto`

## API de autenticación

- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/logout`

## API administrativa protegida

- Dashboard: `/api/dashboard`
- Citas: `/api/citas`
- Pacientes: `/api/pacientes`
- Médicos: `/api/medicos`
- Especialidades: `/api/especialidades`
- Buscador: `/api/buscar`
- Notificaciones: `/api/notificaciones`
- Configuración: `/api/configuracion`
- Perfil y sesiones: `/api/perfil`
- Usuarios y roles: `/api/usuarios`
- Auditoría: `/api/auditoria`
- Mensajes públicos: `/api/mensajes-contacto`
- Reportes de citas: `/api/reportes/citas/pdf` y `/api/reportes/citas/excel`
- Reportes de médicos: `/api/reportes/medicos/pdf` y `/api/reportes/medicos/excel`
- Reportes de especialidades: `/api/reportes/especialidades/pdf` y `/api/reportes/especialidades/excel`

## Seguridad incluida

- Acceso administrativo protegido.
- Contraseñas almacenadas mediante `scrypt` con salt individual.
- Tokens aleatorios; en PostgreSQL se guarda solamente el hash del token.
- Expiración automática de sesiones.
- Cierre de sesión con eliminación de la sesión activa.
- Rutas de pacientes, médicos, citas y reportes protegidas.
- Validación en frontend, backend y base de datos.
- Restricción para evitar dos citas del mismo médico a la misma hora.

## Fase de pulido y estabilización V6

Esta versión conserva la estructura y los módulos anteriores, pero incorpora una revisión completa de funcionamiento y presentación:

- Corrección automática de textos con codificación dañada, por ejemplo `López`, `Ginecología` y `Médico`.
- Tema claro y oscuro persistente en la página principal, el login y el panel administrativo.
- Login adaptado para pantallas de 1366 × 768 sin desplazamiento vertical en escritorio.
- Menú lateral más compacto; se eliminó la tarjeta promocional y se mantuvo únicamente el acceso a la página principal.
- Iconos médicos diferenciados en las tarjetas del personal clínico.
- Notificaciones con actualización automática, contador real, navegación al módulo relacionado y acciones para marcar como leídas.
- Calendario independiente de los filtros de la tabla de citas.
- Contador correcto de solicitudes pendientes en el menú.
- Buscador global disponible también en teléfonos y tabletas.
- Acceso al login conservado dentro del menú móvil para que nunca desaparezca en pantallas pequeñas.
- Validación de rangos de fechas y prevención de citas públicas en fechas pasadas.
- Selección automática de un médico realmente disponible para la fecha y hora solicitadas.
- Reutilización de horarios cuando una cita se encuentra cancelada.
- Zona horaria configurada para `America/Santo_Domingo`.
- Mejoras de accesibilidad, enfoque por teclado, mensajes de error y adaptación responsive.


### Novedades de la versión V6

- Quince citas adicionales con fechas y estados variados para probar dashboard, calendario y reportes.
- Botones independientes para editar, habilitar o deshabilitar y eliminar especialidades.
- Contraste reforzado del modo oscuro en estados, tablas, tarjetas médicas y formularios.
- Filtros de reportes con mejor separación y adaptación responsive.
- Mensajes del formulario público correctamente contenidos dentro de su tarjeta.
- Galería reorganizada sin espacios vacíos.
- Imagen de solicitud de cita sustituida por una versión de alta resolución.
- Módulo público de citas más compacto y cómodo en teléfonos y tabletas.

### Actualizar una base de datos ya creada

Ejecuta nuevamente el esquema sobre la base existente. El archivo conserva los registros y aplica las correcciones necesarias:

```sql
\c clinica_vida_plena
\i 'C:/ruta/completa/backend/database/schema.sql'
```

La corrección masiva de codificación se realiza mediante `schema.sql`. El backend solo la repetirá cuando `RUN_ENCODING_MIGRATION=true`, evitando consultas innecesarias en cada arranque.

### Variables adicionales del archivo `.env`

```env
DB_TIMEZONE=America/Santo_Domingo
DB_POOL_MAX=10
```

### Verificación de sintaxis

Desde la carpeta `backend`:

```powershell
npm run check
```

## Fase de seguridad y estabilización V4

Esta versión mantiene la estructura del proyecto y añade las mejoras finales solicitadas:

- Footer público más compacto.
- Se retiraron las credenciales iniciales visibles de la pantalla de login.
- Permisos reales por rol: `Administrador` y `Recepcionista`.
- El administrador puede crear, editar y desactivar usuarios desde el panel.
- Bloqueo temporal del login después de varios intentos fallidos.
- Gestión de sesiones activas desde **Mi perfil**, incluida la opción de cerrar otros dispositivos.
- Contraseñas nuevas con mínimo 10 caracteres, mayúscula, minúscula, número y símbolo.
- Citas canceladas y archivadas sin borrado físico, manteniendo el historial para reportes.
- Registro de auditoría para acciones administrativas importantes.
- Formulario público de contacto conectado a PostgreSQL y a las notificaciones del panel.
- Paginación real para citas, pacientes y médicos.
- Horario de apertura y cierre configurable desde el panel.
- Corrección de la advertencia de `node-postgres`: ya no se ejecutan consultas dentro del evento `connect`.
- La migración de textos UTF-8 dejó de ejecutarse en cada arranque. Solo se activa temporalmente con `RUN_ENCODING_MIGRATION=true`.
- Se eliminó el archivo JavaScript antiguo `gestion.js`, que ya no era utilizado.

### Actualizar una base existente a V4

Ejecuta nuevamente el esquema completo. Las instrucciones son idempotentes y conservan los registros existentes:

```sql
\c clinica_vida_plena
\i 'C:/ruta/completa/Sistema-Gestion-Citas-Medicas-Vida-Plena/backend/database/schema.sql'
```

Después reinicia el backend:

```powershell
cd backend
npm install
npm start
```

### Roles incluidos

- **Administrador:** acceso total, usuarios, configuración, médicos, especialidades, reportes y auditoría.
- **Recepcionista:** dashboard, citas, calendario, pacientes, consultas de médicos y especialidades, notificaciones, reportes y perfil. No puede administrar usuarios ni modificar la configuración sensible.

### Respaldo de PostgreSQL

Desde la carpeta `backend` puedes crear un respaldo manual con:

```powershell
npm run backup
```

Los archivos se guardan en `backend/backups`. También puedes ejecutar directamente:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/backup.ps1
```

Para restaurar un respaldo:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/restore.ps1 -BackupFile "C:\ruta\vida_plena_fecha.backup"
```

`pg_dump` y `pg_restore` deben estar disponibles en el `PATH` de Windows o ejecutarse desde la carpeta `bin` de PostgreSQL.


## Actualización V5

- Se cargan tres médicos de demostración por cada especialidad.
- El esquema fusiona especialidades duplicadas por mayúsculas, espacios o codificación antigua.
- Las especialidades pueden eliminarse definitivamente cuando no tienen citas asociadas; en caso contrario deben marcarse como inactivas para conservar el historial.
- El panel utiliza iconos genéricos para los usuarios, mejora el modo oscuro, la accesibilidad y los espaciados de Perfil, Reportes y Notificaciones.


## Reportes analíticos V7

El panel incluye reportes separados de citas, médicos y especialidades. Los reportes de médicos muestran carga, citas atendidas/canceladas, tasa de cancelación y promedios semanales/mensuales. Los reportes de especialidades comparan demanda, médicos activos y citas por médico. Cada vista puede exportarse a PDF o Excel.

## Pulido final V8

La versión V8 incorpora una revisión visual y estática adicional:

- Hallazgos de reportes convertidos en tarjetas ejecutivas más compactas y responsivas.
- Imagen de portada del perfil reposicionada para mantener visibles los rostros del equipo.
- Campos de búsqueda del panel con nombres accesibles.
- Versionado de recursos actualizado para evitar que el navegador conserve CSS o JavaScript anterior.
- Comando de verificación local para revisar sintaxis, archivos, referencias, IDs, rutas y datos de demostración.

Después de instalar las dependencias, ejecuta:

```powershell
npm run verify
```

La verificación estática no sustituye la prueba conectada a PostgreSQL, pero ayuda a detectar archivos faltantes, errores de sintaxis y referencias rotas antes de iniciar el sistema.

## Pulido visual V9

- Reorganización estable de los filtros y acciones del módulo de Reportes.
- Animaciones de entrada para vistas, tarjetas, tablas y elementos cargados desde la API.
- Microinteracciones en menú lateral, botones, métricas, médicos, especialidades y calendario.
- Animaciones para notificaciones, buscador, modales y mensajes emergentes.
- Compatibilidad con `prefers-reduced-motion` para respetar las preferencias de accesibilidad.
- No requiere cambios adicionales en PostgreSQL respecto a la versión V8.


## Corrección visual V10

- El módulo de Reportes recupera la composición en dos filas: filtros arriba y acciones debajo.
- Desde, Hasta y Estado conservan el mismo ancho y alineación.
- Generar vista previa, Descargar PDF y Descargar Excel forman una segunda fila uniforme.
- En dispositivos móviles, ambos grupos se apilan en una sola columna para conservar la legibilidad.
- Se mantienen todas las animaciones y microinteracciones incorporadas en la V9.
- No requiere cambios en PostgreSQL.

## Ajustes V13

- La página pública reconoce una sesión administrativa activa y muestra acceso directo al panel.
- Los iconos de las especialidades se asignan por nombre y no por posición.
- Se reforzó el contraste del modo oscuro en títulos, textos, tarjetas y controles.

## Protección reCAPTCHA del login

El acceso administrativo utiliza Google reCAPTCHA v2. La clave pública está configurada en `frontend/js/login.js` y la clave secreta se guarda exclusivamente en `backend/.env.local`, archivo ignorado por Git.

Antes de desplegar, registra `localhost` y el dominio final en la consola de Google reCAPTCHA. Nunca publiques `backend/.env.local` ni copies la clave secreta al frontend.

## Menú de accesibilidad (V16.2)

La interfaz pública, el inicio de sesión y el panel administrativo incluyen un menú flotante de accesibilidad. Las preferencias se guardan localmente en el navegador e incluyen alto contraste, resaltado de enlaces, ajuste de tamaño y espaciado del texto, modo oscuro, escala de grises, reducción de movimiento, controles grandes, fuente legible, lectura por voz y ayuda de teclado.

El panel puede abrirse con el botón universal de accesibilidad, cerrarse con `Escape` y recorrerse mediante `Tab` y `Mayús + Tab`.

### Correcciones V16.2

- Alto contraste corregido para usar el mismo estado aplicado por JavaScript y reforzado en la página pública, login y panel administrativo.
- La opción Cursor grande fue sustituida por Controles grandes, que amplía botones, campos, casillas y zonas de toque.
- La reducción de movimiento también fue alineada con el estado real guardado por el menú.
#   S i s t e m a - d e - c i t a s - m e d i c a s  
 #   S i s t e m a - d e - c i t a s - m e d i c a s  
 