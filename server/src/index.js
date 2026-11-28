import app from './app.js';
import { env } from './config/env.js';
import { pool } from './config/db.js';
import { sweepMissingCheckouts } from './services/attendSure.js';

const server = app.listen(env.port, async () => {
  console.log(`✔ PeopleSync API running on port ${env.port} (${env.nodeEnv})`);
  try {
    await pool.query('SELECT 1');
    console.log(`✔ Connected to MySQL at ${env.db.host}:${env.db.port}/${env.db.database}`);
  } catch (e) {
    console.error('✖ Database connection failed:', e.message);
    if (env.db.password === 'CHANGE_ME') console.error('  ➜ Open server/.env and set DB_PASSWORD to your MySQL password, then restart.');
    else if (e.code === 'ER_BAD_DB_ERROR') console.error('  ➜ Database not created yet. In VS Code run "⚙ Setup database (first time only)".');
    else if (e.code === 'ER_ACCESS_DENIED_ERROR') console.error('  ➜ Wrong MySQL user/password in server/.env.');
    else if (e.code === 'ECONNREFUSED') console.error('  ➜ MySQL is not running. Start the MySQL service (Windows: Services → MySQL80 → Start).');
  }
  console.log('\n  Website: open the project in VS Code and click "Go Live" (or visit http://127.0.0.1:5500)');
});

// AttendSure: periodically flag missing check-outs
const sweep = setInterval(() => sweepMissingCheckouts(pool, { force: true }).catch((e) => console.warn('[attendsure] sweep failed', e.message)), 30 * 60 * 1000);

const shutdown = () => {
  clearInterval(sweep);
  server.close(() => pool.end().then(() => process.exit(0)));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
