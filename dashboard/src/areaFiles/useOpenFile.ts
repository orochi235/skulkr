import { useCallback, useState } from 'react';
import { useOpenFileUrl } from './areaFilesContext';

/** POSTs `url`, which opens a file in the editor; answers why it could not, or null. */
async function openAt(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { method: 'POST' });
    return res.ok ? null : (await res.text()).slice(0, 200) || String(res.status);
  } catch (e) {
    return (e as Error).message;
  }
}

/** How a page opens a repository file in the editor, at a line where given, with why the last try failed; `open` is
 *  null where the page cannot, as a snapshot. */
export function useOpenFile(): { open: ((path: string, line?: number | null) => void) | null; failed: string | null } {
  const urlOf = useOpenFileUrl();
  const [failed, setFailed] = useState<string | null>(null);
  const open = useCallback((path: string, line: number | null = null) => {
    if (!urlOf) return;
    setFailed(null);
    void openAt(urlOf(path, line)).then((why) => why && setFailed(`Couldn't open ${path}: ${why}`));
  }, [urlOf]);
  return { open: urlOf ? open : null, failed };
}
