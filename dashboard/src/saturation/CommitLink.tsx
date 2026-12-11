import { createContext, useContext } from 'react';
import s from './CommitLink.module.css';

/** The web page prefix a commit's sha completes (`https://github.com/<owner>/<repo>/commit/`); null where the tenant's
 *  repository is not on GitHub, or the service is older than it. */
export const CommitUrl = createContext<string | null>(null);

/** A commit's sha, cut to `length`, linking to its page on the web where the tenant's repository has one. */
export function CommitLink({ sha, length = 10 }: { readonly sha: string; readonly length?: number }) {
  const base = useContext(CommitUrl);
  const text = <code>{sha.slice(0, length)}</code>;
  return base ? <a className={s.link} href={`${base}${sha}`} target="_blank" rel="noreferrer" title={sha}>{text}</a> : text;
}
