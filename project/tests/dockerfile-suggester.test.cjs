const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { suggestDockerfile } = require('../services/dockerfile-suggester.cjs');
const { generateCompose } = require('../services/compose-generator.cjs');
const { createInstances } = require('../services/instances.cjs');

async function folder(t, files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nucleus-suggest-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(path.join(root, name), text);
  }
  return root;
}
const node = { 'package.json': '{"scripts":{"start":"node server.js"}}', 'server.js': 'app.listen(process.env.PORT || 4100)' };

test('each supported type gets a Dockerfile that passes the usual generator rules', async (t) => {
  const cases = [
    [node, 'Node.js app', 4100, 'npm start'],
    [{ 'main.py': 'from fastapi import FastAPI\napp = FastAPI()' }, 'Python FastAPI app', 8000, 'uvicorn main:app --host 0.0.0.0 --port 8000'],
    [{ 'app.py': 'web = Flask(__name__)', 'requirements.txt': 'flask==3.0.0' }, 'Python Flask app', 5000, 'flask --app app:web run --host 0.0.0.0 --port 5000'],
    [{ 'index.html': '<p>hi</p>' }, 'HTML website', 8080, 'httpd -f -p 8080 -h /site'],
  ];
  for (const [files, type, port, start] of cases) {
    const source = await folder(t, files);
    const result = await suggestDockerfile(source);
    assert.deepEqual([result.type, result.port, result.start], [type, port, start]);
    assert.match(result.dockerfile, /^FROM \S+@sha256:[a-f0-9]{64}\n/);
    assert.match(result.dockerfile, /^USER /m);
    assert.match(result.dockerfile, /rm -rf \S*\.git$/m);
    assert.equal(generateCompose(result.dockerfile, source).services.app.ports[0].target, port);
  }
});

test('locked packages, build scripts and guesses are handled and explained', async (t) => {
  const pkg = JSON.stringify({ scripts: { start: 'next start', build: 'next build' }, dependencies: { next: '1' } });
  const open = await suggestDockerfile(await folder(t, { 'package.json': pkg }));
  assert.match(open.dockerfile, /RUN npm install\n/);
  assert.match(open.dockerfile, /RUN npm run build\n/);
  assert.ok(open.reasons.some((reason) => /3000 is a guess/.test(reason)));
  const locked = await suggestDockerfile(await folder(t, { 'package.json': pkg, 'package-lock.json': '{}' }));
  assert.match(locked.dockerfile, /RUN npm ci\n/);
});

test('unsupported projects get a clear reason', async (t) => {
  const reason = async (files) => {
    const result = await suggestDockerfile(await folder(t, files));
    assert.equal(result.supported, false);
    return result.reason;
  };
  assert.match(await reason({ 'README.md': '' }), /No Node\.js app/);
  assert.match(await reason({ 'requirements.txt': 'numpy' }), /no Flask or FastAPI/);
  assert.match(await reason({ 'package.json': '{"scripts":{}}' }), /no "start" script/);
  assert.match(await reason({ 'package.json': '{' }), /could not be read/);
  assert.match(await reason({ ...node, 'yarn.lock': '' }), /Only npm/);
});

test('the port and start command cannot inject anything', async (t) => {
  const source = await folder(t, node);
  const custom = await suggestDockerfile(source, { port: 4200, start: 'node server.js --x=1' });
  assert.match(custom.dockerfile, /^CMD \["node","server\.js","--x=1"\]$/m);
  assert.match(custom.dockerfile, /^EXPOSE 4200$/m);
  for (const port of [80, 70000, 1.5, '4000', null, NaN])
    await assert.rejects(suggestDockerfile(source, { port }), { status: 400 });
  for (const start of ['', 'a\nRUN b', 'a; b', 'a && b', '$(a)', '`a`', 'a "b', 'a  b', ['a'], 'x'.repeat(201)])
    await assert.rejects(suggestDockerfile(source, { start }), { status: 400 });
});

test('links that leave the project are not read', async (t) => {
  const outside = await folder(t, { 'index.html': 'secret', 'server.js': '.listen(4999)' });
  const source = await folder(t, {});
  await fs.symlink(path.join(outside, 'index.html'), path.join(source, 'index.html'));
  assert.equal((await suggestDockerfile(source)).supported, false);
  await fs.writeFile(path.join(source, 'package.json'), JSON.stringify({ scripts: { start: 'node linked/server.js' } }));
  await fs.symlink(outside, path.join(source, 'linked'));
  assert.equal((await suggestDockerfile(source)).port, 3000);
});

async function imported(t, files) {
  const id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const base = `.nucleus/projects/${id}`;
  const entries = Object.fromEntries(Object.entries(files).map(([name, text]) => [`${base}/source/${name}`, text]));
  const root = await folder(t, {
    ...entries,
    [`${base}/project.json`]: JSON.stringify({ id: `repository:${id}`, name: 'app', owner: 'acme', url: 'https://github.com/acme/app' }),
  });
  const calls = [];
  const manager = createInstances({
    root,
    async run(args) {
      calls.push(args);
      if (args.includes('config')) return { stdout: await fs.readFile(args[args.indexOf('-f') + 1], 'utf8') };
      if (args.includes('port')) return { stdout: '127.0.0.1:45123\n' };
      return { stdout: args.includes('ps') ? '[{"ID":"0123456789ab","State":"running","Health":"healthy"}]' : '' };
    },
  });
  return { root, source: path.join(root, base, 'source'), projectId: `repository:${id}`, calls, manager };
}

test('only the approved text is launched, and the project folder is not changed', async (t) => {
  const { root, source, projectId, calls, manager } = await imported(t, node);
  const { port, start, sha256, dockerfile } = await suggestDockerfile(source);
  const before = (await fs.readdir(source)).sort();
  await assert.rejects(manager.launch(projectId), { status: 400 });
  await assert.rejects(manager.launch(projectId, undefined, { port, start, sha256: 'a'.repeat(64) }), { status: 409 });
  await assert.rejects(manager.launch(projectId, undefined, { port: port + 1, start, sha256 }), { status: 409 });
  await assert.rejects(manager.launch(projectId, undefined, { port, start: 'node evil.js', sha256 }), { status: 409 });
  assert.equal(calls.length, 0);

  const launched = await manager.launch(projectId, undefined, { port, start, sha256 });
  let item;
  for (let attempt = 0; attempt < 200 && item?.runtimeStatus !== 'up'; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    [item] = await manager.list();
  }
  assert.equal(item.runtimeStatus, 'up');
  const instance = path.join(root, '.nucleus/instances', launched.id);
  const { build } = JSON.parse(await fs.readFile(path.join(instance, 'compose.json'))).services.app;
  assert.equal(build.dockerfile_inline, dockerfile);
  assert.equal(JSON.parse(await fs.readFile(path.join(instance, 'instance.json'))).approved.sha256, sha256);
  assert.deepEqual((await fs.readdir(source)).sort(), before);
});

test('an approval never replaces the project’s own Dockerfile', async (t) => {
  const own = 'FROM scratch\nEXPOSE 3000\nHEALTHCHECK CMD ["true"]\n';
  const { root, projectId, manager } = await imported(t, { ...node, Dockerfile: own });
  const { id } = await manager.launch(projectId, undefined, { port: 4100, start: 'npm start', sha256: 'a'.repeat(64) });
  const file = path.join(root, '.nucleus/instances', id, 'compose.json');
  for (let attempt = 0; attempt < 200; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if ((await manager.list())[0].runtimeStatus === 'up') break;
  }
  assert.equal(JSON.parse(await fs.readFile(file)).services.app.build.dockerfile_inline, undefined);
});

test('a Compose file whose Dockerfile is missing gets the true reason', async (t) => {
  const compose = {
    services: { app: { build: { context: '.', dockerfile: 'Dockerfile' }, ports: [{ target: 3000 }], healthcheck: { test: ['CMD', 'true'] } } },
  };
  const { projectId, manager } = await imported(t, { 'compose.yaml': JSON.stringify(compose) });
  await manager.launch(projectId);
  let item;
  for (let attempt = 0; attempt < 200 && item?.runtimeStatus !== 'failed'; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    [item] = await manager.list();
  }
  assert.equal(item.message, 'The Compose file needs the file "Dockerfile", but it is missing.');
});

test('the page launches only what is on screen and approved', async () => {
  const nodes = {};
  const make = () => ({
    handlers: {},
    children: [],
    value: '',
    checked: false,
    addEventListener(type, handler) {
      this.handlers[type] = handler;
    },
    replaceChildren(...children) {
      this.children = children;
    },
  });
  const sent = [];
  const source = (await fs.readFile(path.join(__dirname, '../scripts/suggest.js'), 'utf8'))
    .replace(/^import .*;\n/gm, '')
    .replace('export function', 'function');
  const init = vm.runInNewContext(`${source}\ninitSuggest;`, {
    document: { querySelector: (key) => (nodes[key] ??= make()), createElement: make },
    window: { location: { search: '?project=repository%3Ax', pathname: '/' } },
    URLSearchParams,
    encodeURIComponent,
    crypto: { randomUUID: () => 'id-1' },
    fetch: async (url, options) => {
      const body = JSON.parse(options.body);
      sent.push([url, body]);
      const port = body.port ?? 3000;
      return {
        ok: true,
        json: async () => ({ supported: true, name: 'app', type: 'Node.js app', reasons: ['<b>why</b>'], port, start: body.start ?? `run ${port}`, dockerfile: 'FROM x', sha256: `hash-${port}` }),
      };
    },
  });
  await init();
  const get = (name) => nodes[`#suggest-${name}`];
  const approve = () => {
    get('approve').checked = true;
    get('approve').handlers.change();
  };
  const submit = () => get('form').handlers.submit({ preventDefault() {} });
  assert.equal(get('reasons').children[0].textContent, '<b>why</b>');
  assert.equal(get('launch').disabled, true);
  await submit();
  assert.equal(sent.length, 1);
  approve();
  assert.equal(get('launch').disabled, false);
  get('port').value = '4000';
  get('port').handlers.input();
  assert.equal(get('approve').checked, false);
  assert.equal(get('launch').disabled, true);
  await get('preview').handlers.click();
  assert.equal(get('start').value, 'run 4000');
  approve();
  await submit();
  assert.deepEqual(sent.at(-1), [
    '/api/instances',
    { projectId: 'repository:x', requestId: 'id-1', approval: { port: 4000, start: 'run 4000', sha256: 'hash-4000' } },
  ]);
  assert.equal(get('dashboard').hidden, false);
});

test('SpendBook ships without Docker files and launches only with approval', async (t) => {
  const spendbook = path.join(__dirname, '../examples/SpendBook');
  const names = await fs.readdir(spendbook);
  assert.ok(!names.some((name) => /dockerfile|compose/i.test(name)));
  const root = await folder(t, {});
  await fs.cp(spendbook, path.join(root, 'examples/SpendBook'), { recursive: true });
  const { createPublicRepositories } = require('../services/public-repositories.cjs');
  const { port, start, sha256, name } = await createPublicRepositories({ root }).suggest('example:SpendBook', {});
  assert.deepEqual([name, port, start], ['SpendBook', 3004, 'npm start']);
  const manager = createInstances({
    root,
    async run(args) {
      if (args.includes('config')) return { stdout: await fs.readFile(args[args.indexOf('-f') + 1], 'utf8') };
      return { stdout: args.includes('port') ? '127.0.0.1:45124\n' : args.includes('ps') ? '[{"State":"running","Health":"healthy"}]' : '' };
    },
  });
  await assert.rejects(manager.launch('example:SpendBook'), { status: 400 });
  await assert.rejects(manager.launch('example:SpendBook', undefined, { port, start, sha256: 'b'.repeat(64) }), { status: 409 });
  await manager.launch('example:SpendBook', undefined, { port, start, sha256 });
  for (let attempt = 0; attempt < 200; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if ((await manager.list())[0].runtimeStatus === 'up') return;
  }
  assert.fail((await manager.list())[0].message);
});
