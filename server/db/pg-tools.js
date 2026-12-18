import { spawn } from 'node:child_process';
import path from 'node:path';

export function connectionEnv(value) {
  if (!value) throw new Error('A PostgreSQL connection URL is required.');
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.pathname.slice(1)) {
    throw new Error('Expected a PostgreSQL URL with a database name.');
  }
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(url.searchParams.has('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode') } : {}),
  };
}

export function runPg(command, args, env) {
  return new Promise((resolve, reject) => {
    const binary = process.env.PG_BIN ? path.join(process.env.PG_BIN, process.platform === 'win32' ? `${command}.exe` : command) : command;
    const child = spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let errorText = '';
    child.stderr.on('data', chunk => { errorText += chunk.toString().slice(0, 4000); });
    child.stdout.resume();
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}: ${errorText.trim()}`)));
  });
}
