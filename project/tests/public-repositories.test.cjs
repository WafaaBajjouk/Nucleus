const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  createPublicRepositories,
  parseGitHubUrl,
} = require('../services/public-repositories.cjs');

test('accepts public GitHub HTTPS repository URLs only', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/acme/task-service.git'), {
    owner: 'acme',
    name: 'task-service',
    url: 'https://github.com/acme/task-service',
    cloneUrl: 'https://github.com/acme/task-service.git',
  });
  for (const url of [
    'git@github.com:acme/task-service.git',
    'https://gitlab.com/acme/task-service',
    'http://github.com/acme/task-service',
    'https://user@github.com/acme/task-service',
    'https://github.com/acme/task-service?token=secret',
    'https://github.com/acme/task-service/tree/main',
    'https://github.com/acme/../task-service',
  ]) {
    assert.throws(() => parseGitHubUrl(url), { status: 400 });
  }
});

test('clones an imported repository into managed storage and lists it', async (t) => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'nucleus-repositories-'),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const calls = [];
  const repositories = createPublicRepositories({
    root,
    async run(executable, args, options) {
      calls.push({ executable, args, options });
      const source = args.at(-1);
      await fs.mkdir(source, { recursive: true });
      await fs.writeFile(
        path.join(source, 'package.json'),
        JSON.stringify({ version: '2.1.0', description: 'A team service' }),
      );
      await fs.writeFile(path.join(source, 'compose.yaml'), 'services: {}');
      return { stdout: '', stderr: '' };
    },
  });

  const project = await repositories.add(
    'https://github.com/acme/task-service',
  );
  assert.equal(project.id.startsWith('repository:'), true);
  assert.equal(project.name, 'task-service');
  assert.equal(project.owner, 'acme');
  assert.equal(project.source, 'github');
  assert.equal(project.version, '2.1.0');
  assert.equal(project.description, 'A team service');
  assert.equal(project.composeFile, 'compose.yaml');
  assert.equal(project.launchable, true);
  assert.match(project.directory, /^\.nucleus\/projects\/[a-f0-9-]+\/source$/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].executable, 'git');
  assert.deepEqual(calls[0].args.slice(0, 7), [
    'clone',
    '--depth',
    '1',
    '--single-branch',
    '--no-tags',
    '--no-recurse-submodules',
    '--',
  ]);
  assert.equal(calls[0].args[7], 'https://github.com/acme/task-service.git');
  assert.equal(calls[0].options.env.GIT_TERMINAL_PROMPT, '0');
  assert.deepEqual(await repositories.list(), [project]);

  await assert.rejects(
    repositories.add('https://github.com/acme/task-service'),
    { status: 409 },
  );
  assert.equal(calls.length, 1);
});

test('failed clone does not leave a partial imported project', async (t) => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'nucleus-repo-failure-'),
  );
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repositories = createPublicRepositories({
    root,
    async run() {
      throw Object.assign(Error('clone failed'), { stderr: 'not public' });
    },
  });

  await assert.rejects(
    repositories.add('https://github.com/acme/private-project'),
    { status: 502 },
  );
  assert.deepEqual(await repositories.list(), []);
});

async function workspace(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nucleus-manage-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const state = { version: '1', fail: false, used: [], events: [] };
  const repositories = createPublicRepositories({
    root,
    usedBy: async () => (options.usedBy ? options.usedBy(state) : state.used),
    activity: { record: (kind, { name }, detail) => state.events.push(detail) },
    async run(executable, args) {
      if (args.includes('rev-parse'))
        return { stdout: await fs.readFile(path.join(args[1], 'revision'), 'utf8') };
      const target = args.at(-1);
      await fs.mkdir(target, { recursive: true });
      await fs.writeFile(path.join(target, 'revision'), state.version);
      await fs.writeFile(path.join(target, 'Dockerfile'), 'FROM scratch');
      if (state.fail) throw Error('network down');
      return { stdout: '' };
    },
  });
  const project = await repositories.add('https://github.com/acme/app');
  const folder = path.join(root, path.dirname(project.directory));
  const revision = () => fs.readFile(path.join(folder, 'source/revision'), 'utf8');
  return { root, state, repositories, project, folder, revision };
}

test('update swaps in the new copy, and a failed update keeps the old one', async (t) => {
  const { state, repositories, project, folder, revision } = await workspace(t);
  assert.equal((await repositories.update(project.id)).changed, false);
  state.version = '2';
  assert.deepEqual(await repositories.update(project.id), { changed: true, before: '1', after: '2' });
  assert.equal(await revision(), '2');
  state.version = '3';
  state.fail = true;
  await assert.rejects(repositories.update(project.id), { status: 502 });
  assert.equal(await revision(), '2');
  assert.deepEqual((await fs.readdir(folder)).sort(), ['project.json', 'source']);
  assert.deepEqual(state.events, ['Imported from GitHub.', 'Updated from 1 to 2.']);
});

test('update waits for a launch, also one that begins during the download', async (t) => {
  let calls = 0;
  const { state, repositories, project, revision } = await workspace(t, {
    usedBy: () => [{ launching: ++calls === 2 }],
  });
  state.version = '2';
  await assert.rejects(repositories.update(project.id), { status: 409 });
  assert.equal(await revision(), '1');
});

test('an update that was cut off is repaired by the next update', async (t) => {
  const { state, repositories, project, folder, revision } = await workspace(t);
  await fs.rename(path.join(folder, 'source'), path.join(folder, 'previous'));
  assert.equal((await repositories.list())[0].damaged, true);
  state.fail = true;
  await assert.rejects(repositories.update(project.id));
  assert.equal(await revision(), '1');
});

test('a project with instances is kept; otherwise it and its files are removed', async (t) => {
  const { state, repositories, project, folder } = await workspace(t);
  state.used = [{ launching: false }];
  await assert.rejects(repositories.remove(project.id), { status: 409, message: /still has 1 instance\. Remove it first/ });
  state.used = [];
  await repositories.remove(project.id);
  await assert.rejects(fs.access(folder));
  await assert.rejects(repositories.remove(project.id), { status: 404 });
  await assert.rejects(repositories.remove('repository:../../..'), { status: 404 });
  await assert.rejects(repositories.update('example:TaskNest'), { status: 404 });
});

test('one damaged project does not hide the others and can be removed', async (t) => {
  const { root, repositories, project } = await workspace(t);
  const base = path.join(root, '.nucleus/projects');
  const bad = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  await fs.mkdir(path.join(base, bad));
  await fs.writeFile(path.join(base, bad, 'project.json'), '{"id"');
  await fs.mkdir(path.join(base, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')); // downloading
  const listed = await repositories.list();
  assert.deepEqual(listed.map((item) => item.id).sort(), [`repository:${bad}`, project.id].sort());
  await assert.rejects(repositories.update(`repository:${bad}`), { status: 409 });
  await repositories.remove(`repository:${bad}`);
  assert.deepEqual((await repositories.list()).map((item) => item.id), [project.id]);
});
