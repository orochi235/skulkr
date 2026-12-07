import type { IconTable } from '@weasel-js/icons';
import { icons as uiIcons } from '@weasel-js/ui/icons';

/** The glyphs ui lacks, drawn on its 20×20 frame and stroke: a beaker, an experiment's job. */
const dashboardIcons: IconTable = {
  namespace: 'skulkr-dashboard',
  owner: 'skulkr-dashboard',
  icons: {
    beaker: { body: '<path d="M7.5 2.75h5M8.5 2.75v5.5L4.2 15.6a1.1 1.1 0 0 0 .95 1.65h9.7a1.1 1.1 0 0 0 .95-1.65L11.5 8.25v-5.5"/><path d="M6.1 12.5h7.8" stroke-width="1"/>', group: 'Status', tags: ['experiment'] },
  },
};

/** The glyph tables the dashboard draws from: ui's, and its own. */
export const ICONS = [uiIcons, dashboardIcons];
