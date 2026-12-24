import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AreaSelectionProvider, areasIn, pickOfSelection, selectionOf, toggled } from './areaSelection';
import { areaSetPickOf, groupPickOf } from './groupPick';
import { Pick } from './PickRow';
import { pressedIn, useQueueSelection } from './useQueueSelection';

afterEach(cleanup);
const shift = { shiftKey: true, metaKey: false, ctrlKey: false, altKey: false };

describe("the page's selection of areas", () => {
  it('is read off the pick: one area, a set, and none by itself for a group, a split or every area', () => {
    expect(areasIn('a')).toEqual(['a']);
    expect(areasIn(areaSetPickOf('fix run 7', ['a', 'b']))).toEqual(['a', 'b']);
    expect([null, '*', groupPickOf('ui'), 'split:a@1@2'].map(areasIn)).toEqual([[], [], [], []]);
  });

  it('toggles areas in and out, one left being that area and none no pick', () => {
    const both = pickOfSelection(toggled(['a'], ['b']));
    expect([...areasIn(both)].sort()).toEqual(['a', 'b']);
    expect(pickOfSelection(toggled(areasIn(both), ['b']))).toBe('a');
    expect(pickOfSelection(toggled(['a'], ['a']))).toBeNull();
    expect([...toggled(['a'], ['a', 'c']).ids]).toEqual(['a', 'c']);
  });

  it('keeps the anchor through the pick, so a second Shift range runs from where the first did', () => {
    const order = ['a', 'b', 'c', 'd'];
    const first = pickOfSelection(pressedIn(selectionOf(['b']), 'd', shift, order));
    expect([...areasIn(first)].sort()).toEqual(['b', 'c', 'd']);
    expect([...areasIn(pickOfSelection(pressedIn(selectionOf(areasIn(first)), 'a', shift, order)))].sort()).toEqual(['a', 'b']);
  });
});

function Queue({ name, order, picked, onPick }: { name: string; order: string[]; picked: string | null; onPick: (pick: string | null) => void }) {
  const { isSelected, press } = useQueueSelection({ picked, order, onPick });
  return <>{order.map((id) => <button key={id} type="button" aria-pressed={isSelected(id)} onClick={(e) => press(id, e)}>{`${name} ${id}`}</button>)}</>;
}

function Page() {
  const [picked, pick] = useState<string | null>(null);
  const ids = areasIn(picked);
  return (
    <AreaSelectionProvider value={{ ids, toggle: (t) => pick(pickOfSelection(toggled(ids, t))) }}>
      <Queue name="fix" order={['a', 'b']} picked={picked} onPick={pick} /><Queue name="delve" order={['b', 'c']} picked={picked} onPick={pick} />
      <ul><Pick area="c" onPick={pick} className="">landing c</Pick></ul>
    </AreaSelectionProvider>
  );
}

it('is one for every panel: a Cmd-click in any adds to what another selected', () => {
  render(<Page />);
  const on = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent);
  fireEvent.click(screen.getByText('fix a'));
  fireEvent.click(screen.getByText('delve b'), { metaKey: true });
  expect(on()).toEqual(['fix a', 'fix b', 'delve b']);
  fireEvent.click(screen.getByText('landing c'), { metaKey: true });
  expect(on()).toEqual(['fix a', 'fix b', 'delve b', 'delve c']);
  expect(screen.getByRole('listitem').className).toMatch(/picked/);
  fireEvent.click(screen.getByText('landing c'));
  expect(on()).toEqual(['delve c']);
});

it('takes no Ctrl-click on a Mac, which opens the context menu there', () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  render(<Page />);
  fireEvent.click(screen.getByText('fix a'));
  fireEvent.click(screen.getByText('delve c'), { ctrlKey: true });
  fireEvent.click(screen.getByText('landing c'), { ctrlKey: true });
  expect(screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['fix a']);
  vi.restoreAllMocks();
});
