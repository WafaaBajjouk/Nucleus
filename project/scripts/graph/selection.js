export function initGraphSelection(state) {
  function selectProject(project) {
    state.selectedProject = project || null;
    state.projectNodes.forEach((node) =>
      node.setAttribute(
        'aria-pressed',
        String(node.dataset.project === project?.id),
      ),
    );
    if (!project) {
      state.details.textContent = 'No projects available.';
      return;
    }
    const source =
      project.source === 'github'
        ? `Public GitHub repository ${project.owner}/${project.name}`
        : 'Demo project';
    const deployment = !project.composeFile
      ? project.dockerfile
        ? 'Dockerfile found; a Compose file is generated at launch.'
        : 'No Dockerfile found; Nucleus can suggest one.'
      : project.launchable === false
        ? 'Compose found; launch is unavailable.'
        : `Compose: ${project.composeFile}.`;
    state.details.textContent = `${project.name} · ${project.version} · ${source}. ${project.description} ${deployment}`;
  }
  return { selectProject };
}
