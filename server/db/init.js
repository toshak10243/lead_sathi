import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/db.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const files = (await fs.readdir(dir)).filter(name => /^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
if (!files.length || new Set(files.map(name => name.slice(0, 4))).size !== files.length) {
  throw new Error('Migration files must have unique four-digit versions.');
}

const client = await pool.connect();
try {
  // A session lock covers the ledger check and all migration commits across deploys.
  await client.query('SELECT pg_advisory_lock(72345190)');
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const applied = new Map((await client.query('SELECT version,checksum FROM schema_migrations')).rows
    .map(row => [row.version, row.checksum]));
  const unknown = [...applied.keys()].filter(version => !files.some(file => file.startsWith(`${version}_`)));
  if (unknown.length) throw new Error(`Database has migrations missing from this release: ${unknown.join(', ')}`);
  for (const file of files) {
    const version = file.slice(0, 4);
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(version)) {
      if (applied.get(version) !== checksum) throw new Error(`Migration ${file} changed after application.`);
      continue;
    }
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(version,checksum) VALUES ($1,$2)', [version, checksum]);
      await client.query('COMMIT');
      console.log(`Applied ${file}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
  console.log('Database migrations current.');
} finally {
  await client.query('SELECT pg_advisory_unlock(72345190)').catch(() => {});
  client.release();
  await pool.end();
}
