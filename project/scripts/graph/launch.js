function statusLabel(instance) {
  if (instance.runtimeStatus === 'up') return 'Up';
  if (instance.runtimeStatus === 'down') return 'Not up';
  if (instance.runtimeStatus === 'failed') return 'Failed';
  if (instance.runtimeStatus === 'starting') return 'Starting';
  return 'Unknown';
}

function canLaunch(project) {
  return (
    Boolean(project?.composeFile || project?.dockerfile) &&
    project.launchable !== false
  );
}

// Naming the target on the button keeps the launched project explicit
// (Checkpoint C, risk 2: wrong project selected).
function launchLabel(project) {
  return project ? `Launch ${project.name}` : 'Launch project';
}

export function initGraphLaunch(state) {
  const launch = state.tooltipLaunch;
  const status = state.tooltipLaunchStatus;
  const list = document.querySelector('#graph-instance-list');
  let busy = false;
  let loading = false;
  // Kept until the server answers, so a retry after a lost answer reuses it
  // and cannot start a second instance.
  let pendingLaunch = null;
  let timer;
  state.dockerReady = false;

  function render(instances) {
    state.instances = instances;
    for (const node of state.projectNodes) {
      const related = instances.filter(
        (instance) => instance.projectId === node.dataset.project,
      );
      const upCount = related.filter(
        (instance) => instance.runtimeStatus === 'up',
      ).length;
      const downCount = related.filter((instance) =>
        ['down', 'failed'].includes(instance.runtimeStatus),
      ).length;
      const startingCount = related.filter(
        (instance) => instance.runtimeStatus === 'starting',
      ).length;
      const unknownCount = related.filter(
        (instance) => instance.runtimeStatus === 'unknown',
      ).length;
      node.title = related
        .map(
          (instance) =>
            `${instance.image || 'Image building'} · ${statusLabel(instance)} · health: ${instance.health || 'unknown'}${instance.url ? ` · ${instance.url}` : ''}`,
        )
        .join('\n');
      node.classList.toggle('has-running-instance', upCount > 0);
      node.classList.toggle(
        'has-stopped-instance',
        downCount > 0 && upCount === 0,
      );
      let indicator = node.querySelector('.node-runtime');
      if (!indicator) {
        indicator = document.createElement('span');
        indicator.className = 'node-runtime';
        indicator.setAttribute('aria-hidden', 'true');
        node.append(indicator);
      }
      const nodeStatus = upCount
        ? 'up'
        : startingCount
          ? 'starting'
          : unknownCount
            ? 'unknown'
            : related.length
              ? 'down'
              : 'empty';
      indicator.className = `node-runtime ${nodeStatus}`;
      indicator.textContent = upCount
        ? `● ${upCount} up${startingCount ? ` · ${startingCount} starting` : ''}`
        : startingCount
          ? `● ${startingCount} starting`
          : unknownCount
            ? '● Status unknown'
            : related.length
              ? '● Not up'
              : '● Not running';
      node.setAttribute(
        'aria-label',
        `${node.querySelector('strong').textContent}: ${
          upCount
            ? `${upCount} instance${upCount === 1 ? '' : 's'} up`
            : startingCount
              ? `${startingCount} starting`
              : unknownCount
                ? 'status unavailable'
                : related.length
                  ? 'not up'
                  : 'not running'
        }`,
      );
    }

    const projectId = (state.tooltipProject || state.selectedProject)?.id;
    const selected = instances.filter(
      (instance) => instance.projectId === projectId,
    );
    const ready = selected.find(
      (instance) => instance.runtimeStatus === 'up' && instance.url,
    );
    state.tooltipAppLink.href = ready?.url || '';
    state.tooltipAppLink.hidden = !ready;
    if (ready) {
      status.textContent = `${ready.name} is ready.`;
    } else {
      const starting = selected.find(
        (instance) => instance.runtimeStatus === 'starting',
      );
      const failed = selected.find(
        (instance) => instance.runtimeStatus === 'failed',
      );
      if (starting) status.textContent = `${starting.name} is starting.`;
      else if (failed) status.textContent = failed.message;
    }
    list.replaceChildren(
      ...selected.map((instance) => {
        const row = document.createElement('li');
        row.className = 'instance-row';
        const dot = document.createElement('span');
        dot.className = `instance-dot ${instance.runtimeStatus}`;
        dot.setAttribute('aria-hidden', 'true');
        const details = document.createElement('div');
        details.className = 'instance-details';
        const name = document.createElement('strong');
        name.textContent = `${instance.name} · ${statusLabel(instance)}`;
        const meta = document.createElement('span');
        meta.textContent = `${instance.image || 'Image building'} · ${instance.message || ''}`;
        details.append(name, meta);
        row.append(dot, details);
        if (instance.runtimeStatus === 'up' && instance.url) {
          const open = document.createElement('a');
          open.className = 'instance-open';
          open.href = instance.url;
          open.target = '_blank';
          open.rel = 'noopener noreferrer';
          open.textContent = 'Open app ↗';
          row.append(open);
        }
        return row;
      }),
    );
  }

  state.onSelectionChange = () => {
    render(state.instances || []);
  };
  state.onDockerReadinessChange = (readiness) => {
    state.dockerReady = readiness.ready;
    launch.disabled =
      busy || !canLaunch(state.tooltipProject) || !readiness.ready;
    if (busy || !canLaunch(state.tooltipProject)) return;
    status.textContent = readiness.ready
      ? `Launch ${state.tooltipProject.name}.${state.tooltipProject.source === 'github' ? ' Review repository code before running it in Docker.' : ''}`
      : readiness.message;
  };
  state.onTooltipProjectChange = (project) => {
    state.tooltipProject = project;
    if (!busy) launch.textContent = launchLabel(project);
    launch.disabled = busy || !canLaunch(project) || !state.dockerReady;
    const needsFile = Boolean(
      project &&
        !project.damaged &&
        !project.composeFile &&
        !project.dockerfile,
    );
    launch.hidden = needsFile;
    state.tooltipSuggestLink.hidden = !needsFile;
    state.tooltipSuggestLink.href = needsFile
      ? `suggest.html?project=${encodeURIComponent(project.id)}`
      : '';
    status.textContent = project
      ? canLaunch(project)
        ? state.dockerReady
          ? `Launch ${project.name}.${project.source === 'github' ? ' Review repository code before running it in Docker.' : ''}`
          : 'Docker is not ready. See the setup status below.'
        : project.damaged
          ? 'This project is damaged and cannot be launched.'
          : 'This project has no Dockerfile yet.'
      : 'Hover over or focus a project to see its launch action.';
    render(state.instances || []);
  };
  state.onInstancesUpdate = render;

  async function refresh() {
    if (loading) return;
    loading = true;
    clearTimeout(timer);
    try {
      const response = await fetch('/api/instances', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || 'Could not load instance status.');
      render(result);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      loading = false;
      timer = setTimeout(refresh, 2500);
    }
  }

  launch.addEventListener('click', async () => {
    const project = state.tooltipProject;
    if (busy || !canLaunch(project) || !state.dockerReady) return;
    busy = true;
    launch.disabled = true;
    launch.textContent = 'Starting…';
    status.textContent = `Building and starting ${project.name}…`;
    if (pendingLaunch?.projectId !== project.id)
      pendingLaunch = { projectId: project.id, requestId: crypto.randomUUID() };
    try {
      const response = await fetch('/api/instances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingLaunch),
      });
      pendingLaunch = null;
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || 'Could not start project.');
      status.textContent = `${project.name} is building. Status will update here.`;
      await refresh();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      launch.textContent = launchLabel(state.tooltipProject);
      launch.disabled = !canLaunch(state.tooltipProject) || !state.dockerReady;
    }
  });

  window.addEventListener('pagehide', () => clearTimeout(timer));
  state.onTooltipProjectChange(state.tooltipProject);
  refresh();
}
