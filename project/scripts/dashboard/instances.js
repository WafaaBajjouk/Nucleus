function createStatusDot(status) {
  const dot = document.createElement('span');
  dot.className = `instance-dot ${status}`;
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

function createSegment(status, count, total, label) {
  if (!count) return null;
  const segment = document.createElement('span');
  segment.className = `chart-segment ${status}`;
  segment.style.flexBasis = `${(count / total) * 100}%`;
  segment.title = `${count} ${label}`;
  return segment;
}

// "25.45MiB / 1.914GiB" -> 25.45 (MiB). Unknown text -> null.
function memoryMiB(usage) {
  const match = String(usage || '').match(/^([\d.]+)\s*([KMG]i?B|B)/i);
  if (!match) return null;
  const factor = {
    b: 1 / 1048576,
    kb: 1000 / 1048576,
    kib: 1 / 1024,
    mb: 1e6 / 1048576,
    mib: 1,
    gb: 1e9 / 1048576,
    gib: 1024,
  }[match[2].toLowerCase()];
  return factor ? Number.parseFloat(match[1]) * factor : null;
}

// One bar per running app, largest first; the value is printed beside the
// bar and the row shows a tooltip on hover or keyboard focus.
// `floor` keeps near-zero values from stretching to a full bar.
function renderUsage(list, rows, { format, empty, floor }) {
  if (!list) return;
  if (!rows.length) {
    const note = document.createElement('li');
    note.className = 'usage-empty';
    note.textContent = empty;
    list.replaceChildren(note);
    return;
  }
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((row) => row.value), floor);
  list.replaceChildren(
    ...sorted.slice(0, 6).map((row) => {
      const item = document.createElement('li');
      item.className = 'usage-row';
      item.tabIndex = 0;
      item.setAttribute('aria-label', `${row.label}: ${format(row.value)}`);
      const name = document.createElement('span');
      name.className = 'usage-name';
      name.textContent = row.label;
      const track = document.createElement('span');
      track.className = 'usage-track';
      const fill = document.createElement('span');
      fill.className = 'usage-fill';
      fill.style.width = `${Math.max((row.value / max) * 100, row.value > 0 ? 2 : 0)}%`;
      track.append(fill);
      const value = document.createElement('span');
      value.className = 'usage-value';
      value.textContent = format(row.value);
      const tip = document.createElement('span');
      tip.className = 'usage-tip';
      tip.setAttribute('role', 'tooltip');
      tip.textContent = row.tip;
      item.append(name, track, value, tip);
      return item;
    }),
    ...(sorted.length > 6
      ? [
          Object.assign(document.createElement('li'), {
            className: 'usage-empty',
            textContent: `+${sorted.length - 6} more running`,
          }),
        ]
      : []),
  );
}

const groups = {
  all: () => true,
  running: (instance) => ['up', 'starting'].includes(instance.runtimeStatus),
  stopped: (instance) => ['down', 'failed'].includes(instance.runtimeStatus),
};

const launchSteps = [
  'Checking Docker',
  'Checking the project configuration',
  'Building the image and waiting for the health check',
  'Reading the app address',
];

function progressText({ progress, createdAt }) {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(createdAt)) / 1000));
  return progress.cancelling
    ? `Cancelling and cleaning up… · ${seconds} s`
    : `Step ${progress.step} of ${launchSteps.length} · ${launchSteps[progress.step - 1]} · ${seconds} s`;
}

export function initInstanceOverview() {
  const list = document.querySelector('#instance-list');
  const status = document.querySelector('#instance-status');
  const chart = document.querySelector('#instance-chart');
  let loading = false;
  let timer;
  let lastInstances = [];
  let filter = 'all';
  let cleaning = false;
  const filterButtons = Object.keys(groups)
    .map((name) => [name, document.querySelector(`#filter-${name}`)])
    .filter(([, button]) => button);
  const removeStopped = document.querySelector('#remove-stopped');

  function renderTools(instances) {
    for (const [name, button] of filterButtons) {
      const title = name[0].toUpperCase() + name.slice(1);
      button.textContent = `${title} (${instances.filter(groups[name]).length})`;
      button.setAttribute('aria-pressed', String(name === filter));
    }
    if (!removeStopped) return;
    const count = instances.filter(groups.stopped).length;
    removeStopped.hidden = !count;
    removeStopped.disabled = cleaning;
    removeStopped.textContent = cleaning
      ? 'Removing…'
      : `Remove stopped (${count})`;
  }

  for (const [name, button] of filterButtons)
    button.addEventListener('click', () => {
      filter = name;
      render(lastInstances);
    });

  removeStopped?.addEventListener('click', async () => {
    // Only what the user saw and confirmed is sent, not what stops later.
    const chosen = lastInstances.filter(groups.stopped);
    if (cleaning || !chosen.length) return;
    const names = new Map();
    for (const { name } of chosen) names.set(name, (names.get(name) || 0) + 1);
    const summary = [...names].map(([name, n]) => `${name} × ${n}`).join(', ');
    if (
      !window.confirm(
        `Remove ${chosen.length} stopped instance${chosen.length === 1 ? '' : 's'} and permanently delete their containers and data?\n\n${summary}`,
      )
    )
      return;
    cleaning = true;
    renderTools(lastInstances);
    let outcome;
    try {
      const response = await fetch('/api/instances/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: chosen.map(({ id }) => id) }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || 'Could not remove the instances.');
      outcome = `${result.removed.length} removed.`;
      if (result.kept.length) {
        const reasons = [...new Set(result.kept.map(({ reason }) => reason))];
        outcome += ` ${result.kept.length} kept: ${reasons.join(' ')}`;
      }
    } catch (error) {
      outcome = error.message;
    }
    cleaning = false;
    renderTools(lastInstances);
    await refresh();
    status.textContent = outcome;
  });
  // Open log panels survive the periodic re-render: id -> latest result.
  const openLogs = new Map();
  // Latest log line per running app, loaded in the background so the
  // dashboard is filled without slowing the list: id -> { line, at }.
  const logPreview = new Map();

  function lastLine(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((line) => line.replace(/^[\w.-]+\s+\|\s?/, '').trim())
      .filter(Boolean);
    return lines.at(-1) || 'No output yet.';
  }

  async function loadPreviews(instances) {
    const due = instances.filter(
      (instance) =>
        instance.runtimeStatus === 'up' &&
        Date.now() - (logPreview.get(instance.id)?.at || 0) > 30000,
    );
    if (!due.length) return;
    await Promise.all(
      due.map(async (instance) => {
        const result = await loadLogs(instance.id);
        logPreview.set(instance.id, {
          line: result.error ? null : lastLine(result.text),
          at: Date.now(),
        });
      }),
    );
    render(lastInstances);
  }

  async function loadLogs(id) {
    try {
      const response = await fetch(`/api/instances/${id}/logs`, {
        cache: 'no-store',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load logs.');
      return result;
    } catch (error) {
      return { error: error.message };
    }
  }

  function logPanel(result) {
    const panel = document.createElement('pre');
    panel.className = 'instance-logs';
    panel.textContent = !result
      ? 'Loading logs…'
      : result.error
        ? result.error
        : `${result.source === 'launch' ? 'Saved at launch:\n' : ''}${
            result.truncated ? '…\n' : ''
          }${result.text || 'No output yet.'}`;
    return panel;
  }

  function render(instances) {
    lastInstances = instances;
    const running = instances.filter((instance) => instance.runtimeStatus === 'up');
    const measured = running.filter((instance) => instance.metrics);
    const label = (instance) =>
      `${instance.name}${instance.url ? ` :${instance.url.split(':').pop()}` : ''}`;
    const tip = (instance) =>
      `${label(instance)} · CPU ${
        instance.metrics.cpuPercent == null
          ? 'unavailable'
          : `${instance.metrics.cpuPercent.toFixed(1)}%`
      } · Memory ${instance.metrics.memoryUsage || 'unavailable'}`;
    const empty = running.length
      ? 'Measuring resource usage…'
      : 'No app is running.';
    renderUsage(
      document.querySelector('#usage-cpu'),
      measured
        .filter((instance) => instance.metrics.cpuPercent != null)
        .map((instance) => ({
          label: label(instance),
          value: instance.metrics.cpuPercent,
          tip: tip(instance),
        })),
      { format: (value) => `${value.toFixed(1)}%`, empty, floor: 5 },
    );
    renderUsage(
      document.querySelector('#usage-memory'),
      measured
        .map((instance) => ({
          label: label(instance),
          value: memoryMiB(instance.metrics.memoryUsage),
          tip: tip(instance),
        }))
        .filter((row) => row.value != null),
      {
        format: (value) =>
          value >= 1024 ? `${(value / 1024).toFixed(2)} GiB` : `${value.toFixed(1)} MiB`,
        empty,
        floor: 64,
      },
    );
    const counts = {
      up: instances.filter((instance) => instance.runtimeStatus === 'up')
        .length,
      down: instances.filter((instance) =>
        ['down', 'failed'].includes(instance.runtimeStatus),
      ).length,
      starting: instances.filter(
        (instance) => instance.runtimeStatus === 'starting',
      ).length,
      unknown: instances.filter(
        (instance) => instance.runtimeStatus === 'unknown',
      ).length,
    };
    const total = instances.length;
    document.querySelector('#instances-up').textContent = counts.up;
    document.querySelector('#instances-down').textContent = counts.down;
    document.querySelector('#instances-unknown').textContent = counts.unknown;
    document.querySelector('#instances-starting').textContent = counts.starting;
    document.querySelector('#instances-total').textContent = total;

    chart.replaceChildren(
      ...[
        createSegment('up', counts.up, total, 'up'),
        createSegment('down', counts.down, total, 'not up'),
        createSegment('unknown', counts.unknown, total, 'unknown'),
        createSegment('starting', counts.starting, total, 'starting'),
      ].filter(Boolean),
    );
    chart.setAttribute(
      'aria-label',
      `${counts.up} up, ${counts.down} not up, ${counts.starting} starting, ${counts.unknown} unknown, ${total} total`,
    );

    renderTools(instances);
    const visible = instances.filter(groups[filter]);
    if (!total) {
      list.replaceChildren();
      status.textContent = 'No instances have been recorded yet.';
      return;
    }

    if (!visible.length) {
      const note = document.createElement('li');
      note.className = 'usage-empty';
      note.textContent = `No ${filter} instances.`;
      list.replaceChildren(note);
      return;
    }

    list.replaceChildren(
      ...visible.map((instance) => {
        const row = document.createElement('li');
        row.className = 'instance-row';
        const label =
          instance.runtimeStatus === 'up'
            ? 'Up'
            : instance.runtimeStatus === 'down'
              ? instance.status === 'stopped'
                ? 'Stopped'
                : 'Not up'
              : instance.runtimeStatus === 'failed'
                ? 'Failed'
                : instance.runtimeStatus === 'starting'
                  ? 'Starting'
                  : 'Unknown';
        row.append(createStatusDot(instance.runtimeStatus));
        const details = document.createElement('div');
        details.className = 'instance-details';
        const name = document.createElement('strong');
        name.textContent = instance.name;
        const meta = document.createElement('span');
        const date = instance.createdAt
          ? new Date(instance.createdAt).toLocaleString()
          : 'Launch time unavailable';
        meta.textContent = `${instance.image || 'Container image'} · ${date}`;
        details.append(name, meta);
        if (instance.runtimeStatus === 'up') {
          const metrics = document.createElement('div');
          metrics.className = 'instance-resource-metrics';
          const cpu = document.createElement('span');
          cpu.textContent =
            instance.metrics?.cpuPercent == null
              ? 'CPU unavailable'
              : `CPU ${instance.metrics.cpuPercent.toFixed(1)}%`;
          const memory = document.createElement('span');
          memory.textContent = instance.metrics?.memoryUsage
            ? `Memory ${instance.metrics.memoryUsage}`
            : 'Memory unavailable';
          metrics.append(cpu, memory);
          details.append(metrics);
          if (instance.metricsMessage) {
            const note = document.createElement('small');
            note.className = 'instance-message';
            note.textContent = instance.metricsMessage;
            details.append(note);
          }
        }
        if (instance.message) {
          const message = document.createElement('small');
          message.className = 'instance-message';
          message.textContent = instance.progress
            ? progressText(instance)
            : instance.message;
          details.append(message);
        }
        if (instance.lastCheck) {
          const check = document.createElement('small');
          check.className = `instance-check ${instance.lastCheck.passed ? 'passed' : 'failed'}`;
          const time = new Date(instance.lastCheck.checkedAt).toLocaleTimeString();
          check.textContent = `${instance.lastCheck.passed ? 'Check passed' : 'Check failed'} · ${instance.lastCheck.checks
            .map((item) => `${item.passed ? '✓' : '✗'} ${item.name}: ${item.detail}`)
            .join(' · ')} · ${time}`;
          details.append(check);
        }
        const preview = logPreview.get(instance.id)?.line;
        if (
          preview &&
          instance.runtimeStatus === 'up' &&
          !openLogs.has(instance.id)
        ) {
          const line = document.createElement('small');
          line.className = 'instance-log-line';
          line.textContent = `› ${preview}`;
          details.append(line);
        }
        if (openLogs.has(instance.id))
          details.append(logPanel(openLogs.get(instance.id)));
        row.append(details);
        const badge = document.createElement('span');
        badge.className = `instance-badge ${instance.runtimeStatus}`;
        badge.append(createStatusDot(instance.runtimeStatus));
        badge.append(document.createTextNode(label));
        if (instance.runtimeStatus === 'up' && instance.health !== 'unknown') {
          const health = document.createElement('small');
          health.className = `instance-health ${instance.health}`;
          health.textContent = instance.health;
          badge.append(health);
        }
        row.append(badge);
        if (instance.runtimeStatus === 'up' && instance.url) {
          const open = document.createElement('a');
          open.className = 'instance-open';
          open.href = instance.url;
          open.target = '_blank';
          open.rel = 'noopener noreferrer';
          open.textContent = 'Open app ↗';
          row.append(open);
        }
        const action =
          instance.runtimeStatus === 'up' && instance.status === 'ready'
            ? 'stop'
            : instance.runtimeStatus === 'down' &&
                ['stopped', 'ready'].includes(instance.status)
              ? 'start'
              : null;
        if (action) {
          const control = document.createElement('button');
          control.className = 'instance-control';
          control.type = 'button';
          control.textContent = action === 'stop' ? 'Stop' : 'Start';
          control.addEventListener('click', async () => {
            control.disabled = true;
            control.textContent =
              action === 'stop' ? 'Stopping…' : 'Starting…';
            try {
              const response = await fetch(
                `/api/instances/${instance.id}/${action}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: '{}',
                },
              );
              const result = await response.json();
              if (!response.ok)
                throw new Error(result.error || `Could not ${action} instance.`);
              status.textContent = `${instance.name}: ${result.message}`;
            } catch (error) {
              status.textContent = error.message;
            }
            await refresh();
          });
          row.append(control);
        }
        if (instance.runtimeStatus === 'up' && instance.status === 'ready') {
          const verify = document.createElement('button');
          verify.className = 'instance-verify';
          verify.type = 'button';
          verify.textContent = 'Verify';
          verify.addEventListener('click', async () => {
            verify.disabled = true;
            verify.textContent = 'Checking…';
            try {
              const response = await fetch(`/api/instances/${instance.id}/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || 'Could not run the check.');
              status.textContent = `${instance.name}: ${result.passed ? 'check passed' : 'check failed'}.`;
            } catch (error) {
              status.textContent = error.message;
            }
            await refresh();
          });
          row.append(verify);
        }
        const logsButton = document.createElement('button');
        logsButton.className = 'instance-logs-toggle';
        logsButton.type = 'button';
        logsButton.textContent = openLogs.has(instance.id)
          ? 'Hide logs'
          : 'Logs';
        logsButton.setAttribute('aria-expanded', String(openLogs.has(instance.id)));
        logsButton.addEventListener('click', async () => {
          if (openLogs.has(instance.id)) {
            openLogs.delete(instance.id);
            render(lastInstances);
            return;
          }
          openLogs.set(instance.id, null);
          render(lastInstances);
          openLogs.set(instance.id, await loadLogs(instance.id));
          if (openLogs.has(instance.id)) render(lastInstances);
        });
        row.append(logsButton);
        if (instance.progress) {
          const cancel = document.createElement('button');
          cancel.className = 'instance-cancel instance-control';
          cancel.type = 'button';
          cancel.textContent = 'Cancel';
          cancel.disabled = instance.progress.cancelling;
          cancel.addEventListener('click', async () => {
            cancel.disabled = true;
            cancel.textContent = 'Cancelling…';
            let outcome;
            try {
              const response = await fetch(`/api/instances/${instance.id}/cancel`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
              });
              const result = await response.json();
              if (!response.ok)
                throw new Error(result.error || 'Could not cancel the launch.');
              outcome = `${instance.name}: ${result.message}`;
            } catch (error) {
              outcome = error.message;
            }
            await refresh();
            status.textContent = outcome;
          });
          row.append(cancel);
          return row;
        }
        const remove = document.createElement('button');
        remove.className = 'instance-remove';
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.addEventListener('click', async () => {
          if (
            !window.confirm(
              `Remove ${instance.name} and permanently delete its container and data?`,
            )
          )
            return;
          remove.disabled = true;
          try {
            const response = await fetch(`/api/instances/${instance.id}`, {
              method: 'DELETE',
            });
            const result = await response.json();
            if (!response.ok)
              throw new Error(result.error || 'Could not remove instance.');
            status.textContent = `${instance.name} and its data were removed.`;
            await refresh();
          } catch (error) {
            status.textContent = error.message;
            remove.disabled = false;
          }
        });
        row.append(remove);
        return row;
      }),
    );
    status.textContent = `${total} instance${total === 1 ? '' : 's'} · state checked with Docker`;
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    clearTimeout(timer);
    list.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/instances', {
        cache: 'no-store',
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || 'Could not load instance status.');
      for (const id of openLogs.keys())
        if (result.some((instance) => instance.id === id))
          openLogs.set(id, await loadLogs(id));
        else openLogs.delete(id);
      render(result);
      loadPreviews(result);
    } catch (error) {
      status.textContent = `${error.message} Instance status will retry automatically.`;
    } finally {
      list.setAttribute('aria-busy', 'false');
      loading = false;
      timer = setTimeout(refresh, 3000);
    }
  }

  window.addEventListener('pagehide', () => clearTimeout(timer));
  return refresh();
}
