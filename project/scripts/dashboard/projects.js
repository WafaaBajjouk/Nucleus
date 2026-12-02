import { loadProjects } from '../../data/projects.js';

export function initProjectCatalogue() {
  const grid = document.querySelector('#project-list');
  const status = document.querySelector('#project-status');
  const search = document.querySelector('#project-search');
  const refresh = document.querySelector('#refresh-projects');
  let projects = [];
  let busy = false;

  async function change(project, { path = '', options, success }) {
    if (busy) return;
    busy = true;
    render();
    let outcome;
    try {
      const response = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}${path}`,
        options,
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || 'Could not change the project.');
      outcome = success(result);
    } catch (error) {
      outcome = error.message;
    }
    busy = false;
    await refreshProjects();
    status.textContent = outcome;
  }

  function actions(project) {
    const box = document.createElement('div');
    box.className = 'project-actions';
    const button = (text, run) => {
      const node = document.createElement('button');
      node.className = 'button';
      node.type = 'button';
      node.textContent = text;
      node.disabled = busy;
      node.setAttribute('aria-label', `${text} ${project.name}`);
      node.addEventListener('click', run);
      box.append(node);
    };
    if (project.url)
      button('Update', () =>
        change(project, {
          path: '/update',
          options: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          },
          success: (result) =>
            result.changed
              ? `${project.name} was updated. New launches use the new version.`
              : `${project.name} is already up to date.`,
        }),
      );
    button('Remove', () => {
      if (
        !window.confirm(
          `Remove ${project.name} from Nucleus?\n\nIts downloaded copy is deleted. GitHub is not changed.`,
        )
      )
        return undefined;
      return change(project, {
        options: { method: 'DELETE' },
        success: () => `${project.name} was removed.`,
      });
    });
    return box;
  }

  function render() {
    const query = search.value.trim().toLowerCase();
    const visible = projects.filter((project) =>
      `${project.name} ${project.description}`.toLowerCase().includes(query),
    );
    grid.replaceChildren(
      ...visible.map((project) => {
        const card = document.createElement('article');
        card.className = 'project-card';
        const icon = document.createElement('span');
        icon.className = 'project-icon';
        icon.textContent = project.name.slice(0, 1).toUpperCase();
        const name = document.createElement('h3');
        name.textContent = project.name;
        const description = document.createElement('p');
        description.textContent = project.description;
        const directory = document.createElement('small');
        directory.className = 'project-directory';
        directory.textContent =
          project.source === 'github'
            ? project.owner
              ? `GitHub · ${project.owner}/${project.name}`
              : 'GitHub'
            : 'Demo project';
        const footer = document.createElement('div');
        footer.className = 'project-footer';
        const version = document.createElement('code');
        version.textContent = project.version;
        const compose = document.createElement('span');
        compose.textContent = project.damaged
          ? 'Cannot be launched'
          : !project.composeFile
          ? project.dockerfile
            ? 'Dockerfile found · Compose generated at launch'
            : 'No Dockerfile · Nucleus can suggest one'
          : project.launchable === false
            ? 'Compose found · launch unavailable'
            : 'Compose found · launch available';
        const link = document.createElement('a');
        link.className = 'project-link';
        link.href = `graph.html?project=${encodeURIComponent(project.id)}`;
        link.textContent = 'View in graph →';
        footer.append(version, compose);
        card.append(icon, name, description, directory, footer);
        if (project.source === 'github') card.append(actions(project));
        if (
          !project.damaged &&
          !project.composeFile &&
          !project.dockerfile
        ) {
          const suggest = document.createElement('a');
          suggest.className = 'project-link';
          suggest.href = `suggest.html?project=${encodeURIComponent(project.id)}`;
          suggest.textContent = 'Suggest a Dockerfile →';
          card.append(suggest);
        }
        card.append(link);
        return card;
      }),
    );
    status.textContent = visible.length
      ? `${visible.length} project${visible.length === 1 ? '' : 's'}`
      : projects.length
        ? 'No projects match your search.'
        : 'No projects in the catalogue.';
  }

  async function refreshProjects() {
    refresh.disabled = true;
    search.disabled = true;
    grid.setAttribute('aria-busy', 'true');
    status.textContent = 'Loading projects…';
    try {
      projects = await loadProjects();
      document.querySelector('#project-total').textContent = projects.length;
      document.querySelector('#compose-total').textContent = projects.filter(
        (project) => project.composeFile,
      ).length;
      render();
    } catch (error) {
      status.textContent = `${error.message} Select Refresh to retry.`;
    } finally {
      refresh.disabled = false;
      search.disabled = false;
      grid.setAttribute('aria-busy', 'false');
    }
  }
  search.addEventListener('input', render);
  refresh.addEventListener('click', refreshProjects);
  return refreshProjects();
}
