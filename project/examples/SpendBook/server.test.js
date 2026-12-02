const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('./server');
const { parseExpense, summarize } = require('./expenses');

async function start(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'spendbook-'));
  const file = path.join(folder, 'data', 'expenses.json');
  const server = http.createServer(createApp({ file }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await fs.rm(folder, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (body) =>
    fetch(`${base}/api/expenses`, { method: 'POST', body: JSON.stringify(body) });
  return { base, file, send, read: async () => (await fetch(`${base}/api/expenses`)).json() };
}

test('expenses are checked and kept in cents', () => {
  assert.deepEqual(parseExpense({ label: ' Bus ', amount: '2,30', category: 'Transport' }), { label: 'Bus', cents: 230, category: 'Transport' });
  for (const bad of [null, {}, { label: 'x', amount: '-1', category: 'Food' }, { label: 'x', amount: '0', category: 'Food' }, { label: 'x', amount: '1.234', category: 'Food' }, { label: 'x', amount: '1', category: 'constructor' }])
    assert.throws(() => parseExpense(bad));
  assert.equal(summarize([{ category: 'Food', cents: 10 }, { category: 'Food', cents: 20 }]).byCategory.Food, 30);
});

test('expenses can be added, totalled, saved and deleted', async (t) => {
  const { base, file, send, read } = await start(t);
  const added = await Promise.all(['1.10', '2.20', '3.30'].map((amount) => send({ label: 'Lunch', amount, category: 'Food' })));
  assert.ok(added.every(({ status }) => status === 201));
  let state = await read();
  assert.equal(state.total, 660);
  assert.equal(JSON.parse(await fs.readFile(file)).length, 3);
  const url = `${base}/api/expenses/${state.expenses[0].id}`;
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 404);
  assert.equal((await read()).expenses.length, 2);
  assert.equal((await send({ label: 'x' })).status, 400);
});

test('the page and health answer; other files are not served', async (t) => {
  const { base } = await start(t);
  assert.match(await (await fetch(base)).text(), /SpendBook/);
  assert.equal((await fetch(`${base}/health`)).status, 200);
  assert.equal((await fetch(`${base}/server.js`)).status, 404);
});
