/**
 * Vercel serverless entry point: the same Express app as `npm start`, without
 * app.listen() or the 30-minute timer (the missing-check-out sweep also runs
 * whenever attendance is loaded, so nothing is lost).
 *
 * First-run bootstrap: if the database has no tables yet, the first request
 * creates the schema and demo data. It never runs against a database that
 * already has a `users` table, so existing data is never reset.
 * Set AUTO_SETUP=false to turn this off.
 */
import mysql from 'mysql2/promise';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { setupDatabase } from '../scripts/setupDb.js';

const ssl = env.db.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined;
let ready = null;

async function hasTables(conn) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
    [env.db.database, 'users'],
  );
  return rows[0].n > 0;
}

async function bootstrap() {
  if (String(process.env.AUTO_SETUP || 'true') === 'false') return;
  const conn = await mysql.createConnection({
    host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, ssl,
  });
  try {
    if (await hasTables(conn)) return;
    // Serialise concurrent cold starts so only one instance seeds the database
    let locked = false;
    try {
      const [[row]] = await conn.query("SELECT GET_LOCK('peoplesync_setup', 120) AS got");
      locked = row.got === 1;
    } catch { /* GET_LOCK unsupported: continue without it */ }
    try {
      if (await hasTables(conn)) return;
      console.log('[bootstrap] empty database: creating schema and demo data');
      await setupDatabase();
    } finally {
      if (locked) await conn.query("SELECT RELEASE_LOCK('peoplesync_setup')").catch(() => {});
    }
  } finally {
    await conn.end().catch(() => {});
  }
}

export default async function handler(req, res) {
  try {
    ready ??= bootstrap();
    await ready;
  } catch (e) {
    ready = null; // retry on the next request
    console.error('[bootstrap] failed:', e.message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, status: 'degraded', database: 'unreachable', message: 'Database not reachable yet' }));
    return;
  }
  return app(req, res);
}
