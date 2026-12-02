// Recovery practice. Needs Docker. Works in a temporary copy of the last commit:
// 1. run the good version and launch a real app with data in it
// 2. switch to a broken version (a page script that does not exist)
// 3. show that /health says ok while a user check fails
// 4. go back, and check that the app and its data are still there
// Usage: node scripts/rehearse-recovery.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { runChecks, userChecks } from './user-checks.mjs';

const repository = path.resolve(import.meta.dirname, '..');
const folder = mkdtempSync(path.join(os.tmpdir(), 'nucleus-rehearsal-'));
const project = path.join(folder, 'project');
const git = (...args) =>
  execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' }).trim();
const port = await new Promise((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const base = `http://127.0.0.1:${port}`;
const seconds = (from) => ((Date.now() - from) / 1000).toFixed(1);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let server;

async function start() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: project,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      return await (await fetch(`${base}/health`)).json();
    } catch {
      await wait(100);
    }
  }
  throw new Error('Nucleus did not start.');
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  const ended = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await ended;
}
async function api(method, url, body) {
  const response = await fetch(url.startsWith('http') ? url : base + url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${url}: ${response.status}`);
  return response.json();
}

let app;
try {
  execFileSync('git', ['clone', '-q', repository, folder]);
  const good = git('rev-parse', 'HEAD');
  console.log(`good version: ${good.slice(0, 7)}`);
  await start();
  app = await api('POST', '/api/instances', { projectId: 'example:TaskNest' });
  for (let attempt = 0; attempt < 90; attempt++) {
    const item = (await api('GET', '/api/instances')).find(({ id }) => id === app.id);
    if (item.runtimeStatus === 'failed') throw new Error(item.message);
    if (item.url) {
      app.url = item.url;
      break;
    }
    await wait(1000);
  }
  await api('POST', `${app.url}/api/tasks`, { title: 'keep me' });
  if ((await runChecks(userChecks(base))).length)
    throw new Error('The good version is not good.');
  await stop();

  const page = path.join(project, 'app.js');
  writeFileSync(
    page,
    readFileSync(page, 'utf8').replace('dashboard/instances.js', 'dashboard/missing.js'),
  );
  git('-c', 'user.name=rehearsal', '-c', 'user.email=r@example.invalid', 'commit', '-qam', 'broken');
  console.log(`\nbroken version: ${git('rev-parse', '--short', 'HEAD')}`);
  const brokenAt = Date.now();
  console.log(`process health: ${(await start()).status}`);
  const failed = await runChecks(userChecks(base));
  if (!failed.length) throw new Error('The failure was NOT detected.');
  console.log(`detected after ${seconds(brokenAt)} s by: ${failed.join(', ')}`);

  console.log('\ndecision: ROLL BACK (no stored data changed format)');
  const decidedAt = Date.now();
  await stop();
  git('switch', '-q', '--detach', good);
  await start();
  const still = await runChecks({
    ...userChecks(base),
    'launched app is still up': async () =>
      (await api('GET', '/api/instances')).find(({ id }) => id === app.id)?.runtimeStatus === 'up',
    'its data is still there': async () =>
      JSON.stringify(await api('GET', `${app.url}/api/tasks`)).includes('keep me'),
  });
  if (still.length) throw new Error('Recovery is not complete.');
  console.log(`recovered in ${seconds(decidedAt)} s`);
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  if (app?.id) {
    const ready = await fetch(`${base}/health`).then(() => true, () => false);
    if (!ready) await start().catch(() => {});
    await api('DELETE', `/api/instances/${app.id}`).catch((error) => {
      console.error(`Remove ${app.id} by hand: ${error.message}`);
      process.exitCode = 1;
    });
  }
  await stop();
  rmSync(folder, { recursive: true, force: true });
}
