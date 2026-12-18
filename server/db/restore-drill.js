import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { connectionEnv, runPg } from './pg-tools.js';

const backup = process.argv[2];
if (!backup) throw new Error('Usage: npm run db:restore-drill -- /absolute/path/to/backup.dump');
const archive = path.resolve(backup);
await fs.access(archive);
const source = new URL(process.env.DATABASE_URL || '');
const target = new URL(process.env.RESTORE_DRILL_DATABASE_URL || '');
const database = url => decodeURIComponent(url.pathname.slice(1));
if (!['postgres:', 'postgresql:'].includes(target.protocol) || !database(target)) {
  throw new Error('Set RESTORE_DRILL_DATABASE_URL to a disposable, empty PostgreSQL database.');
}
if (database(source) === database(target)) {
  throw new Error('Restore target must be a different database from DATABASE_URL.');
}
const client = new pg.Client({ connectionString: target.toString() });
await client.connect();
try {
  const existing = await client.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') AND table_type='BASE TABLE'");
  if (existing.rows[0].n !== 0) throw new Error('Restore target is not empty; use a fresh disposable database.');
} finally { await client.end(); }

await runPg('pg_restore', ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl', '--dbname', database(target), archive], connectionEnv(target.toString()));
const check = new pg.Client({ connectionString: target.toString() });
await check.connect();
try {
  const result = await check.query(`SELECT
    (SELECT count(*)::int FROM businesses) AS businesses,
    (SELECT count(*)::int FROM conversations) AS conversations,
    (SELECT count(*)::int FROM messages) AS messages,
    to_regclass('public.schema_migrations') IS NOT NULL AS has_migration_ledger`);
  const migrations = result.rows[0].has_migration_ledger
    ? (await check.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n : 0;
  console.log('Restore drill passed:', { ...result.rows[0], migrations });
} finally { await check.end(); }
