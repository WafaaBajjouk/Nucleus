const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { listExamples } = require('../models/example-catalogue.cjs');
const { suggestDockerfile } = require('./dockerfile-suggester.cjs');
const {
  listPublicRepositories,
} = require('../models/public-repository-catalogue.cjs');

const execute = promisify(execFile);
const failure = (message, status = 400) =>
  Object.assign(Error(message), { status });

function parseGitHubUrl(input) {
  if (typeof input !== 'string' || input.length > 300)
    throw failure('Enter a public GitHub repository URL.');

  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw failure('Enter a valid public GitHub repository URL.');
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'github.com' ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/.test(url.pathname)
  ) {
    throw failure('Only public GitHub HTTPS repository URLs are supported.');
  }

  const [, owner, repository] = url.pathname.match(
    /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/,
  );
  if (['.', '..'].includes(owner) || ['.', '..'].includes(repository))
    throw failure('Enter a valid public GitHub repository URL.');

  return {
    owner,
    name: repository,
    url: `https://github.com/${owner}/${repository}`,
    cloneUrl: `https://github.com/${owner}/${repository}.git`,
  };
}

function createPublicRepositories({
  root = path.join(__dirname, '..'),
  run = execute,
  // Instances of one project: [{ launching }].
  usedBy = async () => [],
  activity = { record() {} },
} = {}) {
  const directory = path.join(root, '.nucleus', 'projects');
  let queue = Promise.resolve();

  // Changes run one at a time, so two of them never touch the same files.
  function inTurn(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  const git = (args, timeout) =>
    run('git', args, {
      cwd: root,
      timeout,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: os.devNull,
      },
    });

  async function clone(cloneUrl, target) {
    try {
      await git(
        [
          'clone',
          '--depth',
          '1',
          '--single-branch',
          '--no-tags',
          '--no-recurse-submodules',
          '--',
          cloneUrl,
          target,
        ],
        120000,
      );
    } catch (error) {
      if (error.code === 'ENOENT')
        throw failure('Git is required to import a public repository.', 503);
      if (error.killed)
        throw failure('Repository clone timed out. Try again later.', 504);
      throw failure(
        'Could not clone this public repository. Check the URL and confirm it is public.',
        502,
      );
    }
  }

  const add = (input) => {
    const repository = parseGitHubUrl(input);
    return inTurn(async () => {
      const current = await listPublicRepositories(root);
      if (current.some((item) => item.url === repository.url))
        throw failure('This repository is already in the project list.', 409);

      const id = randomUUID();
      const projectDirectory = path.join(directory, id);
      await fs.mkdir(projectDirectory, { recursive: true, mode: 0o700 });
      try {
        await clone(repository.cloneUrl, path.join(projectDirectory, 'source'));
        await fs.writeFile(
          path.join(projectDirectory, 'project.json'),
          JSON.stringify(
            {
              id: `repository:${id}`,
              name: repository.name,
              owner: repository.owner,
              url: repository.url,
            },
            null,
            2,
          ),
          { mode: 0o600 },
        );
      } catch (error) {
        await fs.rm(projectDirectory, { recursive: true, force: true });
        if (error.status) throw error;
        throw failure('Could not save this project.', 500);
      }
      activity.record('project', { id, name: repository.name }, 'Imported from GitHub.');
      return find(`repository:${id}`);
    });
  };

  async function find(id) {
    const project = /^repository:[a-f0-9-]{36}$/.test(id)
      ? (await listPublicRepositories(root)).find((item) => item.id === id)
      : null;
    if (!project) throw failure('Unknown imported project.', 404);
    return project;
  }

  async function suggest(id, choices) {
    const project = id.startsWith('example:')
      ? (await listExamples(path.join(root, 'examples'))).find(
          (item) => item.id === id,
        )
      : await find(id);
    if (!project) throw failure('Unknown project.', 404);
    if (project.damaged)
      throw failure('This project is damaged. Update or remove it.', 409);
    if (project.composeFile || project.dockerfile)
      throw failure('This project has its own Docker files. Launch it directly.', 409);
    return {
      name: project.name,
      ...(await suggestDockerfile(path.join(root, project.directory), choices)),
    };
  }

  const revision = async (source) => {
    try {
      const { stdout } = await git(['-C', source, 'rev-parse', 'HEAD'], 10000);
      return stdout.trim().slice(0, 7);
    } catch {
      return 'unknown';
    }
  };
  const exists = (file) => fs.access(file).then(() => true, () => false);

  // Download first and swap only after success: a failed update changes nothing.
  const update = (id) =>
    inTurn(async () => {
      const project = await find(id);
      if (!project.url)
        throw failure('This project is damaged. Remove it and import it again.', 409);
      if ((await usedBy(id)).some((item) => item.launching))
        throw failure('A launch of this project is in progress. Try again after it.', 409);
      const folder = path.join(directory, id.slice('repository:'.length));
      const [source, next, previous] = ['source', 'next', 'previous'].map(
        (name) => path.join(folder, name),
      );
      // An earlier update that was cut off may have left the old copy aside.
      if (!(await exists(source)) && (await exists(previous)))
        await fs.rename(previous, source);
      await fs.rm(next, { recursive: true, force: true });
      await fs.rm(previous, { recursive: true, force: true });
      try {
        await clone(parseGitHubUrl(project.url).cloneUrl, next);
        const before = await revision(source);
        const after = await revision(next);
        const changed = before === 'unknown' || before !== after;
        if (changed) {
          // Checked again: a launch may have begun during the download.
          if ((await usedBy(id)).some((item) => item.launching))
            throw failure('A launch of this project is in progress. Try again after it.', 409);
          const hadSource = await exists(source);
          if (hadSource) await fs.rename(source, previous);
          try {
            await fs.rename(next, source);
          } catch (error) {
            if (hadSource) await fs.rename(previous, source);
            throw error;
          }
          activity.record('project', project, `Updated from ${before} to ${after}.`);
        }
        return { changed, before, after };
      } finally {
        await fs.rm(next, { recursive: true, force: true });
        if (await exists(source))
          await fs.rm(previous, { recursive: true, force: true });
      }
    });

  const remove = (id) =>
    inTurn(async () => {
      const project = await find(id);
      const used = await usedBy(id);
      if (used.length)
        throw failure(
          `This project still has ${used.length} instance${used.length === 1 ? '' : 's'}. Remove ${used.length === 1 ? 'it' : 'them'} first.`,
          409,
        );
      await fs.rm(path.join(directory, id.slice('repository:'.length)), {
        recursive: true,
        force: true,
      });
      activity.record('project', project, 'Removed from the workspace. GitHub was not changed.');
    });

  return {
    add,
    list: () => listPublicRepositories(root),
    remove,
    suggest,
    update,
  };
}

module.exports = { createPublicRepositories, parseGitHubUrl };
