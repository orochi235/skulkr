import type { ScourQuestion, TriageQueueRow } from '@dash/saturation/saturation.types';

/** One area's questions, in the order the list shows them. */
export interface QuestionGroup {
  readonly area: string;
  readonly questions: readonly ScourQuestion[];
}

/** A question's state on the page: triage put it on its ask list, a triage job holds its area now, or neither. */
export type QuestionStateWord = 'triage asked' | 'with triage' | 'waiting';

/** A question's key among a tenant's: its area and id. */
export const keyOf = (area: string, id: string): string => `${area} ${id}`;

/** `questions` by area: those on the fix queue first, in its order (`fixQueue`), then by `priorityOf` (1 first), then
 *  by name; each area's questions in the order served. */
export const groupQuestions = (questions: readonly ScourQuestion[], fixQueue: readonly string[], priorityOf: (area: string) => number): QuestionGroup[] => {
  const byArea = new Map<string, ScourQuestion[]>();
  for (const q of questions) byArea.set(q.area, [...(byArea.get(q.area) ?? []), q]);
  const place = (area: string) => { const i = fixQueue.indexOf(area); return i < 0 ? Infinity : i; };
  return [...byArea.keys()]
    .toSorted((a, b) => place(a) - place(b) || priorityOf(a) - priorityOf(b) || a.localeCompare(b))
    .map((area) => ({ area, questions: byArea.get(area)! }));
};

/** `q`'s state word, `triageQueue` saying which areas a triage job holds. */
export const stateWordOf = (q: ScourQuestion, triageQueue: readonly TriageQueueRow[]): QuestionStateWord =>
  q.ask ? 'triage asked' : triageQueue.some((r) => r.area === q.area && r.held === 'triage') ? 'with triage' : 'waiting';

/** The question to select once those `ruled` (by `keyOf`) are answered: the first unruled after the last ruled one in
 *  `groups`' order, wrapping to the first; null when none is left. */
export const nextAfter = (groups: readonly QuestionGroup[], ruled: ReadonlySet<string>): { area: string; id: string } | null => {
  const flat = groups.flatMap((g) => g.questions.map((q) => ({ area: q.area, id: q.id })));
  const last = flat.findLastIndex((x) => ruled.has(keyOf(x.area, x.id)));
  const order = [...flat.slice(last + 1), ...flat.slice(0, last + 1)];
  return order.find((x) => !ruled.has(keyOf(x.area, x.id))) ?? null;
};
