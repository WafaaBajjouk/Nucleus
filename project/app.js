import { initProjectCatalogue } from './scripts/dashboard/projects.js';
import { initInstanceOverview } from './scripts/dashboard/instances.js';
import { initActivity } from './scripts/dashboard/activity.js';
import { initDockerReadiness } from './scripts/docker-readiness.js';
import { initSidebarNavigation } from './scripts/sidebar-navigation.js';

initSidebarNavigation();
// Sections grow as their data arrives, so a linked one is found again after.
Promise.allSettled([
  initProjectCatalogue(),
  initInstanceOverview(),
  initActivity(),
]).then(() => {
  const id = window.location.hash.slice(1);
  if (id) document.getElementById(id)?.scrollIntoView();
});
initDockerReadiness();
