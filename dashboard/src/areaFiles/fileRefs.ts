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
