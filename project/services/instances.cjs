const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const { constants, accessSync } = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { generateCompose } = require('./compose-generator.cjs');
const { suggestDockerfile } = require('./dockerfile-suggester.cjs');

const execute = promisify(execFile);
const supported = {
  TaskNest: { port: 3000, variable: 'DEMO_PORT' },
  UnitLab: { port: 3001, variable: 'UNITLAB_PORT' },
  JsonDesk: { port: 3002, variable: 'JSONDESK_PORT' },
  TextScope: { port: 3003, variable: 'TEXTSCOPE_PORT' },
};
const unsupportedServiceOptions = [
  'cap_add',
  'cgroup',
  'configs',
  'container_name',
  'device_cgroup_rules',
  'devices',
  'extends',
  'external_links',
  'ipc',
  'links',
  'network_mode',
  'pid',
  'privileged',
  'runtime',
  'secrets',
  'security_opt',
  'sysctls',
  'userns_mode',
  'uts',
  'volumes_from',
];
const validId = /^nucleus-[a-f0-9-]{36}$/;
const requestPattern = /^[a-f0-9-]{36}$/;
const failure = (message, status = 400) =>
  Object.assign(Error(message), { status });
const isWithin = (parent, child) => {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
};
function findDockerExecutable({
  pathValue = process.env.PATH || '',
  home = os.homedir(),
  configured = process.env.NUCLEUS_DOCKER_PATH,
} = {}) {
  const candidates = [
    configured,
    ...pathValue
      .split(path.delimiter)
      .map((directory) => (directory ? path.join(directory, 'docker') : '')),
    path.join(home, '.local', 'nucleus-tools', 'bin', 'docker'),
    '/Applications/Docker.app/Contents/Resources/bin/docker',
    '/opt/homebrew/bin/docker',
    '/usr/local/bin/docker',
    '/usr/bin/docker',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'EACCES') throw error;
    }
  }
  return 'docker';
}

const parseContainers = (output) => {
  const text = output.trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return text.split(/\r?\n/).map((line) => JSON.parse(line));
  }
};
const containerState = (containers) => {
  if (!containers.length) return 'down';
  const states = containers.map((container) =>
    String(container.State ?? container.Status ?? '').toLowerCase(),
  );
  if (states.some((state) => state === 'running' || state.startsWith('up ')))
    return 'up';
  if (
    states.every((state) =>
      /^(exited|stopped|created|paused|restarting|dead|removing)\b/.test(state),
    )
  )
    return 'down';
  return 'unknown';
};
// Stricter than "down": a paused or restarting app is not finished with.
const fullyStopped = (containers) =>
  containers.every((container) =>
    /^(exited|stopped|created|dead)\b/i.test(
      String(container.State ?? container.Status ?? ''),
    ),
  );
// A launch takes minutes at most. An older one was cut off.
const launchIsOld = (record) =>
  Date.now() - Date.parse(record.createdAt) > 10 * 60 * 1000;
const parsePercent = (value) => {
  const percent = Number.parseFloat(String(value).replace('%', ''));
  return Number.isFinite(percent) ? percent : null;
};

async function validateComposeConfig(config, instanceId, source, expectedPort) {
  const reject = () =>
    failure(
      'Unsupported Compose configuration. Nucleus supports one isolated app service with a single TCP port and no host access.',
    );
  const serviceNames = Object.keys(config.services || {});
  const service = config.services?.app;
  const ports = service?.ports;
  if (
    serviceNames.length !== 1 ||
    serviceNames[0] !== 'app' ||
    !service ||
    typeof service !== 'object' ||
    !Array.isArray(ports) ||
    ports.length !== 1 ||
    unsupportedServiceOptions.some(
      (key) => service[key] !== undefined && service[key] !== null,
    ) ||
    (service.volumes !== undefined &&
      (!Array.isArray(service.volumes) ||
        service.volumes.some((volume) => volume.type !== 'volume'))) ||
    (config.secrets && Object.keys(config.secrets).length) ||
    (config.configs && Object.keys(config.configs).length)
  )
    throw reject();

  const port = ports[0];
  const target = Number(port.target);
  if (
    !Number.isInteger(target) ||
    target < 1 ||
    target > 65535 ||
    (expectedPort !== null && target !== expectedPort) ||
    (port.protocol && port.protocol !== 'tcp') ||
    (port.mode && port.mode !== 'ingress')
  )
    throw reject();

  // `up --wait` only waits for health when a healthcheck exists; without one a
  // merely running container would be reported as ready (Checkpoint C, risk 4).
  const healthcheck = service.healthcheck;
  if (
    !healthcheck ||
    healthcheck.disable ||
    !Array.isArray(healthcheck.test) ||
    !healthcheck.test.length ||
    healthcheck.test[0] === 'NONE'
  )
    throw failure(
      'The app service needs a Compose healthcheck. Nucleus reports an instance as ready only after its health check passes.',
    );

  if (!service.image && !service.build) throw reject();
  if (service.build) {
    const build =
      typeof service.build === 'string'
        ? { context: service.build }
        : service.build;
    if (
      !build.context ||
      build.additional_contexts ||
      build.privileged ||
      build.secrets ||
      build.ssh ||
      build.entitlements ||
      build.extra_hosts ||
      build.network === 'host'
    )
      throw reject();
    const context = path.resolve(source, build.context);
    const missing = (what) => (error) => {
      throw error.code === 'ENOENT'
        ? failure(`The Compose file needs ${what}, but it is missing.`)
        : error;
    };
    const contextReal = await fs
      .realpath(context)
      .catch(missing('a build folder'));
    if (!isWithin(source, contextReal)) throw reject();
    if (build.dockerfile) {
      const dockerfileReal = await fs
        .realpath(path.resolve(contextReal, build.dockerfile))
        .catch(missing(`the file "${path.basename(build.dockerfile)}"`));
      if (!isWithin(source, dockerfileReal)) throw reject();
    }
  }

  for (const volume of Object.values(config.volumes || {})) {
    if (
      volume.external ||
      volume.driver_opts ||
      !volume.name?.startsWith(`${instanceId}_`)
    )
      throw reject();
  }
  for (const network of Object.values(config.networks || {})) {
    if (
      network.external ||
      network.driver_opts ||
      !['bridge', undefined].includes(network.driver) ||
      !network.name?.startsWith(`${instanceId}_`)
    )
      throw reject();
  }

  port.host_ip = '127.0.0.1';
  port.published = '0';
  return service;
}

async function httpProbe(url) {
  const started = Date.now();
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  await response.body?.cancel();
  return { status: response.status, ms: Date.now() - started };
}

function createInstances({
  root = path.join(__dirname, '..'),
  run,
  probe = httpProbe,
  // Verify an instance as soon as a launch or start makes it ready.
  autoVerify = false,
  activity = { record() {} },
} = {}) {
  const dockerExecutable = findDockerExecutable();
  const runDocker =
    run || ((args, options) => execute(dockerExecutable, args, options));
  const directory = path.join(root, '.nucleus', 'instances');
  // Launches run by this process: id -> { step, cancelled, closed, child, done }.
  const active = new Map();
  // `docker stats` samples for 1-2 s, so it never blocks the list: the list
  // shows the last measurement and one background call refreshes them all.
  const metricsCache = new Map(); // container id prefix -> { cpuPercent, memoryUsage }
  let metricsAt = 0;
  let metricsFailed = false;
  let measuring = null;
  function refreshMetrics(containerIds) {
    if (measuring || !containerIds.length || Date.now() - metricsAt < 5000)
      return measuring;
    measuring = runDocker(
      ['stats', '--no-stream', '--format', '{{json .}}', ...containerIds],
      { ...options, timeout: 15000 },
    )
      .then(({ stdout }) => {
        metricsCache.clear();
        for (const item of parseContainers(stdout)) {
          const key = String(item.ID || item.Container || '')
            .slice(0, 12)
            .toLowerCase();
          if (key)
            metricsCache.set(key, {
              cpuPercent: parsePercent(item.CPUPerc),
              memoryUsage: String(item.MemUsage || ''),
            });
        }
        metricsFailed = false;
      })
      .catch(() => {
        metricsFailed = true;
      })
      .finally(() => {
        metricsAt = Date.now();
        measuring = null;
      });
    return measuring;
  }

  // Launch requests seen by this process: requestId -> Promise of the record.
  const requests = new Map();
  // One operation at a time per instance: id -> 'starting' | 'stopping' | 'removing'.
  const busy = new Map();
  const options = {
    timeout: 180000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  };
  const location = (id) => path.join(directory, id);
  const compose = (id, composeFile, ...args) => [
    'compose',
    '-p',
    id,
    '-f',
    composeFile,
    ...args,
  ];

  async function engineStatus() {
    for (const [args, message] of [
      [
        ['--version'],
        'Docker CLI not found. Install Docker Desktop (macOS or Windows) or Docker Engine with Compose v2 (Linux), then restart Nucleus.',
      ],
      [
        ['compose', 'version'],
        'Docker Compose v2 is unavailable. Docker Desktop includes it; on Linux, install the Compose plugin, then check again.',
      ],
      [
        ['info', '--format', '{{.ServerVersion}}'],
        'Docker is installed, but its engine is not running or reachable. Start Docker Desktop, the Docker service, or your provider (for Colima, run `colima start`), then check again.',
      ],
    ]) {
      try {
        await runDocker(args, { ...options, timeout: 15000 });
      } catch {
        return { ready: false, message };
      }
    }
    return { ready: true, message: 'Docker Engine and Compose are ready.' };
  }

  async function save(record) {
    const file = path.join(location(record.id), 'instance.json');
    await fs.writeFile(`${file}.tmp`, JSON.stringify(record, null, 2));
    await fs.rename(`${file}.tmp`, file);
  }

  async function read(id) {
    if (!validId.test(id)) throw failure('Unknown instance.', 404);
    try {
      const record = JSON.parse(
        await fs.readFile(path.join(location(id), 'instance.json'), 'utf8'),
      );
      if (!record || record.id !== id)
        throw failure('Invalid instance record.', 500);
      return record;
    } catch (error) {
      if (error.code === 'ENOENT') throw failure('Unknown instance.', 404);
      throw error;
    }
  }

  // Cancelling ends the running Docker command and waits for it to exit, so
  // it cannot create anything after the cleanup.
  async function runStep(job, step, args, runOptions) {
    const stopIfCancelled = () => {
      if (job.cancelled) throw failure('Launch cancelled.', 409);
    };
    stopIfCancelled();
    job.step = step;
    const command = runDocker(args, runOptions);
    job.child = command.child;
    try {
      const result = await command;
      stopIfCancelled();
      return result;
    } catch (error) {
      stopIfCancelled();
      throw error;
    } finally {
      job.child = null;
    }
  }

  async function cancel(id) {
    if (!validId.test(id)) throw failure('Unknown instance.', 404);
    const job = active.get(id);
    if (!job || job.closed)
      throw failure('This launch is not in progress here.', 409);
    if (!job.cancelled) {
      job.cancelled = true;
      const { child } = job;
      if (child) {
        child.kill('SIGTERM');
        const force = setTimeout(() => child.kill('SIGKILL'), 10000);
        job.done.catch(() => {}).finally(() => clearTimeout(force));
      }
    }
    await job.done;
    const record = await read(id);
    return { id, status: record.status, message: record.message };
  }

  async function deploy(record, project, job) {
    let deploymentStarted = false;
    let stage = 'Docker engine';
    const source = project.sourceDirectory;
    // A generated file lives with the instance, never inside the repository.
    const composeSource = project.generatedCompose
      ? path.join(location(record.id), 'generated-compose.json')
      : path.join(source, project.composeFile);
    const composeFile = path.join(location(record.id), 'compose.json');
    try {
      const sourceReal = await fs.realpath(source);
      const rootReal = await fs.realpath(root);
      const projectRoot = project.imported
        ? await fs.realpath(path.join(root, '.nucleus', 'projects'))
        : await fs.realpath(path.join(root, 'examples'));
      if (project.generatedCompose)
        await fs.writeFile(
          composeSource,
          JSON.stringify(project.generatedCompose, null, 2),
        );
      const composeReal = await fs.realpath(composeSource);
      if (
        !isWithin(rootReal, sourceReal) ||
        !isWithin(projectRoot, sourceReal) ||
        (!project.generatedCompose && !isWithin(sourceReal, composeReal))
      )
        throw failure(
          'Linked project files outside the project are not supported.',
        );

      const readiness = await engineStatus();
      if (!readiness.ready) throw failure(readiness.message, 503);
      stage = 'Compose configuration';
      const { stdout } = await runStep(
        job,
        2,
        [
          'compose',
          '-p',
          record.id,
          '-f',
          composeSource,
          'config',
          '--format',
          'json',
        ],
        {
          ...options,
          cwd: sourceReal,
          env: project.variable
            ? { ...process.env, [project.variable]: '0' }
            : process.env,
        },
      );
      const config = JSON.parse(stdout);
      const service = await validateComposeConfig(
        config,
        record.id,
        sourceReal,
        project.port,
      );

      await fs.writeFile(composeFile, JSON.stringify(config));
      record.image = service.image || `${record.id}-app`;
      deploymentStarted = true;
      stage = 'image build and health check';
      await runStep(
        job,
        3,
        compose(
          record.id,
          composeFile,
          'up',
          '--build',
          '--wait',
          '--wait-timeout',
          '60',
        ),
        options,
      );
      const { stdout: portOutput } = await runStep(
        job,
        4,
        compose(
          record.id,
          composeFile,
          'port',
          'app',
          String(project.port || service.ports[0].target),
        ),
        { ...options, timeout: 15000 },
      );
      const match = portOutput.trim().match(/^127\.0\.0\.1:(\d+)$/);
      if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535)
        throw failure('Docker did not return a valid local application port.');

      job.closed = true;
      record.status = 'ready';
      record.url = `http://127.0.0.1:${match[1]}`;
      record.message = 'Application started successfully.';
    } catch (error) {
      record.status = 'failed';
      record.message =
        error.code === 'ENOENT'
          ? 'Nucleus could not find Docker on its PATH. Restart Nucleus and ensure Docker is available in its environment.'
          : error.status
            ? error.message
            : `Launch failed during ${stage}. Check Docker and the project configuration.`;
      if (error.stderr) {
        await fs
          .writeFile(path.join(location(record.id), 'error.log'), error.stderr)
          .catch((logError) =>
            console.error('Could not save Docker output:', logError.message),
          );
      }
      if (deploymentStarted) {
        try {
          await runDocker(
            compose(
              record.id,
              composeFile,
              'down',
              '--volumes',
              '--remove-orphans',
              '--timeout',
              '10',
            ),
            { ...options, timeout: 60000 },
          );
          record.message += ' Partial deployment removed.';
        } catch {
          record.status = 'cleanup-needed';
          record.message +=
            ' Cleanup failed; remove this instance after Docker is available.';
        }
      }
    } finally {
      try {
        await save(record);
        activity.record(
          record.status === 'ready'
            ? 'ready'
            : job.cancelled && record.status === 'failed'
              ? 'cancelled'
              : 'failed',
          record,
          record.message,
        );
      } finally {
        active.delete(record.id);
      }
    }
  }

  // A retry with the same requestId returns the first instance instead of
  // launching a second one (L16 Q3: a timeout does not say if it happened).
  async function launch(projectId, requestId, approval) {
    if (requestId === undefined)
      return createLaunch(projectId, undefined, approval);
    if (typeof requestId !== 'string' || !requestPattern.test(requestId))
      throw failure('Invalid requestId.');
    if (!requests.has(requestId)) {
      const pending = findRequest(requestId).then(
        (existing) => existing || createLaunch(projectId, requestId, approval),
      );
      requests.set(requestId, pending);
      pending.catch(() => requests.delete(requestId));
    }
    const record = await requests.get(requestId);
    if (record.projectId !== projectId)
      throw failure('This requestId was used for another project.', 409);
    return { ...record };
  }

  async function findRequest(requestId) {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !validId.test(entry.name)) continue;
      const record = await read(entry.name).catch(() => null);
      if (record?.requestId === requestId) return record;
    }
    return null;
  }

  // Build again what was shown and compare: only the approved text may run.
  async function approvedLaunch(sourceDirectory, approval) {
    const sourceReal = await fs.realpath(sourceDirectory);
    const approved = await suggestDockerfile(sourceReal, {
      port: approval.port,
      start: approval.start,
    });
    if (!approved.supported || approved.sha256 !== approval.sha256)
      throw failure(
        'The suggestion has changed since you approved it. Review it again.',
        409,
      );
    const generatedCompose = generateCompose(approved.dockerfile, sourceReal);
    // Kept inside the Compose file, so the project folder is not changed.
    generatedCompose.services.app.build = {
      context: sourceReal,
      dockerfile_inline: approved.dockerfile.replaceAll('$', '$$$$'),
    };
    return { approved, generatedCompose };
  }

  async function createLaunch(projectId, requestId, approval) {
    let project;
    let name;
    if (typeof projectId === 'string' && projectId.startsWith('example:')) {
      name = projectId.slice('example:'.length);
      const { listExamples } = require('../models/example-catalogue.cjs');
      const example = (await listExamples(path.join(root, 'examples'))).find(
        (item) => item.id === projectId,
      );
      if (!example) throw failure('Select a supported project.');
      const sourceDirectory = path.join(root, 'examples', name);
      if (example.composeFile && Object.hasOwn(supported, name)) {
        project = {
          ...example,
          sourceDirectory,
          port: supported[name].port,
          variable: supported[name].variable,
        };
      } else if (!example.composeFile && !example.dockerfile && approval) {
        project = {
          ...example,
          sourceDirectory,
          port: null,
          ...(await approvedLaunch(sourceDirectory, approval)),
        };
      } else {
        throw failure('Project does not have a supported Compose file.');
      }
    } else if (
      typeof projectId === 'string' &&
      /^repository:[a-f0-9-]{36}$/.test(projectId)
    ) {
      const {
        listPublicRepositories,
      } = require('../models/public-repository-catalogue.cjs');
      const imported = (await listPublicRepositories(root)).find(
        (item) => item.id === projectId && !item.damaged,
      );
      const own = imported?.composeFile || imported?.dockerfile;
      if (!imported || (!own && !approval))
        throw failure('Project needs a Compose file or a Dockerfile.');
      name = imported.name;
      const sourceDirectory = path.join(root, imported.directory);
      let generatedCompose = null;
      let approved = null;
      if (!own) {
        ({ approved, generatedCompose } = await approvedLaunch(
          sourceDirectory,
          approval,
        ));
      } else if (!imported.composeFile) {
        const sourceReal = await fs.realpath(sourceDirectory);
        const dockerfileReal = await fs.realpath(
          path.join(sourceReal, 'Dockerfile'),
        );
        if (!isWithin(sourceReal, dockerfileReal))
          throw failure(
            'Linked project files outside the project are not supported.',
          );
        generatedCompose = generateCompose(
          await fs.readFile(dockerfileReal, 'utf8'),
          sourceReal,
        );
      }
      project = {
        ...imported,
        sourceDirectory,
        imported: true,
        port: null,
        generatedCompose,
        approved,
      };
    } else {
      throw failure('Select a supported project.');
    }

    if (active.size >= 2)
      throw failure(
        'Two builds are already in progress. Wait before launching another.',
        409,
      );
    const record = {
      id: `nucleus-${randomUUID()}`,
      projectId,
      name,
      status: 'starting',
      runtimeStatus: 'starting',
      createdAt: new Date().toISOString(),
      message: 'Building and checking the application…',
      url: null,
      image: null,
      ...(requestId ? { requestId } : {}),
      ...(project.approved
        ? {
            approved: {
              type: project.approved.type,
              dockerfile: project.approved.dockerfile,
              sha256: project.approved.sha256,
            },
          }
        : {}),
    };
    const job = { step: 1, cancelled: false, closed: false };
    active.set(record.id, job);
    try {
      await fs.mkdir(location(record.id), { recursive: true });
      await save(record);
    } catch (error) {
      active.delete(record.id);
      throw error;
    }
    activity.record(
      'launched',
      record,
      project.approved
        ? `With an approved suggested Dockerfile (${project.approved.type}).`
        : '',
    );
    job.done = deploy(record, project, job);
    job.done
      .then(() => {
        if (autoVerify && record.status === 'ready')
          return verify(record.id, { automatic: true }).catch(() => {});
      })
      .catch((error) =>
        console.error('Could not save launch result:', error.message),
      );
    return { ...record };
  }

  // One damaged record must not hide every other instance.
  const damagedItem = (id) => ({
    id,
    projectId: null,
    name: 'Damaged instance',
    createdAt: null,
    status: 'damaged',
    lastCheck: null,
    url: null,
    image: null,
    runtimeStatus: 'unknown',
    health: 'unknown',
    metrics: null,
    metricsMessage: null,
    message: 'This record is damaged. Remove it and launch again.',
  });

  async function list() {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    const runningIds = [];
    const records = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && validId.test(entry.name))
        .map(async (entry) => {
          let record;
          try {
            record = await read(entry.name);
          } catch (error) {
            // No record yet: a launch is being created, or a removal is ending.
            if (error.status === 404) return null;
            return damagedItem(entry.name);
          }
          let runtimeStatus = record.status === 'failed' ? 'failed' : 'unknown';
          let health = 'unknown';
          let metrics = null;
          let metricsMessage = 'Resource usage unavailable from Docker.';
          if (active.has(record.id) || busy.get(record.id) === 'starting') {
            runtimeStatus = 'starting';
          } else {
            const composeFile = path.join(location(record.id), 'compose.json');
            try {
              await fs.access(composeFile);
              const { stdout } = await runDocker(
                compose(
                  record.id,
                  composeFile,
                  'ps',
                  '--all',
                  '--format',
                  'json',
                ),
                { ...options, timeout: 15000 },
              );
              const containers = parseContainers(stdout);
              runtimeStatus =
                !containers.length && record.status === 'failed'
                  ? 'failed'
                  : containerState(containers);
              const running = containers.find(
                (container) =>
                  String(container.State ?? container.Status ?? '')
                    .toLowerCase()
                    .startsWith('running') ||
                  String(container.Status ?? '')
                    .toLowerCase()
                    .startsWith('up '),
              );
              health =
                running?.Health ||
                running?.Status?.match(
                  /\((healthy|unhealthy|starting)\)/,
                )?.[1] ||
                'unknown';
              const containerId = running?.ID || running?.Id;
              if (
                runtimeStatus === 'up' &&
                /^[a-f0-9]{12,64}$/i.test(containerId || '')
              ) {
                runningIds.push(containerId);
                const measured = metricsCache.get(
                  containerId.slice(0, 12).toLowerCase(),
                );
                if (measured) {
                  metrics = measured;
                  metricsMessage = null;
                } else {
                  metricsMessage = metricsFailed
                    ? 'Docker could not provide resource usage.'
                    : 'Measuring resource usage…';
                }
              }
            } catch (error) {
              if (error.code !== 'ENOENT') runtimeStatus = 'unknown';
            }
          }
          // No process runs this old launch: Nucleus was probably stopped.
          const interrupted =
            record.status === 'starting' &&
            !active.has(record.id) &&
            launchIsOld(record);
          if (interrupted && runtimeStatus !== 'up') runtimeStatus = 'failed';
          const job = active.get(record.id);
          return {
            id: record.id,
            projectId: record.projectId,
            name: record.name,
            createdAt: record.createdAt,
            status: record.status,
            progress: job
              ? { step: job.step, cancelling: job.cancelled }
              : null,
            lastCheck: record.lastCheck || null,
            url:
              runtimeStatus === 'up' &&
              typeof record.url === 'string' &&
              /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(record.url)
                ? record.url
                : null,
            image: record.image,
            runtimeStatus,
            health,
            metrics,
            metricsMessage,
            message:
              interrupted
                ? 'This launch was interrupted. Remove it and launch again.'
                : runtimeStatus === 'unknown'
                  ? 'Docker status unavailable.'
                  : record.message,
          };
        }),
    );
    refreshMetrics(runningIds);
    return records
      .filter(Boolean)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  // Stop and start act on one instance only and keep its data. A start passes
  // the same health gate as a launch, so "ready" still means healthy.
  async function controllable(
    id,
    allowed,
    message = 'Only a launched instance can be stopped or started.',
  ) {
    if (active.has(id) || busy.has(id))
      throw failure('Instance operation is still in progress.', 409);
    const record = await read(id);
    const composeFile = path.join(location(id), 'compose.json');
    try {
      await fs.access(composeFile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw failure('This instance has no deployment to control.', 409);
    }
    if (!allowed.includes(record.status)) throw failure(message, 409);
    return { record, composeFile };
  }

  async function stop(id) {
    const { record, composeFile } = await controllable(id, ['ready']);
    busy.set(id, 'stopping');
    try {
      try {
        await runDocker(compose(id, composeFile, 'stop', '--timeout', '10'), {
          ...options,
          timeout: 60000,
        });
      } catch {
        throw failure(
          'Could not stop this instance. Start Docker and retry.',
          503,
        );
      }
      record.status = 'stopped';
      record.lastCheck = null;
      record.message = 'Stopped. Its data is kept; start it again when needed.';
      await save(record);
      activity.record('stopped', record, record.message);
      return { id, status: record.status, message: record.message };
    } finally {
      busy.delete(id);
    }
  }

  async function start(id) {
    const { record, composeFile } = await controllable(id, ['stopped', 'ready']);
    busy.set(id, 'starting');
    try {
      try {
        await runDocker(
          compose(
            id,
            composeFile,
            'up',
            '--no-build',
            '--no-recreate',
            '--wait',
            '--wait-timeout',
            '60',
          ),
          options,
        );
        const config = JSON.parse(await fs.readFile(composeFile, 'utf8'));
        const target = String(config.services.app.ports[0].target);
        const { stdout } = await runDocker(
          compose(id, composeFile, 'port', 'app', target),
          { ...options, timeout: 15000 },
        );
        const match = stdout.trim().match(/^127\.0\.0\.1:(\d+)$/);
        if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535)
          throw failure('Docker did not return a valid local application port.');
        record.url = `http://127.0.0.1:${match[1]}`;
      } catch (error) {
        if (error.stderr)
          await fs
            .writeFile(path.join(location(id), 'error.log'), error.stderr)
            .catch(() => {});
        // Never leave a started but unhealthy app that looks usable.
        await runDocker(compose(id, composeFile, 'stop', '--timeout', '10'), {
          ...options,
          timeout: 60000,
        }).catch(() => {});
        record.status = 'stopped';
        record.message =
          'Start failed: the health check did not pass in time. The instance was stopped again.';
        await save(record);
        activity.record('failed', record, record.message);
        throw failure(record.message, 502);
      }
      record.status = 'ready';
      record.lastCheck = null;
      record.message = 'Started again; health check passed.';
      await save(record);
      activity.record('started', record, record.message);
    } finally {
      busy.delete(id);
    }
    if (autoVerify) await verify(id, { automatic: true }).catch(() => {});
    return {
      id,
      status: record.status,
      url: record.url,
      message: record.message,
    };
  }

  // At startup, check every app Docker reports up, one at a time, so the
  // dashboard opens with fresh results. Errors never stop Nucleus.
  async function verifyAll() {
    const checked = [];
    for (const item of await list()) {
      if (item.runtimeStatus !== 'up' || item.status !== 'ready') continue;
      try {
        checked.push(await verify(item.id, { automatic: true }));
      } catch {
        // A busy or vanished instance is skipped; the next refresh shows it.
      }
    }
    return checked;
  }

  // Logs come from Docker while the instance exists; a failed launch shows
  // the Docker output saved at launch time instead.
  async function logs(id) {
    const record = await read(id);
    const limit = 64 * 1024;
    const shape = (source, text) => ({
      id,
      source,
      truncated: text.length > limit,
      text: text.length > limit ? text.slice(-limit) : text,
    });
    const saved = async () => {
      try {
        return await fs.readFile(path.join(location(id), 'error.log'), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    };
    const composeFile = path.join(location(id), 'compose.json');
    let deployed = true;
    try {
      await fs.access(composeFile);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      deployed = false;
    }
    if (deployed && record.status !== 'failed' && !active.has(id)) {
      try {
        const { stdout, stderr } = await runDocker(
          compose(id, composeFile, 'logs', '--no-color', '--tail', '200', 'app'),
          { ...options, timeout: 15000 },
        );
        return shape('docker', `${stdout || ''}${stderr || ''}`);
      } catch {
        const text = await saved();
        if (text !== null) return shape('launch', text);
        throw failure('Docker could not provide logs. Start Docker and retry.', 503);
      }
    }
    return shape('launch', (await saved()) ?? '');
  }

  // The defined check: Docker reports the app running and healthy, and the
  // app answers HTTP on its local URL. Both must pass; the result is saved.
  async function verify(id, { automatic = false } = {}) {
    const { record, composeFile } = await controllable(
      id,
      ['ready'],
      'Only a ready instance can be verified. Start it first.',
    );
    busy.set(id, 'verifying');
    try {
      const checks = [];
      let containers = [];
      try {
        const { stdout } = await runDocker(
          compose(id, composeFile, 'ps', '--all', '--format', 'json'),
          { ...options, timeout: 15000 },
        );
        containers = parseContainers(stdout);
      } catch {
        throw failure('Docker could not report this instance. Start Docker and retry.', 503);
      }
      const state = containerState(containers);
      const health = String(containers[0]?.Health || '').toLowerCase();
      checks.push({
        name: 'Docker health',
        passed: state === 'up' && health === 'healthy',
        detail: state === 'up' ? health || 'no health status' : state,
      });
      const urlOk =
        typeof record.url === 'string' &&
        /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(record.url);
      if (!urlOk || state !== 'up') {
        checks.push({ name: 'HTTP answer', passed: false, detail: 'app is not up' });
      } else {
        try {
          const { status, ms } = await probe(`${record.url}/`);
          checks.push({
            name: 'HTTP answer',
            passed: status >= 200 && status < 400,
            detail: `${status} in ${ms} ms`,
          });
        } catch (error) {
          checks.push({
            name: 'HTTP answer',
            passed: false,
            detail: error.name === 'TimeoutError' ? 'no answer in 5 s' : 'connection failed',
          });
        }
      }
      const before = record.lastCheck;
      record.lastCheck = {
        passed: checks.every((check) => check.passed),
        checkedAt: new Date().toISOString(),
        checks,
      };
      await save(record);
      // Automatic checks are noted only when they bring news: a first failure
      // or a recovery. Otherwise they would fill the history.
      const { passed } = record.lastCheck;
      if (!automatic || (before?.passed ?? true) !== passed)
        activity.record(
          passed ? 'checked' : 'failed',
          record,
          `Check ${passed ? 'passed' : 'failed'}: ${checks
            .map((check) => `${check.name} ${check.detail}`)
            .join('; ')}`,
        );
      return { id, ...record.lastCheck };
    } finally {
      busy.delete(id);
    }
  }

  async function remove(id, { onlyStopped = false } = {}) {
    if (active.has(id) || busy.has(id))
      throw failure('Instance operation is still in progress.', 409);
    busy.set(id, 'removing');
    try {
      // A damaged record can still be removed: only the valid id is needed.
      const record = await read(id).catch((error) => {
        if (error.status === 404 || onlyStopped) throw error;
      });
      if (onlyStopped && record.status === 'starting' && !launchIsOld(record))
        throw failure('A launch is still in progress.', 409);
      const noteRemoval = () =>
        activity.record(
          'removed',
          { id, name: record?.name || 'Damaged instance' },
          'Its container and data were deleted.',
        );
      const composeFile = path.join(location(id), 'compose.json');
      try {
        await fs.access(composeFile);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await fs.rm(location(id), { recursive: true, force: true });
        noteRemoval();
        return;
      }
      if (onlyStopped) {
        let containers;
        try {
          const { stdout } = await runDocker(
            compose(id, composeFile, 'ps', '--all', '--format', 'json'),
            { ...options, timeout: 15000 },
          );
          containers = parseContainers(stdout);
        } catch {
          throw failure('Docker could not confirm that it is stopped.', 503);
        }
        if (!fullyStopped(containers))
          throw failure('It is not stopped, so it was kept.', 409);
      }
      try {
        await runDocker(
          compose(
            id,
            composeFile,
            'down',
            '--volumes',
            '--remove-orphans',
            '--timeout',
            '10',
          ),
          { ...options, timeout: 60000 },
        );
      } catch {
        throw failure(
          'Could not remove this instance. Start Docker and retry.',
          503,
        );
      }
      await fs.rm(location(id), { recursive: true, force: true });
      noteRemoval();
    } finally {
      busy.delete(id);
    }
  }

  // Remove the chosen instances, each rechecked with Docker just before its
  // data is deleted. One problem never stops or hides the others.
  async function cleanup(ids) {
    const removed = [];
    const kept = [];
    for (const id of new Set(ids)) {
      try {
        await remove(id, { onlyStopped: true });
        removed.push(id);
      } catch (error) {
        kept.push({
          id,
          reason: error.status ? error.message : 'It could not be removed.',
        });
      }
    }
    return { removed, kept };
  }

  return {
    cancel,
    cleanup,
    engineStatus,
    launch,
    list,
    logs,
    remove,
    start,
    stop,
    verify,
    verifyAll,
  };
}

module.exports = {
  createInstances,
  containerState,
  findDockerExecutable,
  parseContainers,
};
