#!/usr/bin/env node
// Starts a throwaway copy of the stack (own project name, empty database, port 8090),
// runs the end-to-end suites against it, then removes it. Your real stack is not touched.
//   pnpm test:e2e            run everything
//   pnpm test:e2e academic   run suites whose file name contains "academic"
//   KEEP=1 pnpm test:e2e     leave the test stack running afterwards
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, APP_PORT: '8090', POSTGRES_PORT: '5433', SEED_SAMPLE_DATA: 'true', ALLOW_SAMPLE_DATA_IN_PRODUCTION: 'true', SEED_ADMIN_PASSWORD: 'Admin@12345', COOKIE_SECURE: 'false', RATE_LIMIT_PER_MINUTE: '20000' };
const compose = ['compose', '-p', 'puspokoli-e2e', '-f', 'infra/docker-compose.yml', '--env-file', '.env'];
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32', ...opts });

console.log('Starting throwaway test stack on http://localhost:8090 ...');
run('docker', [...compose, 'down', '-v'], { stdio: 'ignore' });
const up = run('docker', [...compose, 'up', '-d', '--build', '--wait']);
if (up.status !== 0) {
  console.error('Could not start the test stack.');
  process.exit(up.status ?? 1);
}

const tests = run('node', ['apps/api/test/e2e/run.js', ...process.argv.slice(2)], {
  env: { ...env, E2E_BASE_URL: 'http://localhost:8090', NODE_PATH: path.join(root, 'apps/api/node_modules') },
});

if (!process.env.KEEP) {
  console.log('Removing test stack ...');
  run('docker', [...compose, 'down', '-v', '--rmi', 'local'], { stdio: 'ignore' });
}
process.exit(tests.status ?? 1);
