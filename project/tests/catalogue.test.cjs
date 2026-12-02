const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// Minimal DOM boundary: execute the real page controllers without a browser.
function element() {
  return {
    dataset: {},
    children: [],
    handlers: {},
    attributes: {},
    value: '',
    textContent: '',
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
    querySelector() {
      return this.submitButton || element();
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    remove() {},
  };
}
function controller(filename, name, context) {
  const source = fs
    .readFileSync(path.join(__dirname, '..', filename), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace('export function', 'function');
  return vm.runInNewContext(source + `\n${name};`, context);
}
const project = {
  id: 'example:TaskNest',
  name: 'TaskNest',
  version: '1.0.0',
  description: 'A task tracker',
  directory: 'examples/TaskNest',
  composeFile: 'compose.yaml',
  source: 'example',
};
const importedProject = {
  id: 'repository:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'team-service',
  owner: 'acme',
  version: 'main',
  description: 'Public GitHub repository: acme/team-service.',
  directory: '.nucleus/projects/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/source',
  composeFile: 'compose.yaml',
  launchable: true,
  source: 'github',
};

test('dashboard derives counts, cards and search from the shared local catalogue', async () => {
  const nodes = Object.fromEntries(
    [
      '#project-list',
      '#project-status',
      '#project-search',
      '#refresh-projects',
      '#project-total',
      '#compose-total',
    ].map((key) => [key, element()]),
  );
  const document = {
    querySelector: (key) => nodes[key],
    createElement: element,
  };
  let calls = 0;
  const init = controller(
    'scripts/dashboard/projects.js',
    'initProjectCatalogue',
    {
      document,
      loadProjects: async () => {
        calls++;
        return [project, importedProject];
      },
    },
  );
  await init();
  assert.equal(calls, 1);
  assert.equal(nodes['#project-total'].textContent, 2);
  assert.equal(nodes['#compose-total'].textContent, 2);
  assert.equal(nodes['#project-list'].children.length, 2);
  const card = nodes['#project-list'].children[0];
  assert.equal(card.children[1].textContent, 'TaskNest');
  assert.match(card.children.at(-1).href, /project=example%3ATaskNest/);
  assert.equal(card.children[3].textContent, 'Demo project');
  const importedCard = nodes['#project-list'].children[1];
  assert.equal(
    importedCard.children[3].textContent,
    'GitHub · acme/team-service',
  );
  assert.equal(
    importedCard.children[4].children[1].textContent,
    'Compose found · launch available',
  );
  nodes['#project-search'].value = 'missing';
  nodes['#project-search'].handlers.input();
  assert.equal(nodes['#project-list'].children.length, 0);
  assert.equal(
    nodes['#project-status'].textContent,
    'No projects match your search.',
  );
  assert.equal(nodes['#project-total'].textContent, 2);
});

test('graph loads the demo workspace from the shared local catalogue', async () => {
  const nodes = Object.fromEntries(
    ['#local-projects', '#graph-status'].map((key) => [key, element()]),
  );
  const workspace = element();
  const labels = { strong: element(), small: element() };
  workspace.querySelector = (key) => labels[key];
  const graph = element();
  const state = {
    graph,
    workspace,
    projects: [],
    projectNodes: [],
    selectedProject: null,
  };
  let localCalls = 0;
  const init = controller('scripts/graph/import.js', 'initGraphImport', {
    document: { querySelector: (key) => nodes[key], createElement: element },
    window: { location: { search: '?project=example%3ATaskNest' } },
    URLSearchParams,
    loadProjects: async () => {
      localCalls++;
      return [project, importedProject];
    },
    arrangeProjects() {},
    drawEdges() {},
    centerGraph() {},
  });
  await init(state, {
    selectProject(selected) {
      state.selectedProject = selected;
    },
  });
  assert.equal(localCalls, 1);
  assert.equal(state.projectNodes.length, 2);
  assert.equal(state.selectedProject.name, 'TaskNest');
  assert.match(
    state.projectNodes[1].children[1].textContent,
    /GitHub · acme\/team-service/,
  );
  assert.equal(labels.strong.textContent, 'Nucleus');
  assert.match(nodes['#graph-status'].textContent, /1 demos · 1 GitHub repos/);
  assert.equal(nodes['#local-projects'].disabled, false);
});

test('dashboard reports local source errors without inventing project counts', async () => {
  const nodes = Object.fromEntries(
    [
      '#project-list',
      '#project-status',
      '#project-search',
      '#refresh-projects',
      '#project-total',
      '#compose-total',
    ].map((key) => [key, element()]),
  );
  const init = controller(
    'scripts/dashboard/projects.js',
    'initProjectCatalogue',
    {
      document: { querySelector: (key) => nodes[key], createElement: element },
      loadProjects: async () => {
        throw Error('Unavailable');
      },
    },
  );
  await init();
  assert.match(nodes['#project-status'].textContent, /Unavailable.*retry/);
  assert.equal(nodes['#project-total'].textContent, '');
  assert.equal(nodes['#project-list'].children.length, 0);
  assert.equal(nodes['#refresh-projects'].disabled, false);
});

test('only imported projects offer Update and Remove, and Remove asks first', async () => {
  const nodes = {};
  const requests = [];
  let answer = false;
  const init = controller('scripts/dashboard/projects.js', 'initProjectCatalogue', {
    document: { querySelector: (key) => (nodes[key] ??= element()), createElement: element },
    window: { confirm: () => answer },
    encodeURIComponent,
    loadProjects: async () => [project, { ...importedProject, url: 'https://github.com/acme/team-service' }],
    fetch: async (url, options) => {
      requests.push(`${options.method} ${url}`);
      return options.method === 'DELETE'
        ? { ok: false, json: async () => ({ error: 'This project still has 1 instance. Remove it first.' }) }
        : { ok: true, json: async () => ({ changed: false }) };
    },
  });
  await init();
  const buttons = (index) =>
    nodes['#project-list'].children[index].children.find((child) => child.className === 'project-actions')?.children;
  assert.equal(buttons(0), undefined);
  assert.deepEqual(buttons(1).map((button) => button.textContent), ['Update', 'Remove']);
  await buttons(1)[0].handlers.click();
  assert.equal(nodes['#project-status'].textContent, 'team-service is already up to date.');
  await buttons(1)[1].handlers.click();
  assert.equal(requests.length, 1);
  answer = true;
  await buttons(1)[1].handlers.click();
  assert.match(requests[1], /^DELETE \/api\/projects\/repository%3Aaaaaaaaa/);
  assert.match(nodes['#project-status'].textContent, /Remove it first/);
});
