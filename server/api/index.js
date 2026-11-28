/**
 * Vercel serverless entry point: the same Express app as `npm start`, without
 * app.listen() or the 30-minute timer (the missing-check-out sweep also runs
 * whenever attendance is loaded, so nothing is lost).
 *
 * First-run bootstrap: if the database has no tables yet, the first request
 * creates the schema and demo data. It never runs against a database that
 * already has a `users` table, so existing data is never reset.
 * Set AUTO_SETUP=false to turn this off.
 *
 * Schema check: a database created by an older version (no `audit_chain_head`
 * table) is rebuilt only when ALLOW_SCHEMA_RESET=true. That ERASES all data,
 * so set it for one deploy, then remove it. Otherwise the API reports 503.
 */
import mysql from 'mysql2/promise';
import app from '../src/app.js';
import { env, missingConfig } from '../src/config/env.js';
import { setupDatabase } from '../scripts/setupDb.js';

const ssl = env.db.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined;
let ready = null;

const CURRENT_SCHEMA_TABLE = 'audit_chain_head'; // newest table in database/schema.sql

async function hasTable(conn, name) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
    [env.db.database, name],
  );
  return rows[0].n > 0;
}
const hasTables = (conn) => hasTable(conn, 'users');

class OutdatedSchemaError extends Error {}

async function bootstrap() {
  if (String(process.env.AUTO_SETUP || 'true') === 'false') return;
  const conn = await mysql.createConnection({
    host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, ssl,
  });
  const isCurrent = async () => (await hasTables(conn)) && hasTable(conn, CURRENT_SCHEMA_TABLE);
  try {
    if (await isCurrent()) return; // the usual case: nothing to do, no lock needed
    // Serialise concurrent cold starts so only one instance ever builds the database
    let locked = false;
    let lockSupported = true;
    try {
      const [[row]] = await conn.query("SELECT GET_LOCK('peoplesync_setup', 120) AS got");
      locked = row.got === 1;
    } catch { lockSupported = false; /* GET_LOCK unsupported: continue without it */ }
    if (lockSupported && !locked) throw new Error('Database setup is still running in another instance');
    try {
      // Re-check under the lock: another instance may have just finished
      if (!(await hasTables(conn))) {
        console.log('[bootstrap] empty database: creating schema and demo data');
        await setupDatabase();
      } else if (!(await hasTable(conn, CURRENT_SCHEMA_TABLE))) {
        if (String(process.env.ALLOW_SCHEMA_RESET) !== 'true') {
          throw new OutdatedSchemaError('The database was created by an older version of PeopleSync. Run `npm run db:setup` (erases data), or set ALLOW_SCHEMA_RESET=true for one deploy.');
        }
        console.warn('[bootstrap] outdated schema and ALLOW_SCHEMA_RESET=true: rebuilding the database');
        await setupDatabase();
      }
    } finally {
      if (locked) await conn.query("SELECT RELEASE_LOCK('peoplesync_setup')").catch(() => {});
    }
  } finally {
    await conn.end().catch(() => {});
  }
}

function sendUnavailable(res, message, extra = {}) {
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ success: false, status: 'degraded', database: 'unreachable', message, ...extra }));
}

export default async function handler(req, res) {
  if (missingConfig.length) {
    console.error(`[config] Missing required environment variables: ${missingConfig.join(', ')}`);
    return sendUnavailable(res, 'The API is not configured yet. Add the missing environment variables in Vercel and redeploy.', { missing: missingConfig });
  }
  try {
    ready ??= bootstrap();
    await ready;
  } catch (e) {
    ready = null; // retry on the next request
    console.error('[bootstrap] failed:', e.message);
    if (e instanceof OutdatedSchemaError) return sendUnavailable(res, e.message, { database: 'outdated-schema' });
    return sendUnavailable(res, 'Database not reachable yet. Check DB_HOST, DB_USER and DB_PASSWORD.');
  }
  return app(req, res);
}
