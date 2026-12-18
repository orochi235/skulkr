import type { IconTable } from '@weasel-js/icons';
import { icons as uiIcons } from '@weasel-js/ui/icons';

/** The glyphs ui lacks, drawn on its 20×20 frame and stroke: a beaker, an experiment's job,
 *  and a circled check, the defects an area has ever had fixed. */
const dashboardIcons: IconTable = {
  namespace: 'skulkr-dashboard',
  owner: 'skulkr-dashboard',
  icons: {
    beaker: { body: '<path d="M7.5 2.75h5M8.5 2.75v5.5L4.2 15.6a1.1 1.1 0 0 0 .95 1.65h9.7a1.1 1.1 0 0 0 .95-1.65L11.5 8.25v-5.5"/><path d="M6.1 12.5h7.8" stroke-width="1"/>', group: 'Status', tags: ['experiment'] },
    // ui's check at 0.72 in a circle: at 15 px it is as wide as ui's own at 11, and its stroke as heavy.
    checkCircle: { body: '<g stroke-width="1.1"><circle cx="10" cy="10" r="8.75"/><path d="M5.93 10.4 8.58 13.05 14.08 6.95"/></g>', group: 'Status', tags: ['fixed', 'lifetime'] },
  },
};

/** The glyph tables the dashboard draws from: ui's, and its own. */
export const ICONS = [uiIcons, dashboardIcons];
