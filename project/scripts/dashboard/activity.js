const labels = {
  launched: 'Launch requested',
  ready: 'Ready',
  stopped: 'Stopped',
  started: 'Started again',
  checked: 'Check passed',
  failed: 'Problem',
  removed: 'Removed',
  project: 'Project',
  cancelled: 'Launch cancelled',
};

export function initActivity() {
  const list = document.querySelector('#activity-list');
  const status = document.querySelector('#activity-status');
  const more = document.querySelector('#activity-more');
  let shown = 10;
  let last = '';

  function render(events) {
    // Redraw only when something changed, so reading is not interrupted.
    const now = JSON.stringify([shown, events]);
    if (now === last) return;
    last = now;
    list.replaceChildren(
      ...events.slice(0, shown).map((event) => {
        const row = document.createElement('li');
        row.className = `activity-row ${event.kind}`;
        const time = document.createElement('time');
        time.setAttribute('datetime', event.at);
        time.textContent = new Date(event.at).toLocaleString();
        const text = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${event.name} · ${labels[event.kind] || event.kind}`;
        const detail = document.createElement('small');
        detail.textContent = event.detail;
        text.append(title, detail);
        row.append(time, text);
        return row;
      }),
    );
    more.hidden = events.length <= shown;
    status.textContent = events.length ? '' : 'Nothing has happened yet.';
    status.hidden = Boolean(events.length);
  }

  async function refresh() {
    try {
      const response = await fetch('/api/activity', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load activity.');
      render(result);
    } catch (error) {
      status.hidden = false;
      status.textContent = `${error.message} Activity will retry automatically.`;
      last = '';
    }
    timer = setTimeout(refresh, 5000);
  }

  let timer;
  more.addEventListener('click', () => {
    shown += 20;
    clearTimeout(timer);
    return refresh();
  });
  window.addEventListener('pagehide', () => clearTimeout(timer));
  return refresh();
}
