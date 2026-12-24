import { scopedIcon } from '@weasel-js/icons';

/** The dashboard's `icon()`: its own glyphs (`icons.ts`) by bare name, `icon('beaker')`, and every other qualified,
 *  `icon('ui:page')`. */
export const icon = scopedIcon<'beaker' | 'stethoscope' | `priority${1 | 2 | 3 | 4 | 5}`>('skulkr-dashboard');
