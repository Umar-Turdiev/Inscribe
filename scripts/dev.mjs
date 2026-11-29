import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export function usesLocalSources(config) {
  const url = config.match(/functionUrl\s*:\s*['"]([^'"]+)['"]/)?.[1];
  return !!url && /^http:\/\/(?:127\.0\.0\.1|localhost):8080\/?$/.test(url) && /localTenantId\s*:/.test(config);
}
function listening() {
  return new Promise(resolve => {
    const socket = net.connect({ host: '127.0.0.1', port: 8080 });
    const done = value => { socket.destroy(); resolve(value); };
    socket.once('connect', () => done(true)); socket.once('error', () => done(false)); socket.setTimeout(500, () => done(false));
  });
}
export async function startDev(args = process.argv.slice(2)) {
  const children = new Set();
  let stopping = false;
  const run = (script, extra = []) => {
    const child = spawn(process.execPath, [script, ...extra], { cwd: root, stdio: 'inherit' });
    children.add(child); child.once('exit', () => children.delete(child)); return child;
  };
  const stop = () => { stopping = true; for (const child of children) child.kill('SIGTERM'); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const config = await readFile(new URL('../src/environments/environment.ts', import.meta.url), 'utf8').catch(() => '');
  if (usesLocalSources(config) && !await listening()) {
    try {
      const build = run('functions/retrieval/node_modules/typescript/bin/tsc', ['-p', 'functions/retrieval/tsconfig.build.json']);
      await new Promise((resolve, reject) => { build.once('error', reject); build.once('exit', code => code === 0 ? resolve() : reject(new Error('Source service build failed.'))); });
      if (stopping) return;
      const backend = run('functions/retrieval/dev/local.cjs');
      backend.once('error', () => console.error('Could not start local sources; file-free builds remain available.'));
    } catch { console.error('Local sources could not start. Install the functions/retrieval dependencies; file-free builds remain available.'); }
  }
  if (stopping) return;
  const frontend = run('node_modules/@angular/cli/bin/ng.js', ['serve', ...args]);
  frontend.once('error', () => { stop(); process.exitCode = 1; });
  frontend.once('exit', code => { stop(); process.exitCode = code ?? 0; });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await startDev();
