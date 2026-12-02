const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { currentRelease } = require('../services/release.cjs');

test('release identity comes from the package and its build record', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nucleus-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), '{"version":"9.8.7"}');
  assert.deepEqual(currentRelease(root), { version: '9.8.7', revision: 'dev' });
  const revision = 'a'.repeat(40);
  const record = path.join(root, 'release.json');
  fs.writeFileSync(record, JSON.stringify({ revision }));
  assert.deepEqual(currentRelease(root), { version: '9.8.7', revision });
  fs.writeFileSync(record, 'broken');
  assert.equal(currentRelease(root).revision, 'unknown');
});
