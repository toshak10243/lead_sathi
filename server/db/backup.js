import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { connectionEnv, runPg } from './pg-tools.js';

const env = connectionEnv(process.env.DATABASE_URL);
const directory = path.resolve(process.env.BACKUP_DIR || path.join(process.cwd(), 'backups'));
await fs.mkdir(directory, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const finalPath = path.join(directory, `leadsathi-${stamp}.dump`);
const tempPath = `${finalPath}.partial`;
try {
  await runPg('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--file', tempPath], env);
  await fs.chmod(tempPath, 0o600);
  const size = (await fs.stat(tempPath)).size;
  if (!size) throw new Error('pg_dump produced an empty file.');
  await fs.rename(tempPath, finalPath);
  console.log(`Backup complete: ${finalPath} (${size} bytes)`);
} catch (error) {
  await fs.rm(tempPath, { force: true }).catch(() => {});
  throw error;
}
