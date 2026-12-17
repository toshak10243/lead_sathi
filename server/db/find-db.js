// Finds a PostgreSQL login that works on this computer, creates the "leadsathi" database if needed,
// and prints its DATABASE_URL. Used by "Start LeadSathi.command". Exit code 1 = no database found.
import pg from 'pg';
import fs from 'node:fs';
const DB = 'leadsathi';
const user = process.env.USER || 'postgres';
const tries = [];
const fromEnv = f => { try { const m = fs.readFileSync(f, 'utf8').match(/^DATABASE_URL=(\S+)/m); if (m) tries.push(m[1]); } catch {} };
fromEnv('.env');
fromEnv('../../nivaas/server/.env');            // Nivaas ka working login (same PostgreSQL)
const typed = process.env.PG_TRY_PASSWORD;
if (typed) for (const u of ['postgres', user]) tries.push(`postgres://${encodeURIComponent(u)}:${encodeURIComponent(typed)}@localhost:5432/postgres`);
for (const auth of [user, 'postgres', 'postgres:postgres', 'leadsathi:leadsathi'])
  tries.push(`postgres://${auth}@localhost:5432/postgres`);
async function ok(url) {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  try { await c.connect(); return c; } catch { try { await c.end(); } catch {} return null; }
}
for (const url of tries) {
  const c = await ok(url);
  if (!c) continue;
  const u = new URL(url);
  if (u.pathname !== '/' + DB) {
    const has = await c.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [DB]);
    if (!has.rowCount) { try { await c.query(`CREATE DATABASE ${DB}`); } catch { await c.end(); continue; } }
    u.pathname = '/' + DB;
  }
  await c.end();
  const t = await ok(u.toString());
  if (t) { await t.end(); console.log(u.toString()); process.exit(0); }
}
process.exit(1);
