// Suggests a Dockerfile for an imported project that has none. It reads files
// as text and never runs them. Nothing is built until a person approves the
// exact text (ADR 0005).
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const failure = (message, status = 400) =>
  Object.assign(Error(message), { status });

const images = {
  node: 'node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a',
  python:
    'python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016',
  static:
    'busybox:1.37@sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec',
};

// Regular files in the project folder only: links and big files are ignored.
async function readText(source, name) {
  const file = path.resolve(source, name);
  if (!file.startsWith(path.resolve(source) + path.sep)) return null;
  try {
    const stats = await fs.lstat(file);
    const real = await fs.realpath(file);
    const base = await fs.realpath(source);
    if (
      !stats.isFile() ||
      stats.size > 262144 ||
      !real.startsWith(base + path.sep)
    )
      return null;
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

async function detectNode(source) {
  const text = await readText(source, 'package.json');
  if (text === null) return null;
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return { reason: 'package.json could not be read.' };
  }
  const script = pkg?.scripts?.start;
  if (typeof script !== 'string' || !script.trim()) return null;
  for (const lock of ['yarn.lock', 'pnpm-lock.yaml'])
    if ((await readText(source, lock)) !== null)
      return { reason: `It uses ${lock}. Only npm is supported for now.` };
  const reasons = ['package.json has a "start" script, so this is a Node.js app.'];
  const locked = (await readText(source, 'package-lock.json')) !== null;
  const builds = typeof pkg.scripts.build === 'string';
  const needs =
    Object.keys(pkg.dependencies || {}).length > 0 ||
    (builds && Object.keys(pkg.devDependencies || {}).length > 0);
  if (needs)
    reasons.push(
      locked
        ? 'package-lock.json fixes the package versions.'
        : 'There is no package-lock.json, so package versions can change between builds.',
    );
  if (builds) reasons.push('It has a "build" script, which runs first.');
  const entry =
    script.match(/(?:^|\s)node\s+(?:--\S+\s+)*([\w./-]+)/)?.[1] || pkg.main;
  const code = typeof entry === 'string' ? await readText(source, entry) : null;
  const found =
    code?.match(/PORT\s*(?:\|\||\?\?)\s*['"]?(\d{2,5})/)?.[1] ||
    code?.match(/\.listen\(\s*(\d{2,5})/)?.[1];
  reasons.push(
    found
      ? `Port ${found} was found in ${entry}.`
      : 'No port was found. 3000 is a guess: please check it.',
  );
  return {
    type: 'Node.js app',
    port: Number(found) || 3000,
    start: () => 'npm start',
    reasons,
    render(port, command) {
      const install = !needs
        ? []
        : [
            `COPY --chown=node:node package.json ${locked ? 'package-lock.json ' : ''}./`,
            `RUN npm ${locked ? 'ci' : 'install'}${builds ? '' : ' --omit=dev'}`,
          ];
      return [
        `FROM ${images.node}`,
        'WORKDIR /app',
        'RUN chown node:node /app',
        'USER node',
        ...install,
        'COPY --chown=node:node . .',
        'RUN rm -rf .git',
        ...(builds ? ['RUN npm run build'] : []),
        `ENV NODE_ENV=production PORT=${port} HOST=0.0.0.0 HOSTNAME=0.0.0.0`,
        `EXPOSE ${port}`,
        // The container's own address: an app that listens only to itself
        // could not be reached from outside, so it must not look healthy.
        `HEALTHCHECK --interval=3s --timeout=3s --start-period=10s --retries=10 CMD ${JSON.stringify(
          [
            'node',
            '-e',
            `fetch('http://'+require('os').hostname()+':${port}/',{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))`,
          ],
        )}`,
        `CMD ${command}`,
      ];
    },
  };
}

async function detectPython(source) {
  for (const name of ['main', 'app', 'server', 'api', 'wsgi']) {
    const code = await readText(source, `${name}.py`);
    const match = code?.match(/^(\w+)\s*=\s*(FastAPI|Flask)\(/m);
    if (!match) continue;
    const [, variable, framework] = match;
    const fast = framework === 'FastAPI';
    const requirements = await readText(source, 'requirements.txt');
    const extra = [];
    const listed = (pkg) =>
      new RegExp(`^\\s*${pkg}\\b`, 'im').test(requirements || '');
    if (!listed(framework)) extra.push(framework.toLowerCase());
    if (fast && !listed('uvicorn')) extra.push('uvicorn');
    const reasons = [
      `${name}.py creates a ${framework} app called "${variable}".`,
      requirements === null
        ? 'There is no requirements.txt, so package versions can change between builds.'
        : 'requirements.txt lists the packages.',
    ];
    if (extra.length) reasons.push(`Also installed: ${extra.join(', ')}.`);
    const packages = [
      ...(requirements === null ? [] : ['-r', 'requirements.txt']),
      ...extra,
    ];
    const port = fast ? 8000 : 5000;
    reasons.push(`Port ${port} is the usual one for ${framework}.`);
    return {
      type: `Python ${framework} app`,
      port,
      start: (value) =>
        fast
          ? `uvicorn ${name}:${variable} --host 0.0.0.0 --port ${value}`
          : `flask --app ${name}:${variable} run --host 0.0.0.0 --port ${value}`,
      reasons,
      render: (value, command) => [
        `FROM ${images.python}`,
        'WORKDIR /app',
        'RUN useradd --create-home app && chown app:app /app',
        ...(requirements === null ? [] : ['COPY requirements.txt ./']),
        `RUN pip install --no-cache-dir ${packages.join(' ')}`,
        'USER app',
        'COPY --chown=app:app . .',
        'RUN rm -rf .git',
        `ENV PYTHONUNBUFFERED=1 PORT=${value}`,
        `EXPOSE ${value}`,
        `HEALTHCHECK --interval=3s --timeout=3s --start-period=10s --retries=10 CMD ${JSON.stringify(
          [
            'python',
            '-c',
            `import http.client,socket,sys;c=http.client.HTTPConnection(socket.gethostname(),${value},timeout=2);c.request('GET','/');sys.exit(c.getresponse().status>=500)`,
          ],
        )}`,
        `CMD ${command}`,
      ],
    };
  }
  return null;
}

async function detectStatic(source) {
  if ((await readText(source, 'index.html')) === null) return null;
  return {
    type: 'HTML website',
    port: 8080,
    start: (port) => `httpd -f -p ${port} -h /site`,
    reasons: [
      'index.html is in the main folder and there is no app to start.',
      'A small web server shows the files. Every file in the project becomes visible on the local page.',
    ],
    render: (port, command) => [
      `FROM ${images.static}`,
      'COPY . /site',
      'RUN rm -rf /site/.git',
      'USER 65534:65534',
      `EXPOSE ${port}`,
      `HEALTHCHECK --interval=3s --timeout=3s --retries=10 CMD ["wget","-q","-O","/dev/null","http://127.0.0.1:${port}/"]`,
      `CMD ${command}`,
    ],
  };
}

async function whyNot(source) {
  const names = await fs.readdir(source);
  if (names.includes('package.json'))
    return 'package.json has no "start" script, so Nucleus cannot tell how to start it.';
  if (names.some((name) => /\.py$|^(requirements\.txt|pyproject\.toml)$/.test(name)))
    return 'It contains Python code, but no Flask or FastAPI web app was found in its main folder.';
  return 'No Node.js app, Python web app or HTML website was found in its main folder.';
}

async function suggestDockerfile(source, { port, start } = {}) {
  let found = null;
  for (const detect of [detectNode, detectPython, detectStatic]) {
    found = await detect(source);
    if (found) break;
  }
  if (!found?.render)
    return { supported: false, reason: found?.reason || (await whyNot(source)) };

  const chosenPort = port === undefined ? found.port : port;
  // Ports below 1024 need extra rights that the app does not get.
  if (!Number.isInteger(chosenPort) || chosenPort < 1024 || chosenPort > 65535)
    throw failure('The port must be a number from 1024 to 65535.');
  const chosenStart = start === undefined ? found.start(chosenPort) : start;
  // Plain words only: no shell runs this command, and nothing can be injected.
  if (
    typeof chosenStart !== 'string' ||
    chosenStart.length > 200 ||
    !/^[\w@%+=:,./-]+(?: [\w@%+=:,./-]+)*$/.test(chosenStart)
  )
    throw failure(
      'The start command can use only letters, numbers, spaces and @ % + = : , . / _ -',
    );
  const dockerfile = `${found
    .render(chosenPort, JSON.stringify(chosenStart.split(' ')))
    .join('\n')}\n`;
  return {
    supported: true,
    type: found.type,
    reasons: found.reasons,
    port: chosenPort,
    start: chosenStart,
    dockerfile,
    sha256: createHash('sha256').update(dockerfile).digest('hex'),
  };
}

module.exports = { suggestDockerfile };
