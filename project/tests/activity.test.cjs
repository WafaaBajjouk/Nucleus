const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createActivity } = require('../services/activity.cjs');

function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nucleus-activity-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const app = { id: 'nucleus-1', name: 'TaskNest' };

test('activity is kept after a restart, newest first, and skips damaged lines', async (t) => {
  const root = folder(t);
  const activity = createActivity({ root });
  assert.deepEqual(await activity.list(), []);
  activity.record('launched', app);
  await activity.record('ready', app, 'Started.');
  fs.appendFileSync(path.join(root, '.nucleus/activity.jsonl'), '{"broken\nnull\n');
  const events = await createActivity({ root }).list();
  assert.deepEqual(events.map(({ kind, name, detail }) => [kind, name, detail]), [
    ['ready', 'TaskNest', 'Started.'],
    ['launched', 'TaskNest', ''],
  ]);
});

test('activity stays bounded and keeps the newest events', async (t) => {
  const activity = createActivity({ root: folder(t), keep: 3 });
  for (let index = 1; index <= 7; index++)
    await activity.record('checked', app, index);
  assert.deepEqual((await activity.list()).map(({ detail }) => detail), ['7', '6', '5', '4']);
  assert.equal((await activity.list(2)).length, 2);
});

test('a history that cannot be written never makes an action fail', async (t) => {
  const root = folder(t);
  fs.writeFileSync(path.join(root, '.nucleus'), 'not a folder');
  t.mock.method(console, 'error', () => {});
  await createActivity({ root }).record('ready', app);
});

test('the dashboard shows activity as text and can show more', async () => {
  const make = () => ({
    children: [],
    handlers: {},
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute() {},
    addEventListener(type, handler) {
      this.handlers[type] = handler;
    },
  });
  const nodes = {};
  let events = [];
  const source = fs
    .readFileSync(path.join(__dirname, '../scripts/dashboard/activity.js'), 'utf8')
    .replace('export function', 'function');
  const init = vm.runInNewContext(`${source}\ninitActivity;`, {
    document: {
      querySelector: (key) => (nodes[key] ??= make()),
      createElement: make,
    },
    window: { addEventListener() {} },
    fetch: async () => ({ ok: true, json: async () => events }),
    setTimeout() {},
    clearTimeout() {},
  });
  await init();
  assert.equal(nodes['#activity-status'].textContent, 'Nothing has happened yet.');
  events = Array.from({ length: 12 }, () => ({ at: '2026-12-02T09:00:00Z', kind: 'failed', name: '<b>x</b>', detail: 'why' }));
  await init();
  assert.equal(nodes['#activity-list'].children.length, 10);
  const [title, detail] = nodes['#activity-list'].children[0].children[1].children;
  assert.equal(title.textContent, '<b>x</b> · Problem');
  assert.equal(detail.textContent, 'why');
  await nodes['#activity-more'].handlers.click();
  assert.equal(nodes['#activity-list'].children.length, 12);
  assert.equal(nodes['#activity-more'].hidden, true);
});
