const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('each sidebar link is marked when its page or section is open', () => {
  const hrefs = [...read('views/sections/sidebar.html').matchAll(/class="nav-item" href="([^"]+)"/g)].map((match) => match[1]);
  const links = hrefs.map((href) => ({
    href,
    active: false,
    attributes: {},
    classList: {
      toggle(name, on) {
        this.owner.active = on;
      },
    },
    getAttribute: () => href,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    removeAttribute(name) {
      delete this.attributes[name];
    },
  }));
  for (const link of links) link.classList.owner = link;
  const location = { pathname: '/', hash: '' };
  let change;
  const init = vm.runInNewContext(
    `${read('scripts/sidebar-navigation.js').replace('export function', 'function')}\ninitSidebarNavigation;`,
    {
      document: { querySelectorAll: () => links },
      window: { location, addEventListener: (type, handler) => (change = handler) },
    },
  );
  init();
  const marked = () => links.filter((link) => link.active && link.attributes['aria-current']).map((link) => link.href);
  assert.deepEqual(marked(), ['./']);
  for (const hash of ['#instance-overview', '#activity', '#projects']) {
    location.hash = hash;
    change();
    assert.deepEqual(marked(), [`./${hash}`]);
  }
  Object.assign(location, { pathname: '/add-project.html', hash: '' });
  change();
  assert.deepEqual(marked(), ['add-project.html']);
  location.pathname = '/graph.html';
  change();
  assert.deepEqual(marked(), ['graph.html']);
  location.pathname = '/suggest.html';
  change();
  assert.deepEqual(marked(), ['./#projects']);
});

test('every page has the sidebar', () => {
  for (const name of fs.readdirSync(path.join(__dirname, '../views/pages')))
    assert.ok(read(`views/pages/${name}`).includes('section:sidebar'), name);
});

test('every dashboard section in the sidebar exists', () => {
  const sections = fs.readdirSync(path.join(__dirname, '../views/sections')).map((name) => read(`views/sections/${name}`)).join('');
  for (const [, id] of read('views/sections/sidebar.html').matchAll(/href="\.\/#([^"]+)"/g))
    assert.ok(sections.includes(`id="${id}"`), id);
});
