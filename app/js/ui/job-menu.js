// Right-click (or long-press) on a job in a list.
import { navigate } from '../lib/router.js';
import { openMenu } from './menu.js';

export const duplicatePath = (job) => `/jobs/new?from=${job.id}`;
export const duplicateHref = (job) => `#${duplicatePath(job)}`;

export const jobMenu = (job) => (e) => {
  e.preventDefault();
  openMenu(e.clientX, e.clientY, [
    { label: 'Open job', icon: 'jobs', onClick: () => navigate(`/jobs/${job.id}`) },
    { label: 'Duplicate job', icon: 'duplicate', onClick: () => navigate(duplicatePath(job)) },
  ]);
};
