import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AreaFilesUrl } from './areaFilesContext';
import { WhereRefs } from './WhereRefs';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const WHERE = 'src/store/wrap.ts:174 (stackNodes), src/store/wrap.ts:281 (moveIntoWrapper)';

describe('WhereRefs', () => {
  it('shows each place as its file name and line, the whole text on hover', () => {
    const { container } = render(<WhereRefs text={WHERE} />);
    expect([...container.children].map((c) => c.textContent)).toEqual(['wrap.ts:174', 'wrap.ts:281']);
    expect(container.firstElementChild!.getAttribute('title')).toBe(WHERE);
  });

  it('opens the whole path at its line on a click', () => {
    const fetched = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetched);
    render(<AreaFilesUrl.Provider value={{ files: (id) => id, open: (path, line) => `/open?${path}@${line}` }}><WhereRefs text={WHERE} /></AreaFilesUrl.Provider>);
    fireEvent.click(screen.getAllByRole('button')[1]!);
    expect(fetched).toHaveBeenCalledWith('/open?src/store/wrap.ts@281', { method: 'POST' });
  });
});
