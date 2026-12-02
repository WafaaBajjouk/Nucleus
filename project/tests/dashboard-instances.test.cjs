const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
  return {
    children: [],
    attributes: {},
    style: {},
    textContent: '',
    append(...children) {
      this.children.push(...children);
    },
    addEventListener() {},
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
  };
}

test('overview renders running and not-up totals, distribution and real instance rows', async () => {
  const selectors = [
    '#instance-list',
    '#instance-status',
    '#instance-chart',
    '#instances-up',
    '#instances-down',
    '#instances-unknown',
    '#instances-starting',
    '#instances-total',
  ];
  const nodes = Object.fromEntries(selectors.map((key) => [key, element()]));
  const instances = [
    {
      id: 'nucleus-running',
      name: 'TaskNest',
      createdAt: '2026-10-27T10:00:00.000Z',
      runtimeStatus: 'up',
      image: 'nucleus-tasknest',
      health: 'healthy',
      metrics: { cpuPercent: 2.5, memoryUsage: '10MiB / 1GiB' },
      message: 'Application passed its health check.',
      url: 'http://127.0.0.1:45001',
    },
    {
      id: 'nucleus-stopped',
      name: 'JsonDesk',
      createdAt: '2026-10-27T10:00:00.000Z',
      runtimeStatus: 'down',
      url: null,
    },
    {
      id: 'nucleus-failed',
      name: 'UnitLab',
      createdAt: '2026-10-27T10:00:00.000Z',
      runtimeStatus: 'failed',
      url: null,
    },
    {
      id: 'nucleus-starting',
      name: 'JsonDesk',
      createdAt: '2026-10-27T10:00:00.000Z',
      runtimeStatus: 'starting',
      url: null,
    },
  ];
  const source = fs
    .readFileSync(
      path.join(__dirname, '../scripts/dashboard/instances.js'),
      'utf8',
    )
    .replace('export function', 'function');
  const init = vm.runInNewContext(source + '\ninitInstanceOverview;', {
    document: {
      querySelector: (key) => nodes[key],
      createElement: element,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { addEventListener() {} },
    fetch: async () => ({
      ok: true,
      async json() {
        return instances;
      },
    }),
    setTimeout() {},
    clearTimeout() {},
  });

  await init();

  assert.equal(nodes['#instances-up'].textContent, 1);
  assert.equal(nodes['#instances-down'].textContent, 2);
  assert.equal(nodes['#instances-unknown'].textContent, 0);
  assert.equal(nodes['#instances-starting'].textContent, 1);
  assert.equal(nodes['#instances-total'].textContent, 4);
  assert.deepEqual(
    nodes['#instance-chart'].children.map((segment) => segment.className),
    ['chart-segment up', 'chart-segment down', 'chart-segment starting'],
  );
  assert.equal(nodes['#instance-list'].children.length, 4);
  assert.equal(
    nodes['#instance-list'].children[0].children[0].className,
    'instance-dot up',
  );
  const firstDetails = nodes['#instance-list'].children[0].children[1];
  const metrics = firstDetails.children.find(
    (child) => child.className === 'instance-resource-metrics',
  );
  assert.deepEqual(
    metrics.children.map((metric) => metric.textContent),
    ['CPU 2.5%', 'Memory 10MiB / 1GiB'],
  );
  assert.ok(
    nodes['#instance-list'].children[0].children.some((child) =>
      child.children?.some(
        (detail) =>
          detail.className === 'instance-message' &&
          detail.textContent === 'Application passed its health check.',
      ),
    ),
  );
  assert.equal(
    nodes['#instance-list'].children[1].children[0].className,
    'instance-dot down',
  );
  assert.ok(
    nodes['#instance-list'].children[0].children.some(
      (child) => child.textContent === 'Open app ↗',
    ),
  );
});

test('rows offer Stop for a ready app and Start for a stopped one', async () => {
  const selectors = [
    '#instance-list',
    '#instance-status',
    '#instance-chart',
    '#instances-up',
    '#instances-down',
    '#instances-unknown',
    '#instances-starting',
    '#instances-total',
  ];
  const nodes = Object.fromEntries(selectors.map((key) => [key, element()]));
  const instances = [
    { id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready', health: 'healthy', url: null },
    { id: 'b', name: 'JsonDesk', runtimeStatus: 'down', status: 'stopped', url: null },
    { id: 'c', name: 'UnitLab', runtimeStatus: 'failed', status: 'failed', url: null },
  ];
  const source = fs
    .readFileSync(path.join(__dirname, '../scripts/dashboard/instances.js'), 'utf8')
    .replace('export function', 'function');
  const init = vm.runInNewContext(source + '\ninitInstanceOverview;', {
    document: {
      querySelector: (key) => nodes[key],
      createElement: element,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { addEventListener() {} },
    fetch: async () => ({ ok: true, json: async () => instances }),
    setTimeout() {},
    clearTimeout() {},
  });
  await init();

  const rows = nodes['#instance-list'].children;
  const control = (row) =>
    row.children.find((child) => child.className === 'instance-control');
  assert.equal(control(rows[0]).textContent, 'Stop');
  assert.equal(control(rows[1]).textContent, 'Start');
  assert.equal(control(rows[2]), undefined);
  const badge = rows[1].children.find((child) =>
    String(child.className).startsWith('instance-badge'),
  );
  assert.equal(badge.children.at(-1).textContent, 'Stopped');
});

test('a logs panel opens, shows the text safely and stays open after refresh', async () => {
  const selectors = [
    '#instance-list',
    '#instance-status',
    '#instance-chart',
    '#instances-up',
    '#instances-down',
    '#instances-unknown',
    '#instances-starting',
    '#instances-total',
  ];
  const nodes = Object.fromEntries(selectors.map((key) => [key, element()]));
  const instances = [
    { id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready', health: 'healthy', url: null },
  ];
  const clickable = () => {
    const node = element();
    node.handlers = {};
    node.addEventListener = (type, handler) => (node.handlers[type] = handler);
    return node;
  };
  let refresh;
  const source = fs
    .readFileSync(path.join(__dirname, '../scripts/dashboard/instances.js'), 'utf8')
    .replace('export function', 'function');
  const init = vm.runInNewContext(source + '\ninitInstanceOverview;', {
    document: {
      querySelector: (key) => nodes[key],
      createElement: clickable,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { addEventListener() {} },
    fetch: async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith('/logs')
          ? { id: 'a', source: 'docker', truncated: false, text: '<b>listening</b>' }
          : instances,
    }),
    setTimeout(callback) {
      refresh = callback;
    },
    clearTimeout() {},
  });
  await init();

  const row = () => nodes['#instance-list'].children[0];
  const toggle = () =>
    row().children.find((child) => child.className === 'instance-logs-toggle');
  const panel = () =>
    row().children[1].children.find((child) => child.className === 'instance-logs');
  assert.equal(toggle().textContent, 'Logs');
  await toggle().handlers.click();
  assert.equal(panel().textContent, '<b>listening</b>');
  assert.equal(toggle().textContent, 'Hide logs');
  await refresh();
  assert.equal(panel().textContent, '<b>listening</b>');
  await toggle().handlers.click();
  assert.equal(panel(), undefined);
});

test('a ready row offers Verify and shows the saved check result', async () => {
  const selectors = [
    '#instance-list',
    '#instance-status',
    '#instance-chart',
    '#instances-up',
    '#instances-down',
    '#instances-unknown',
    '#instances-starting',
    '#instances-total',
  ];
  const nodes = Object.fromEntries(selectors.map((key) => [key, element()]));
  const instances = [
    {
      id: 'a',
      name: 'TaskNest',
      runtimeStatus: 'up',
      status: 'ready',
      health: 'healthy',
      url: null,
      lastCheck: {
        passed: false,
        checkedAt: '2026-11-26T21:00:00.000Z',
        checks: [
          { name: 'Docker health', passed: true, detail: 'healthy' },
          { name: 'HTTP answer', passed: false, detail: '500 in 3 ms' },
        ],
      },
    },
    { id: 'b', name: 'JsonDesk', runtimeStatus: 'down', status: 'stopped', url: null },
  ];
  const source = fs
    .readFileSync(path.join(__dirname, '../scripts/dashboard/instances.js'), 'utf8')
    .replace('export function', 'function');
  const init = vm.runInNewContext(source + '\ninitInstanceOverview;', {
    document: {
      querySelector: (key) => nodes[key],
      createElement: element,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { addEventListener() {} },
    fetch: async () => ({ ok: true, json: async () => instances }),
    setTimeout() {},
    clearTimeout() {},
  });
  await init();
  const [ready, stopped] = nodes['#instance-list'].children;
  const find = (row, name) => row.children.find((child) => child.className === name);
  assert.equal(find(ready, 'instance-verify').textContent, 'Verify');
  assert.equal(find(stopped, 'instance-verify'), undefined);
  const check = ready.children[1].children.find((child) =>
    String(child.className).startsWith('instance-check'),
  );
  assert.equal(check.className, 'instance-check failed');
  assert.match(check.textContent, /^Check failed · ✓ Docker health: healthy · ✗ HTTP answer: 500 in 3 ms/);
});

function dashboard(instances, logsText = 'app-1  | first\napp-1  | server listening\n') {
  const selectors = [
    '#instance-list',
    '#instance-status',
    '#instance-chart',
    '#instances-up',
    '#instances-down',
    '#instances-unknown',
    '#instances-starting',
    '#instances-total',
    '#usage-cpu',
    '#usage-memory',
  ];
  const nodes = Object.fromEntries(selectors.map((key) => [key, element()]));
  const source = fs
    .readFileSync(path.join(__dirname, '../scripts/dashboard/instances.js'), 'utf8')
    .replace('export function', 'function');
  const init = vm.runInNewContext(source + '\ninitInstanceOverview;', {
    document: {
      querySelector: (key) => nodes[key],
      createElement: element,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { addEventListener() {} },
    fetch: async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith('/logs') ? { source: 'docker', text: logsText } : instances,
    }),
    setTimeout() {},
    clearTimeout() {},
  });
  return { nodes, init };
}

test('usage charts show one bar per running app, largest first, in their units', async () => {
  const { nodes, init } = dashboard([
    { id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready', url: 'http://127.0.0.1:32768', metrics: { cpuPercent: 2.5, memoryUsage: '26MiB / 1.9GiB' } },
    { id: 'b', name: 'JsonDesk', runtimeStatus: 'up', status: 'ready', url: 'http://127.0.0.1:32769', metrics: { cpuPercent: 12, memoryUsage: '1.5GiB / 1.9GiB' } },
    { id: 'c', name: 'UnitLab', runtimeStatus: 'down', status: 'stopped', url: null },
  ]);
  await init();
  const cpu = nodes['#usage-cpu'].children;
  assert.deepEqual(
    cpu.map((row) => [row.children[0].textContent, row.children[2].textContent]),
    [
      ['JsonDesk :32769', '12.0%'],
      ['TaskNest :32768', '2.5%'],
    ],
  );
  assert.equal(cpu[0].children[1].children[0].style.width, '100%');
  assert.equal(cpu[1].children[1].children[0].style.width, `${(2.5 / 12) * 100}%`);
  assert.match(cpu[0].children[3].textContent, /JsonDesk :32769 · CPU 12\.0% · Memory 1\.5GiB/);
  const memory = nodes['#usage-memory'].children;
  assert.deepEqual(
    memory.map((row) => row.children[2].textContent),
    ['1.50 GiB', '26.0 MiB'],
  );
});

test('usage charts explain when nothing runs or nothing is measured yet', async () => {
  const idle = dashboard([{ id: 'c', name: 'UnitLab', runtimeStatus: 'down', status: 'stopped', url: null }]);
  await idle.init();
  assert.equal(idle.nodes['#usage-cpu'].children[0].textContent, 'No app is running.');
  const measuring = dashboard([{ id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready', url: null, metrics: null }]);
  await measuring.init();
  assert.equal(measuring.nodes['#usage-memory'].children[0].textContent, 'Measuring resource usage…');
});

test('a running row shows its latest log line without opening the panel', async () => {
  const { nodes, init } = dashboard([
    { id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready', url: null, metrics: null },
  ]);
  await init();
  await new Promise((resolve) => setImmediate(resolve));
  const details = nodes['#instance-list'].children[0].children[1];
  const line = details.children.find((child) => child.className === 'instance-log-line');
  assert.equal(line.textContent, '› server listening');
});

test('idle apps get short bars, not full ones', async () => {
  const { nodes, init } = dashboard([
    { id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready', url: null, metrics: { cpuPercent: 0.01, memoryUsage: '12MiB / 1.9GiB' } },
  ]);
  await init();
  assert.equal(nodes['#usage-cpu'].children[0].children[1].children[0].style.width, '2%');
  assert.equal(nodes['#usage-memory'].children[0].children[1].children[0].style.width, `${(12 / 64) * 100}%`);
});

test('filters narrow the list; Remove stopped asks first and sends only what was shown', async () => {
  const make = () => {
    const node = element();
    node.handlers = {};
    node.addEventListener = (type, handler) => (node.handlers[type] = handler);
    return node;
  };
  const nodes = {};
  const instances = [
    { id: 'a', name: 'TaskNest', runtimeStatus: 'up', status: 'ready' },
    { id: 'b', name: 'JsonDesk', runtimeStatus: 'down', status: 'stopped' },
    { id: 'c', name: 'JsonDesk', runtimeStatus: 'failed', status: 'failed' },
    { id: 'd', name: 'UnitLab', runtimeStatus: 'unknown', status: 'ready' },
  ];
  const posts = [];
  let answer = false;
  let question;
  const source = fs
    .readFileSync(path.join(__dirname, '../scripts/dashboard/instances.js'), 'utf8')
    .replace('export function', 'function');
  const init = vm.runInNewContext(source + '\ninitInstanceOverview;', {
    document: {
      querySelector: (key) => (nodes[key] ??= make()),
      createElement: make,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: {
      addEventListener() {},
      confirm(text) {
        question = text;
        return answer;
      },
    },
    fetch: async (url, options = {}) => {
      if (options.method === 'POST') {
        posts.push([url, JSON.parse(options.body)]);
        return { ok: true, json: async () => ({ removed: ['b'], kept: [{ id: 'c', reason: 'It is not stopped, so it was kept.' }] }) };
      }
      return { ok: true, json: async () => (url.endsWith('/logs') ? { text: '' } : instances) };
    },
    setTimeout() {},
    clearTimeout() {},
  });
  await init();
  const count = () => nodes['#instance-list'].children.length;
  assert.equal(count(), 4);
  assert.equal(nodes['#filter-stopped'].textContent, 'Stopped (2)');
  nodes['#filter-stopped'].handlers.click();
  assert.equal(count(), 2);
  assert.equal(nodes['#filter-stopped'].attributes['aria-pressed'], 'true');
  nodes['#filter-running'].handlers.click();
  assert.equal(count(), 1);

  await nodes['#remove-stopped'].handlers.click();
  assert.match(question, /Remove 2 stopped instances and permanently delete/);
  assert.match(question, /JsonDesk × 2/);
  assert.equal(posts.length, 0);
  answer = true;
  await nodes['#remove-stopped'].handlers.click();
  assert.deepEqual(posts, [['/api/instances/cleanup', { ids: ['b', 'c'] }]]);
  assert.equal(
    nodes['#instance-status'].textContent,
    '1 removed. 1 kept: It is not stopped, so it was kept.',
  );
});

test('a launching row shows its step and Cancel instead of Remove', async () => {
  const starting = (progress) => ({ id: 'a', name: 'TaskNest', runtimeStatus: 'starting', status: 'starting', createdAt: new Date(Date.now() - 42000).toISOString(), message: 'Building…', progress });
  const read = async (progress) => {
    const { nodes, init } = dashboard([starting(progress)]);
    await init();
    const row = nodes['#instance-list'].children[0];
    const has = (name) => row.children.find((child) => String(child.className).includes(name));
    return {
      text: row.children[1].children.find((child) => child.className === 'instance-message').textContent,
      cancel: has('instance-cancel'),
      remove: has('instance-remove'),
    };
  };
  const running = await read({ step: 3, cancelling: false });
  assert.match(running.text, /^Step 3 of 4 · Building the image and waiting for the health check · 4[23] s$/);
  assert.equal(running.cancel.disabled, false);
  assert.equal(running.remove, undefined);
  const stopping = await read({ step: 3, cancelling: true });
  assert.match(stopping.text, /^Cancelling and cleaning up/);
  assert.equal(stopping.cancel.disabled, true);
});
