import { createContext, useContext } from 'react';

/** Where a page reads an area's source files by id; null where it cannot, as a snapshot. */
export const AreaFilesUrl = createContext<((id: string) => string) | null>(null);

export const useAreaFilesUrl = (): ((id: string) => string) | null => useContext(AreaFilesUrl);
