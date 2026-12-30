'use strict';

/**
 * Postgres connection pool (Neon / RDS / local).
 *
 * Neon hands you a connection string like
 *   postgresql://user:pass@ep-cool-name-12345.us-east-2.aws.neon.tech/neondb?sslmode=require
 *
 * Set it as DATABASE_URL. When it's absent the app falls back to the JSON-file
 * store, so `npm start` still works with no database at all.
 */

const { Pool, types } = require('pg');

// Keep DATE columns as 'YYYY-MM-DD' strings — every template and validator in
// this app speaks ISO date strings, and JS Date objects drag timezones in.
types.setTypeParser(1082, (value) => value); // date

const CONNECTION_STRING = process.env.DATABASE_URL || '';
const ENABLED = Boolean(CONNECTION_STRING);

function sslFor(connectionString) {
  const override = String(process.env.PGSSL || '').toLowerCase();
  if (override === 'disable' || override === 'false') return false;
  if (override === 'require' || override === 'true') return { rejectUnauthorized: false };
  // Local/dev databases usually have no TLS; managed ones require it.
  let host = '';
  try {
    host = new URL(connectionString).hostname;
  } catch {
    host = '';
  }
  const local = !host || host === 'localhost' || host === '127.0.0.1' || host === '::1';
  return local ? false : { rejectUnauthorized: false };
}

let pool = null;

function getPool() {
  if (!ENABLED) throw new Error('DATABASE_URL is not set');
  if (!pool) {
    pool = new Pool({
      connectionString: CONNECTION_STRING,
      ssl: sslFor(CONNECTION_STRING),
      max: Number(process.env.PGPOOL_MAX || 5), // Neon free tier is small
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      application_name: 'cedar-ridge-medical-center'
    });
    pool.on('error', (err) => console.error('[db] idle client error', err.message));
  }
  return pool;
}

const query = (text, params) => getPool().query(text, params);

/** Run a set of statements in one transaction. */
async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    try {
      await client.query('rollback');
    } catch {
      /* connection already gone */
    }
    throw err;
  } finally {
    client.release();
  }
}

/** Fail fast with a useful message instead of a stack trace on first request. */
async function init() {
  try {
    const { rows } = await query('select current_database() as db, version() as version');
    return rows[0];
  } catch (err) {
    const hint =
      err.code === '42P01'
        ? 'The schema is missing — run "npm run db:init".'
        : err.code === '3D000'
          ? 'That database does not exist yet.'
          : 'Check DATABASE_URL, that the host is reachable, and that SSL settings match.';
    const wrapped = new Error(`Cannot reach the database: ${err.message}. ${hint}`);
    wrapped.cause = err;
    throw wrapped;
  }
}

/** True when the tables this app needs have been created. */
async function schemaReady() {
  const { rows } = await query("select to_regclass('public.patients') as patients");
  return Boolean(rows[0].patients);
}

async function close() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { ENABLED, CONNECTION_STRING, query, tx, init, schemaReady, close, getPool };
