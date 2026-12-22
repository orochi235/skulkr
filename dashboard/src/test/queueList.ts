import { within } from '@testing-library/react';

/** The queue list named `name`: a `grid` where its ItemList has a cut, a `listbox` before weasel's ui 2.2. */
export const queueListOf = (name: string, pane: HTMLElement = document.body): HTMLElement =>
  (within(pane).queryByRole('grid', { name }) ?? within(pane).getByRole('listbox', { name }));

/** Its rows, without the cut's own. */
export const queueRowsOf = (list: HTMLElement): HTMLElement[] =>
  [...list.querySelectorAll<HTMLElement>(":is([role='option'], [role='row'])[aria-selected]")];
