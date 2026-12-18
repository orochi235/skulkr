/** A file a defect's `where` names, by repository path, at its first line where it gives one. */
export interface FileRef { readonly text: string; readonly path: string; readonly line: number | null }

/** A path with a directory and an extension, then `:line` or `:line-line` where given. */
const REF = /[\w.@-]+(?:\/[\w.@-]+)+\.[A-Za-z]\w*(?::(\d+)(?:-\d+)?)?/g;

/** `text` cut into its prose and the file references in it, in order; backticks dropped. */
export function fileRefsIn(text: string): (string | FileRef)[] {
  const plain = text.replaceAll('`', '');
  const out: (string | FileRef)[] = [];
  let at = 0;
  for (const m of plain.matchAll(REF)) {
    if (m.index > at) out.push(plain.slice(at, m.index));
    const colon = m[0].indexOf(':');
    out.push({ text: m[0], path: colon < 0 ? m[0] : m[0].slice(0, colon), line: m[1] ? Number(m[1]) : null });
    at = m.index + m[0].length;
  }
  if (at < plain.length) out.push(plain.slice(at));
  return out;
}

/** A path's file name; an `index` file's with the directory it is the index of, since its own name says nothing. */
export const shortPathOf = (path: string): string => {
  const parts = path.split('/');
  return parts.slice(/^index\.\w+$/.test(parts.at(-1)!) ? -2 : -1).join('/');
};

/** The files `text` names, each once per line it is named at, in order. */
export const placesIn = (text: string): FileRef[] => {
  const refs = fileRefsIn(text).filter((p): p is FileRef => typeof p !== 'string');
  return refs.filter((r, i) => refs.findIndex((o) => o.text === r.text) === i);
};
