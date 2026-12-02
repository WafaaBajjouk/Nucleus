// Start a packaged release in an empty folder and check that it really works.
// Usage: node scripts/smoke.mjs project/dist/nucleus-<version>.tar
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const artifact = path.resolve(process.argv[2]);
const folder = mkdtempSync(path.join(os.tmpdir(), 'nucleus-smoke-'));
const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

let server;
try {
  execFileSync('tar', ['-xf', artifact, '-C', folder]);
  const root = path.join(folder, readdirSync(folder)[0], 'project');
  const expected = {
    version: JSON.parse(readFileSync(path.join(root, 'package.json'))).version,
    revision: JSON.parse(readFileSync(path.join(root, 'release.json'))).revision,
  };
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  const get = (url) =>
    fetch(base + url, { signal: AbortSignal.timeout(5000) });
  const started = Date.now();
  for (;;) {
    try {
      await get('/health');
      break;
    } catch {
      if (server.exitCode !== null || Date.now() - started > 10000)
        throw new Error('The release did not start.');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const checks = {
    'process health': async () =>
      (await (await get('/health')).json()).status === 'ok',
    'release identity': async () => {
      const actual = await (await get('/version')).json();
      return (
        actual.version === expected.version &&
        actual.revision === expected.revision
      );
    },
    'user path: dashboard opens': async () =>
      (await (await get('/')).text()).includes('id="instance-list"'),
    'user path: four demo projects': async () =>
      (await (await get('/api/projects')).json()).length === 4,
    'user path: instance list answers': async () => {
      const response = await get('/api/instances');
      return response.ok && Array.isArray(await response.json());
    },
  };
  for (const [name, check] of Object.entries(checks)) {
    const passed = await check().catch(() => false);
    console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`);
    if (!passed) process.exitCode = 1;
  }
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  if (server && server.exitCode === null) {
    const ended = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await ended;
  }
  rmSync(folder, { recursive: true, force: true });
}
