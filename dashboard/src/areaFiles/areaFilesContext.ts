import { createContext, useContext } from 'react';

/** Where a page reads an area's source files by id, and where a POST opens one of them in the editor; null where it
 *  cannot, as a snapshot. */
export interface AreaFilesUrls {
  readonly files: (id: string) => string;
  readonly open: (path: string, line?: number | null) => string;
}

export const AreaFilesUrl = createContext<AreaFilesUrls | null>(null);

export const useAreaFilesUrl = (): ((id: string) => string) | null => useContext(AreaFilesUrl)?.files ?? null;

export const useOpenFileUrl = (): ((path: string, line?: number | null) => string) | null => useContext(AreaFilesUrl)?.open ?? null;
