const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { categories, parseExpense, summarize } = require('./expenses');

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

function createApp({ file = path.join(__dirname, 'data', 'expenses.json') } = {}) {
  let queue = Promise.resolve();

  async function load() {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  // Changes are saved one at a time, so two of them cannot overwrite each other.
  function change(edit) {
    const result = queue.then(async () => {
      const expenses = await load();
      const value = edit(expenses);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(`${file}.tmp`, JSON.stringify(expenses));
      await fs.rename(`${file}.tmp`, file);
      return value;
    });
    queue = result.catch(() => {});
    return result;
  }

  return async function handle(request, response) {
    const json = (status, body) => {
      response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      response.end(JSON.stringify(body));
    };
    const { pathname } = new URL(request.url, 'http://localhost');
    try {
      if (pathname === '/health') return json(200, { status: 'ok' });
      if (pathname === '/api/expenses' && request.method === 'GET') {
        const expenses = await load();
        return json(200, { categories, expenses, ...summarize(expenses) });
      }
      if (pathname === '/api/expenses' && request.method === 'POST') {
        let text = '';
        for await (const chunk of request) {
          text += chunk;
          if (text.length > 2000) return json(413, { error: 'Too long.' });
        }
        let expense;
        try {
          expense = parseExpense(JSON.parse(text));
        } catch (error) {
          return json(400, {
            error: error instanceof SyntaxError ? 'Invalid JSON.' : error.message,
          });
        }
        const saved = { id: randomUUID(), ...expense };
        await change((expenses) => expenses.unshift(saved));
        return json(201, saved);
      }
      const id = pathname.match(/^\/api\/expenses\/([a-f0-9-]{36})$/)?.[1];
      if (id && request.method === 'DELETE') {
        const found = await change((expenses) => {
          const index = expenses.findIndex((expense) => expense.id === id);
          return index >= 0 && expenses.splice(index, 1).length > 0;
        });
        return found
          ? json(200, { removed: true })
          : json(404, { error: 'Expense not found.' });
      }
      const asset = Object.hasOwn(assets, pathname) ? assets[pathname] : null;
      if (!asset || request.method !== 'GET')
        return json(404, { error: 'Not found.' });
      const content = await fs.readFile(path.join(__dirname, 'public', asset[0]));
      response.writeHead(200, {
        'Content-Type': asset[1],
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(content);
    } catch (error) {
      console.error(error.message);
      json(500, { error: 'SpendBook could not read or save its data.' });
    }
  };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3004);
  const server = http.createServer(createApp());
  server.listen(port, '0.0.0.0', () =>
    console.log(`SpendBook is running on port ${port}`),
  );
  process.on('SIGTERM', () => server.close());
}

module.exports = { createApp };
