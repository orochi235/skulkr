import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ResizeHandle } from '@weasel-js/ui/components/ResizeHandle';
import { readSize, useViewerPref } from '@dash/audits/viewerPref';
import { AreaName } from '@dash/saturation/areaNames';
import type { ScourQuestion, TriageQueueRow } from '@dash/saturation/saturation.types';
import { groupQuestions, keyOf, nextAfter, stateWordOf } from './questionsModel';
import { QuestionDetail, type RuleUrl } from './QuestionDetail';
import { RULING_KEYS, type Ruling } from './RuleForm';
import s from './Questions.module.css';

const LIST = { min: 200, max: 640, initial: 320 } as const;

/** The questions picked: one area's, by id, the first the one shown whole. */
export interface QuestionSelection {
  readonly area: string;
  readonly ids: readonly string[];
}

export interface QuestionsPanelProps {
  readonly questions: readonly ScourQuestion[];
  readonly triageQueue: readonly TriageQueueRow[];
  /** The fix queue's areas, in order: their questions come first. */
  readonly fixQueue: readonly string[];
  readonly priorityOf: (area: string) => number;
  /** Where a POST records a ruling; null where the page cannot (a snapshot). */
  readonly ruleUrl: RuleUrl | null;
  /** Where a POST sets the areas above the triage queue's cut; null where the page cannot. */
  readonly triageUrl: ((ids: readonly string[]) => string) | null;
  readonly selection: QuestionSelection | null;
  readonly onSelect: (selection: QuestionSelection | null) => void;
}

/**
 * Every scour question waiting on a person, by area, beside the one picked, to rule on or send to triage. It reads
 * nothing of the page around it (the hash, the tenant): what it lists and what is picked are props, so a modal can host
 * it as the Questions page does.
 */
export function QuestionsPanel({ questions, triageQueue, fixQueue, priorityOf, ruleUrl, triageUrl, selection, onSelect }: QuestionsPanelProps) {
  // Ruled here and not yet gone from the served list, which a rebuild behind the answer brings.
  const [ruled, setRuled] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  // A ruling a key chose, for the selection it was chosen on: the next question opens with none.
  const [pick, setPick] = useState<{ ruling: Ruling; at: number; on: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [width, setWidth, keep] = useViewerPref('questions.list', LIST.initial, readSize);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { root.current?.style.setProperty('--questions-list-width', `${width}px`); }, [width]);

  const all = useMemo(() => groupQuestions(questions, fixQueue, priorityOf), [questions, fixQueue, priorityOf]);
  // A ruled question the listing has dropped is forgotten, so one asked again later shows.
  useEffect(() => {
    const present = new Set(questions.map((q) => keyOf(q.area, q.id)));
    setRuled((was) => ([...was].every((k) => present.has(k)) ? was : new Set([...was].filter((k) => present.has(k)))));
  }, [questions]);
  const groups = useMemo(() => all.map((g) => ({ ...g, questions: g.questions.filter((q) => !ruled.has(keyOf(q.area, q.id))) })).filter((g) => g.questions.length), [all, ruled]);
  const flat = useMemo(() => groups.flatMap((g) => g.questions), [groups]);
  const selectionKey = selection ? `${selection.area} ${selection.ids.join(',')}` : '';
  const picked = selection ? selection.ids.map((id) => flat.find((q) => q.area === selection.area && q.id === id)).filter((q): q is ScourQuestion => q !== undefined) : [];

  const select = (q: ScourQuestion, e: MouseEvent) => {
    const add = e.metaKey || e.ctrlKey;
    if ((add || e.shiftKey) && selection && selection.area === q.area) {
      if (e.shiftKey && anchor) {
        const ids = groups.find((g) => g.area === q.area)!.questions.map((x) => x.id);
        const [from, to] = [ids.indexOf(anchor), ids.indexOf(q.id)];
        if (from >= 0) return onSelect({ area: q.area, ids: from <= to ? ids.slice(from, to + 1) : ids.slice(to, from + 1).reverse() });
      }
      if (add) {
        const has = selection.ids.includes(q.id);
        const ids = has ? selection.ids.filter((x) => x !== q.id) : [...selection.ids, q.id];
        if (!has) setAnchor(q.id);
        return onSelect(ids.length ? { area: q.area, ids } : null);
      }
    }
    setAnchor(q.id);
    onSelect({ area: q.area, ids: [q.id] });
  };

  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      e.preventDefault();
      const at = flat.findIndex((q) => selection?.area === q.area && q.id === selection.ids[0]);
      const next = flat[Math.min(flat.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
      if (next) { setAnchor(next.id); onSelect({ area: next.area, ids: [next.id] }); }
      return;
    }
    const ruling = RULING_KEYS[e.key];
    if (ruling && !e.metaKey && !e.ctrlKey && !e.altKey && picked.length) {
      e.preventDefault();
      setPick({ ruling, at: Date.now(), on: selectionKey });
    }
  };

  const onRuled = (area: string, ids: readonly string[]) => {
    const now = new Set([...ruled, ...ids.map((id) => keyOf(area, id))]);
    setRuled(now);
    const next = nextAfter(all, new Set([...now].filter((k) => all.some((g) => g.questions.some((q) => keyOf(q.area, q.id) === k)))));
    setAnchor(next?.id ?? null);
    onSelect(next ? { area: next.area, ids: [next.id] } : null);
    listRef.current?.focus();
  };

  const holding = triageQueue.filter((r) => r.held === 'triage').length;
  if (!flat.length) {
    return (
      <div className={s.empty}>
        <p className={s.emptyTitle}>Nothing waits on you</p>
        {holding > 0 && <p className={s.muted}>triage holds {holding} area{holding === 1 ? '' : 's'}, and may ask about more</p>}
      </div>
    );
  }
  const first = picked[0] ?? null;
  const word = first ? stateWordOf(first, triageQueue) : null;
  const onQueue = first !== null && triageQueue.some((r) => r.area === first.area);
  const cut = triageQueue.filter((r) => r.run).map((r) => r.area);
  return (
    <div ref={root} className={s.panel}>
      <div ref={listRef} role="listbox" aria-label="Questions" aria-multiselectable="true" tabIndex={0} className={s.list} onKeyDown={onKey}>
        {groups.map((g) => (
          <div key={g.area} role="group" aria-label={g.area} className={s.group}>
            <div className={s.groupHead} aria-hidden="true"><span className={s.name}><AreaName id={g.area} /></span><span className={s.count}>{g.questions.length}</span></div>
            {g.questions.map((q) => {
              const on = selection?.area === q.area && selection.ids.includes(q.id);
              const w = stateWordOf(q, triageQueue);
              return (
                <div key={q.id} role="option" aria-selected={on} className={`${s.row} ${on ? s.on : ''}`} onClick={(e) => select(q, e)}>
                  <span className={s.id}>{q.id}</span><span className={`${s.word} ${w === 'waiting' ? s.waiting : s.triage}`}>{w}</span><span className={s.claim}>{q.claim}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <ResizeHandle value={width} min={LIST.min} max={LIST.max} onInput={setWidth} onChange={keep} aria-label="Resize the question list" />
      {first && word
        ? <QuestionDetail key={`${first.area} ${picked.map((q) => q.id).join(',')}`} questions={picked} word={word} since={triageQueue.find((r) => r.area === first.area && r.held === 'triage')?.since ?? null} ruleUrl={ruleUrl} pick={pick?.on === selectionKey ? pick : null}
            triageUrl={word === 'waiting' && onQueue && first.kind !== 'registry' && triageUrl ? triageUrl([...cut.filter((a) => a !== first.area), first.area]) : null}
            onRuled={onRuled} />
        : <div className={s.detailEmpty}>Pick a question to read and answer it.</div>}
    </div>
  );
}
