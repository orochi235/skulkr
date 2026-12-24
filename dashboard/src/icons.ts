import type { IconTable } from '@weasel-js/icons';
import { icons as uiIcons } from '@weasel-js/ui/icons';
import { PRIORITY_GLYPHS } from './saturation/priorityShapes';

/** The glyphs ui lacks, drawn on its 20×20 frame and stroke: a beaker, an experiment's job, and a stethoscope, the
 *  triage stage's (Mike, 2026-12-21); and each priority's shape. */
const dashboardIcons: IconTable = {
  namespace: 'skulkr-dashboard',
  owner: 'skulkr-dashboard',
  icons: {
    beaker: { body: '<path d="M7.5 2.75h5M8.5 2.75v5.5L4.2 15.6a1.1 1.1 0 0 0 .95 1.65h9.7a1.1 1.1 0 0 0 .95-1.65L11.5 8.25v-5.5"/><path d="M6.1 12.5h7.8" stroke-width="1"/>', group: 'Status', tags: ['experiment'] },
    // Earpieces atop a U of tubing, its stem dipping in a shallow curve to the chestpiece at the right.
    stethoscope: { body: '<path d="M4.25 2.75h2M10.25 2.75h2M5.25 2.75v4.5a3 3 0 0 0 6 0v-4.5M8.25 10.25v3.75a3.75 2.5 0 0 0 7.5 0v-0.75"/><circle cx="15.75" cy="11.5" r="1.75"/>', group: 'Status', tags: ['triage'] },
    ...PRIORITY_GLYPHS,
  },
};

/** The glyph tables the dashboard draws from: ui's, and its own. */
export const ICONS = [uiIcons, dashboardIcons];
