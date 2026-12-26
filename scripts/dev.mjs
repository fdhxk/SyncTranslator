import { spawn } from 'node:child_process';
import http from 'node:http';
import { resolve } from 'node:path';

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolvePromise, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolvePromise();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for Vite dev server at ${url}`));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

const buildProc = spawn(process.execPath, [resolve('scripts/build-electron.mjs')], {
  stdio: 'inherit',
});

await new Promise((resolvePromise, reject) => {
  buildProc.on('exit', (code) => {
    if (code === 0) resolvePromise();
    else reject(new Error(`Electron build failed with exit code ${code}`));
  });
});

const devUrl = 'http://127.0.0.1:5173';
const viteProc = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', '--host', '127.0.0.1', '--port', '5173'],
  { stdio: 'inherit', shell: process.platform === 'win32' }
);

const cleanup = () => {
  if (!viteProc.killed) {
    viteProc.kill();
  }
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

try {
  await waitForServer(devUrl);
  const electronCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const electronProc = spawn(electronCmd, ['electron', '.'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
    },
  });

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
} catch (err) {
  console.error(err);
  cleanup();
  process.exit(1);
}
