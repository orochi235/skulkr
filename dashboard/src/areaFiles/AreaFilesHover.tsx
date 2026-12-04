import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Tooltip } from '@weasel-js/ui/components/Tooltip';
import { useAreaFilesUrl } from './areaFilesContext';
import { commonDirOf, useAreaFiles } from './useAreaFiles';
import s from './AreaFilesHover.module.css';

/** How long the pointer rests on a file count before its list opens, so sweeping across lanes opens none. */
const OPEN_DELAY_MS = 250;

/** A file count, `children`, that lists area `id`'s files in a callout while the pointer rests on it. Where the page
 *  cannot read files, it is the count alone. */
export function AreaFilesHover({ id, className, label, children }: { id: string; className?: string | undefined; label?: string; children: ReactNode }) {
  const urlOf = useAreaFilesUrl();
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!urlOf) return <span className={className} title={label}>{children}</span>;
  const enter = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), OPEN_DELAY_MS); };
  const leave = () => { clearTimeout(timer.current); setOpen(false); };
  return (
    <>
      <span ref={ref} className={className} onPointerEnter={enter} onPointerLeave={leave} aria-label={label}>{children}</span>
      {open && <FileList id={id} url={urlOf(id)} triggerRef={ref} />}
    </>
  );
}

function FileList({ id, url, triggerRef }: { id: string; url: string; triggerRef: React.RefObject<HTMLSpanElement | null> }) {
  const state = useAreaFiles(url);
  const files = state.status === 'ready' ? state.files : [];
  const dir = commonDirOf(files);
  return (
    <Tooltip open triggerRef={triggerRef} placement="bottom start" offset={6} className={s.callout}>
      <section aria-label={`${id}, its files`}>
        <header className={s.head}>
          <span className={s.area}>{id}</span>
          {dir && <span className={s.dir}>{dir}</span>}
        </header>
        {state.status === 'loading' && <p className={s.note}>reading its files…</p>}
        {state.status === 'failed' && <p className={s.note}>could not read its files: {state.error}</p>}
        {state.status === 'ready' && (
          <ul className={files.length > 16 ? `${s.list} ${s.wide}` : s.list}>
            {files.map((f) => <li key={f}>{f.slice(dir.length)}</li>)}
          </ul>
        )}
      </section>
    </Tooltip>
  );
}
