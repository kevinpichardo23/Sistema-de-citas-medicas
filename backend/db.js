const { Pool } = require('pg');
require('dotenv').config();

const timezone = process.env.DB_TIMEZONE || 'America/Santo_Domingo';

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'clinica_vida_plena',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  application_name: 'vida_plena_panel',
  options: `-c client_encoding=UTF8 -c timezone=${timezone}`,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

// La codificación y la zona horaria se configuran mediante `options` en la conexión.
// Evitamos ejecutar consultas dentro del evento `connect`, patrón marcado como obsoleto por node-postgres.

pool.on('error', error => console.error('Error inesperado en PostgreSQL:', error.message));

module.exports = pool;
