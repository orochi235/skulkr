import { describe, expect, it } from 'vitest';
import type { ScourQuestion, TriageQueueRow } from '@dash/saturation/saturation.types';
import { groupQuestions, keyOf, nextAfter, stateWordOf } from './questionsModel';

const q = (area: string, id: string, extra: Partial<ScourQuestion> = {}): ScourQuestion =>
  ({ area, id, claim: `claim ${id}`, where: 'src/a.ts:1', kind: 'question', run: 1, fixer: null, ask: null, ...extra });
const row = (area: string, held: string | null): TriageQueueRow => ({ area, awaiting: 1, unread: 0, held });

describe('groupQuestions', () => {
  it('orders areas by the fix queue, then by priority, then by name', () => {
    const questions = [q('z', 'D1'), q('b', 'D1'), q('a', 'D1'), q('fixme', 'D2'), q('fixme', 'D1')];
    const priority = (area: string) => (area === 'z' ? 1 : 3);
    expect(groupQuestions(questions, ['fixme'], priority).map((g) => [g.area, g.questions.map((x) => x.id)]))
      .toEqual([['fixme', ['D2', 'D1']], ['z', ['D1']], ['a', ['D1']], ['b', ['D1']]]);
  });
});

describe('stateWordOf', () => {
  it('says triage asked where triage put it on its ask list', () => {
    expect(stateWordOf(q('a', 'D1', { kind: 'asked', ask: { why: 'api', date: 'x' } }), [row('a', 'triage')])).toBe('triage asked');
  });

  it('says with triage only while a triage job holds the area', () => {
    expect(stateWordOf(q('a', 'D1'), [row('a', 'triage')])).toBe('with triage');
    expect(stateWordOf(q('a', 'D1'), [row('a', 'fix-311')])).toBe('waiting');
    expect(stateWordOf(q('a', 'D1'), [])).toBe('waiting');
  });
});

describe('nextAfter', () => {
  const groups = groupQuestions([q('a', 'D1'), q('a', 'D2'), q('b', 'D1')], [], () => 3);

  it('takes the first unruled question after the last one ruled', () => {
    expect(nextAfter(groups, new Set([keyOf('a', 'D1')]))).toEqual({ area: 'a', id: 'D2' });
    expect(nextAfter(groups, new Set([keyOf('a', 'D1'), keyOf('a', 'D2')]))).toEqual({ area: 'b', id: 'D1' });
  });

  it('wraps to the first, and answers null once every one is ruled', () => {
    expect(nextAfter(groups, new Set([keyOf('b', 'D1')]))).toEqual({ area: 'a', id: 'D1' });
    expect(nextAfter(groups, new Set([keyOf('a', 'D1'), keyOf('a', 'D2'), keyOf('b', 'D1')]))).toBeNull();
  });
});
