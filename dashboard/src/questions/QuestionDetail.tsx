import { useState } from 'react';
import { FilesSplit } from '@dash/areaFiles/FilesSplit';
import { WhereRefs } from '@dash/areaFiles/WhereRefs';
import { AreaName } from '@dash/saturation/areaNames';
import type { ScourQuestion } from '@dash/saturation/saturation.types';
import type { QuestionStateWord } from './questionsModel';
import { RuleForm, type Ruling } from './RuleForm';
import s from './Questions.module.css';

/** Where a POST rules `ids` of `area`: the ruling, its reason, and where (a `filed` or `fixed` one). */
export type RuleUrl = (area: string, ids: readonly string[], ruling: Ruling, why: string, where: string | null) => string;

/** Why a question waits, in words. */
const kindText = (q: ScourQuestion): string =>
  q.kind === 'question' ? `question${q.run !== null ? ` (fix run ${q.run})` : ''}`
    : q.kind === 'design-sized' ? 'design-sized, set aside to ask'
    : q.kind === 'registry' ? 'a question in the registry'
    : 'asked by triage';

/** POSTs `url`; answers why it failed, or null. */
async function post(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { method: 'POST' });
    return res.ok ? null : (await res.text()).slice(0, 400) || String(res.status);
  } catch (e) {
    return (e as Error).message;
  }
}

/**
 * The questions picked (one area's), each whole, beside the area's files; then the answer: a ruling, or the area sent
 * to triage (`triageUrl`, null where it may not go). `pick` is a ruling a key chose in the list.
 */
export function QuestionDetail({ questions, word, since = null, ruleUrl, triageUrl, pick, onRuled }: {
  questions: readonly ScourQuestion[];
  word: QuestionStateWord;
  /** When the triage job holding the area started, while one does. */
  since?: string | null;
  ruleUrl: RuleUrl | null;
  triageUrl: string | null;
  pick: { ruling: Ruling; at: number } | null;
  onRuled: (area: string, ids: readonly string[]) => void;
}) {
  const area = questions[0]!.area;
  const ids = questions.map((q) => q.id);
  const [sent, setSent] = useState<'sending' | 'sent' | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const rule = async (ruling: Ruling, why: string, where: string | null) => {
    const why2 = await post(ruleUrl!(area, ids, ruling, why, where));
    if (why2) throw new Error(why2);
    onRuled(area, ids);
  };
  const toTriage = async () => {
    setSent('sending');
    setFailed(null);
    const why = await post(triageUrl!);
    setSent(why ? null : 'sent');
    setFailed(why);
  };
  return (
    <FilesSplit id={area}>
      <section aria-label={`${area} ${ids.join(' ')}`} className={s.detail}>
        <header className={s.detailHead}><AreaName id={area} /> <span className={s.ids}>{ids.join(' ')}</span> <span className={word === 'waiting' ? s.waiting : s.triage}>{word}</span></header>
        {questions.map((q) => (
          <div key={q.id} className={s.question}>
            {questions.length > 1 && <div className={s.qid}>{q.id}</div>}
            <p className={s.claimWhole}>{q.claim}</p>
            <dl className={s.facts}>
              <dt>where</dt><dd><WhereRefs text={q.where} /></dd>
              <dt>why</dt><dd>{kindText(q)}</dd>
              {q.fixer && <><dt>fixer</dt><dd>{q.fixer}</dd></>}
              {q.ask && <><dt>triage</dt><dd>{q.ask.why}</dd></>}
            </dl>
          </div>
        ))}
        {word === 'with triage'
          ? <p className={s.muted}>A triage job has held this area since {since ? new Date(since).toLocaleString() : 'it started'}; it rules on these unless it asks you.</p>
          : ruleUrl && <RuleForm onRule={rule} pick={pick} />}
        {triageUrl && (
          <div className={s.triageRow}>
            <button type="button" className={s.secondary} disabled={sent !== null} onClick={() => { void toTriage(); }}>Send to triage</button>
            {sent === 'sent' && <span className={s.muted}>queued for triage</span>}
          </div>
        )}
        {failed && <p role="alert" className={s.failed}>{failed}</p>}
      </section>
    </FilesSplit>
  );
}
