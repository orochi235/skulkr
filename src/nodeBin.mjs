import { existsSync } from 'node:fs';

/**
 * The Node a child skulkr runs on: this process's own, by a path an upgrade keeps. Homebrew installs each version in its
 * own directory and `process.execPath` names that one, so once an upgrade removes it, or a library it loads, a server or
 * drain running since before can start nothing. The formula's `opt` link always names the installed one.
 */
export const nodeBin = (execPath = process.execPath, exists = existsSync) => {
  const cellar = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(execPath);
  const linked = cellar && `${cellar[1]}/opt/${cellar[2]}/bin/node`;
  return linked && exists(linked) ? linked : execPath;
};
