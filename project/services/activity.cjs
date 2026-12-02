const fs = require('node:fs/promises');
const path = require('node:path');

const kinds = new Set(['launched', 'ready', 'stopped', 'started', 'checked', 'failed', 'removed', 'project', 'cancelled']);

// One JSON line per event, so a damaged line loses only that event.
function createActivity({ root = path.join(__dirname, '..'), keep = 500 } = {}) {
  const file = path.join(root, '.nucleus', 'activity.jsonl');
  let queue = Promise.resolve();

  async function lines() {
    try {
      return (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean);
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  // History must never make a launch or a stop fail: errors are only logged.
  function record(kind, { id, name }, detail = '') {
    const line = JSON.stringify({
      at: new Date().toISOString(),
      kind,
      id,
      name,
      detail: String(detail).slice(0, 300),
    });
    queue = queue
      .then(async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.appendFile(file, `${line}\n`);
        const all = await lines();
        if (all.length < keep * 2) return;
        await fs.writeFile(`${file}.tmp`, `${all.slice(-keep).join('\n')}\n`);
        await fs.rename(`${file}.tmp`, file);
      })
      .catch((error) => console.error('Could not save activity:', error.message));
    return queue;
  }

  // Newest first.
  async function list(limit = 50) {
    await queue;
    const events = [];
    for (const line of (await lines()).reverse()) {
      if (events.length >= limit) break;
      try {
        const event = JSON.parse(line);
        if (
          kinds.has(event?.kind) &&
          typeof event.name === 'string' &&
          !Number.isNaN(Date.parse(event.at))
        )
          events.push(event);
      } catch {
        // A damaged line is skipped.
      }
    }
    return events;
  }

  return { record, list };
}

module.exports = { createActivity };
