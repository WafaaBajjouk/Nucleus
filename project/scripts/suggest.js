import { initSidebarNavigation } from './sidebar-navigation.js';

export function initSuggest() {
  const node = (name) => document.querySelector(`#suggest-${name}`);
  const projectId = new URLSearchParams(window.location.search).get('project');
  const [form, status, port, start, approve, launch, preview] = [
    'form',
    'status',
    'port',
    'start',
    'approve',
    'launch',
    'preview',
  ].map(node);
  let shown = null;
  let busy = false;
  let requestId = null;

  // Approval belongs to the exact text on screen: any change withdraws it.
  function update() {
    const same =
      shown && Number(port.value) === shown.port && start.value === shown.start;
    if (!same) approve.checked = false;
    approve.disabled = busy || !same;
    launch.disabled = busy || !same || !approve.checked;
    preview.disabled = busy || Boolean(same);
  }

  async function send(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Something went wrong.');
    return result;
  }

  async function suggest(changes = {}) {
    busy = true;
    update();
    try {
      const result = await send(
        `/api/projects/${encodeURIComponent(projectId)}/suggestion`,
        changes,
      );
      if (!result.supported) {
        shown = null;
        form.hidden = true;
        status.textContent = `${result.name} cannot be started: ${result.reason}`;
        return;
      }
      shown = result;
      requestId = null;
      node('title').textContent = `Suggested Dockerfile for ${result.name}`;
      node('type').textContent = result.type;
      node('reasons').replaceChildren(
        ...result.reasons.map((reason) => {
          const item = document.createElement('li');
          item.textContent = reason;
          return item;
        }),
      );
      port.value = String(result.port);
      start.value = result.start;
      node('dockerfile').textContent = result.dockerfile;
      approve.checked = false;
      form.hidden = false;
      status.textContent = 'Read the suggestion, then approve it to launch.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      update();
    }
  }

  port.addEventListener('input', update);
  start.addEventListener('input', update);
  approve.addEventListener('change', update);
  preview.addEventListener('click', () => {
    const changes = { port: Number(port.value) };
    // Keep the app's usual command in step with a new port, unless edited.
    if (shown && start.value !== shown.start) changes.start = start.value;
    else if (shown?.edited) changes.start = start.value;
    return suggest(changes).then(() => {
      if (shown) shown.edited = 'start' in changes;
    });
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || launch.disabled) return;
    busy = true;
    update();
    status.textContent = 'Starting…';
    requestId ??= crypto.randomUUID();
    try {
      const { sha256 } = shown;
      await send('/api/instances', {
        projectId,
        requestId,
        approval: { port: shown.port, start: shown.start, sha256 },
      });
      requestId = null;
      form.hidden = true;
      node('dashboard').hidden = false;
      status.textContent = 'Approved. Your app is being built.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      update();
    }
  });
  return suggest();
}

if (typeof window !== 'undefined' && window.location.pathname.endsWith('/suggest.html')) {
  initSidebarNavigation();
  document.querySelector('[data-page-title]').textContent = 'Suggest a Dockerfile';
  initSuggest();
}
