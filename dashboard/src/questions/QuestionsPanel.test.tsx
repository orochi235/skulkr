import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { WeaselProvider } from '@weasel-js/core';
import { renderWithIcons } from '@dash/test/icons';
import type { ScourQuestion, TriageQueueRow } from '@dash/saturation/saturation.types';
import { QuestionsPanel, type QuestionSelection, type QuestionsPanelProps } from './QuestionsPanel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const q = (area: string, id: string, extra: Partial<ScourQuestion> = {}): ScourQuestion =>
  ({ area, id, claim: `claim of ${area} ${id}, which goes on for a while`, where: `src/${id}.ts:12`, kind: 'question', run: 311, fixer: 'which way?', ask: null, ...extra });
const QUESTIONS = [q('core.store', 'D14'), q('core.store', 'D19', { kind: 'design-sized', run: null, fixer: null }), q('ui.Dial', 'D3', { kind: 'asked', run: null, fixer: null, ask: { why: 'changes the API', date: '2026-12-20T00:00:00.000Z' } })];
const TRIAGE: TriageQueueRow[] = [{ area: 'core.store', awaiting: 2, unread: 0, held: null }, { area: 'other', awaiting: 1, unread: 0, held: null, run: true }];

/** The panel with its selection kept as a page keeps it, `fetch` answering `answer`. */
function setUp(props: Partial<QuestionsPanelProps> = {}, answer: () => Response = () => new Response('{"ok":true}')) {
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal('fetch', fetched);
  const selected: QuestionSelection[] = [];
  function Host(extra: Partial<QuestionsPanelProps>) {
    const [selection, setSelection] = useState<QuestionSelection | null>({ area: 'core.store', ids: ['D14'] });
    return (
      <QuestionsPanel
        questions={QUESTIONS} triageQueue={TRIAGE} fixQueue={[]} priorityOf={() => 3}
        ruleUrl={(area, ids, ruling, why, where) => `/rule?${area}|${ids.join(',')}|${ruling}|${why}|${where ?? ''}`}
        triageUrl={(ids) => `/run?${ids.join(',')}`}
        selection={selection} onSelect={(s) => { selected.push(s!); setSelection(s); }} {...extra}
      />
    );
  }
  const view = renderWithIcons(<WeaselProvider><Host {...props} /></WeaselProvider>);
  const rerender = (extra: Partial<QuestionsPanelProps>) => view.rerender(<WeaselProvider><Host {...extra} /></WeaselProvider>);
  return { fetched, selected, rerender };
}
const list = () => screen.getByRole('listbox', { name: 'Questions' });
const rows = () => within(list()).getAllByRole('option');

describe('QuestionsPanel', () => {
  it('lists each area and its questions, a row its id, state, and the start of its claim', () => {
    setUp();
    expect(within(list()).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['core.store', 'ui.Dial']);
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^D14waitingclaim of core\.store D14/),
      expect.stringMatching(/^D19waitingclaim/),
      expect.stringMatching(/^D3triage askedclaim/),
    ]);
  });

  it('selects a row on a click', () => {
    const { selected } = setUp();
    fireEvent.click(rows()[2]!);
    expect(selected.at(-1)).toEqual({ area: 'ui.Dial', ids: ['D3'] });
  });

  it("shows the selected one's claim, where, run, and the fixer's words, or triage's reason", () => {
    setUp();
    const detail = screen.getByRole('region', { name: 'core.store D14' });
    expect(detail.textContent).toContain('claim of core.store D14');
    expect(detail.textContent).toContain('D14.ts:12');
    expect(detail.textContent).toContain('fix run 311');
    expect(detail.textContent).toContain('which way?');
    fireEvent.click(rows()[2]!);
    expect(screen.getByRole('region', { name: 'ui.Dial D3' }).textContent).toContain('changes the API');
  });

  it('asks for a ruling and a reason before Rule, and where for filed and fixed', () => {
    setUp();
    const rule = () => screen.getByRole('button', { name: 'Rule' }) as HTMLButtonElement;
    expect(rule().disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Dismiss' }));
    expect(rule().disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'by design' } });
    expect(rule().disabled).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: 'Filed' }));
    expect(rule().disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Filed in' }), { target: { value: 'docs/TODO.md' } });
    expect(rule().disabled).toBe(false);
  });

  it('rules by POST, moves to the next question, and hides the ruled one until the list drops it', async () => {
    const { fetched, selected, rerender } = setUp();
    fireEvent.click(screen.getByRole('radio', { name: 'Fix' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'the CSS way' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rule' })); });
    expect(fetched).toHaveBeenCalledWith('/rule?core.store|D14|fix|the CSS way|', { method: 'POST' });
    await waitFor(() => expect(selected.at(-1)).toEqual({ area: 'core.store', ids: ['D19'] }));
    expect(rows().map((r) => r.textContent?.slice(0, 3))).toEqual(['D19', 'D3t']);
    rerender({ questions: QUESTIONS.slice(1) });
    expect(rows()).toHaveLength(2);
  });

  it("shows a failed ruling's reason and keeps what was typed", async () => {
    setUp({}, () => new Response('core.store has no defect D14', { status: 500 }));
    fireEvent.click(screen.getByRole('radio', { name: 'Dismiss' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'by design' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rule' })); });
    expect((await screen.findByRole('alert')).textContent).toContain('core.store has no defect D14');
    expect((screen.getByRole('textbox', { name: 'Reason' }) as HTMLTextAreaElement).value).toBe('by design');
    expect(rows()).toHaveLength(3);
  });

  it('sends an area on the triage queue to triage, keeping the cut, but not a question triage asked or holds', async () => {
    const { fetched } = setUp();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send to triage' })); });
    expect(fetched).toHaveBeenCalledWith('/run?other,core.store', { method: 'POST' });
    fireEvent.click(rows()[2]!);
    expect(screen.queryByRole('button', { name: 'Send to triage' })).toBeNull();
  });

  it('offers neither Rule nor Send to triage while a triage job holds the area, saying since when', () => {
    setUp({ triageQueue: [{ area: 'core.store', awaiting: 2, unread: 0, held: 'triage', since: '2026-12-21T14:00:00.000Z' }] });
    expect(screen.queryByRole('button', { name: 'Send to triage' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rule' })).toBeNull();
    expect(screen.getByRole('region', { name: 'core.store D14' }).textContent).toMatch(/triage job has held this area since \w/);
  });

  it('selects several in one area with a modified click, and rules them in one POST', async () => {
    const { fetched, selected } = setUp();
    fireEvent.click(rows()[1]!, { metaKey: true });
    expect(selected.at(-1)).toEqual({ area: 'core.store', ids: ['D14', 'D19'] });
    fireEvent.click(rows()[2]!, { metaKey: true });
    expect(selected.at(-1)).toEqual({ area: 'ui.Dial', ids: ['D3'] });
    fireEvent.click(rows()[1]!);
    fireEvent.click(rows()[0]!, { shiftKey: true });
    expect(selected.at(-1)).toEqual({ area: 'core.store', ids: ['D19', 'D14'] });
    fireEvent.click(screen.getByRole('radio', { name: 'Dismiss' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'both by design' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rule' })); });
    expect(fetched).toHaveBeenCalledWith('/rule?core.store|D19,D14|dismiss|both by design|', { method: 'POST' });
  });

  it('moves with the arrows, picks a ruling by its letter, and rules with ⌘↩', async () => {
    const { fetched, selected } = setUp();
    fireEvent.keyDown(list(), { key: 'ArrowDown' });
    expect(selected.at(-1)).toEqual({ area: 'core.store', ids: ['D19'] });
    fireEvent.keyDown(list(), { key: 'ArrowUp' });
    expect(selected.at(-1)).toEqual({ area: 'core.store', ids: ['D14'] });
    fireEvent.keyDown(list(), { key: 'x' });
    expect((screen.getByRole('radio', { name: 'Fixed' }) as HTMLInputElement).checked).toBe(true);
    const reason = screen.getByRole('textbox', { name: 'Reason' });
    expect(document.activeElement).toBe(reason);
    fireEvent.change(reason, { target: { value: 'landed' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Fixed in' }), { target: { value: 'abc1234' } });
    await act(async () => { fireEvent.keyDown(reason, { key: 'Enter', metaKey: true }); });
    expect(fetched).toHaveBeenCalledWith('/rule?core.store|D14|fixed|landed|abc1234', { method: 'POST' });
  });

  it('says nothing waits when there are no questions, and how many areas triage holds', () => {
    setUp({ questions: [], triageQueue: [{ area: 'a', awaiting: 1, unread: 0, held: 'triage' }] });
    expect(screen.getByText('Nothing waits on you')).toBeTruthy();
    expect(screen.getByText(/triage holds 1 area/)).toBeTruthy();
  });

  it('shows a ruled question again once it leaves the list and comes back', async () => {
    const { rerender } = setUp();
    fireEvent.click(screen.getByRole('radio', { name: 'Dismiss' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'by design' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rule' })); });
    rerender({ questions: QUESTIONS.slice(1) });
    expect(rows()).toHaveLength(2);
    rerender({ questions: QUESTIONS });
    expect(rows().map((r) => r.textContent?.slice(0, 3))).toContain('D14');
  });

  it('opens the next question with no ruling picked, and keeps the arrows on the list', () => {
    const { selected } = setUp();
    fireEvent.keyDown(list(), { key: 'd' });
    expect((screen.getByRole('radio', { name: 'Dismiss' }) as HTMLInputElement).checked).toBe(true);
    list().focus();
    fireEvent.keyDown(list(), { key: 'ArrowDown' });
    expect(selected.at(-1)).toEqual({ area: 'core.store', ids: ['D19'] });
    expect((screen.getByRole('radio', { name: 'Dismiss' }) as HTMLInputElement).checked).toBe(false);
    expect(document.activeElement).toBe(list());
  });

  it('gives the list the keys back after a ruling', async () => {
    setUp();
    fireEvent.click(screen.getByRole('radio', { name: 'Dismiss' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'by design' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rule' })); });
    await waitFor(() => expect(document.activeElement).toBe(list()));
  });

  it('offers no Send to triage on a registry question, which triage never takes', () => {
    setUp({ questions: [q('core.store', 'D14', { kind: 'registry', run: null })] });
    expect(screen.queryByRole('button', { name: 'Send to triage' })).toBeNull();
  });
});
