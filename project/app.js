import { initProjectCatalogue } from './scripts/dashboard/projects.js';
import { initInstanceOverview } from './scripts/dashboard/instances.js';
import { initActivity } from './scripts/dashboard/activity.js';
import { initDockerReadiness } from './scripts/docker-readiness.js';
import { initSidebarNavigation } from './scripts/sidebar-navigation.js';

initSidebarNavigation();
initProjectCatalogue();
initInstanceOverview();
initActivity();
initDockerReadiness();
