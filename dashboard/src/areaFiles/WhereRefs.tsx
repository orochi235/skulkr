import type { KeyboardEvent, MouseEvent } from 'react';
import { InlineMarkdown } from '@weasel-js/ui/components/InlineMarkdown';
import { placesIn, shortPathOf } from './fileRefs';
import { useOpenFile } from './useOpenFile';
import s from './WhereRefs.module.css';

/** A defect's `where`, short enough for a table's column: each file it names on a line of its own, as its name and line,
 *  the whole text on hover. Each opens in the editor at its line on a click, or Enter or Space, where the page can open
 *  files (a snapshot cannot). Text naming no file is cut to the column. `titled` false leaves the hover to the caller,
 *  whose own callout shows the text. */
export function WhereRefs({ text, titled = true }: { text: string; titled?: boolean }) {
  const title = titled ? text : undefined;
  const { open, failed } = useOpenFile();
  const places = placesIn(text);
  if (!places.length) return <span className={s.place} title={title}><span className={s.name}><InlineMarkdown text={text} /></span></span>;
  return (
    <>
      {places.map((p) => {
        const label = <><span className={s.name}>{shortPathOf(p.path)}</span>{p.text.slice(p.path.length)}</>;
        if (!open) return <span key={p.text} className={s.place} title={title}>{label}</span>;
        const go = (e: MouseEvent | KeyboardEvent) => { e.preventDefault(); open(p.path, p.line); };
        return (
          <span
            key={p.text} role="button" tabIndex={0} className={`${s.place} ${s.ref}`} title={title && `${text}\nClick to open ${p.text} in the editor`}
            onClick={go} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && go(e)}
          >
            {label}
          </span>
        );
      })}
      {failed && <span role="alert" className={s.failed}>{failed}</span>}
    </>
  );
}
