const { readFileSync } = require('node:fs');
const path = require('node:path');

// A packaged release contains release.json, written by scripts/package.sh.
// Source runs have none, so their revision is honestly reported as "dev".
function currentRelease(root = path.join(__dirname, '..')) {
  const { version } = JSON.parse(
    readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  let revision = 'dev';
  try {
    const release = JSON.parse(
      readFileSync(path.join(root, 'release.json'), 'utf8'),
    );
    if (/^[a-f0-9]{40}$/.test(release.revision)) revision = release.revision;
  } catch (error) {
    if (error.code !== 'ENOENT') revision = 'unknown';
  }
  return { version, revision };
}

module.exports = { currentRelease };
