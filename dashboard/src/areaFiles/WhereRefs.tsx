import type { KeyboardEvent, MouseEvent } from 'react';
import { InlineMarkdown } from '@weasel-js/ui/components/InlineMarkdown';
import { fileRefsIn } from './fileRefs';
import { useOpenFile } from './useOpenFile';
import s from './WhereRefs.module.css';

/** A defect's `where`, each file it names opening in the editor at its line on a click, or Enter or Space; the text as
 *  it is where the page cannot open files, as a snapshot. */
export function WhereRefs({ text }: { text: string }) {
  const { open, failed } = useOpenFile();
  if (!open) return <InlineMarkdown text={text} />;
  return (
    <>
      {fileRefsIn(text).map((part, i) => {
        if (typeof part === 'string') return part;
        const go = (e: MouseEvent | KeyboardEvent) => { e.preventDefault(); open(part.path, part.line); };
        return (
          <span
            key={i} role="button" tabIndex={0} className={s.ref} title={`Open ${part.path}${part.line ? ` at line ${part.line}` : ''} in the editor`}
            onClick={go} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && go(e)}
          >
            {part.text}
          </span>
        );
      })}
      {failed && <span role="alert" className={s.failed}>{failed}</span>}
    </>
  );
}
