/** Starts a read of new defects for recurring causes once enough have landed unread (`causes.every`). */
import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCauses, unreadOf } from './defectCauses.mjs';
import { readRegistry } from './registry.mjs';
import { nodeBin } from './nodeBin.mjs';

const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

/** How many defects wait to be read, where that is enough to start; 0 otherwise, and always where `every` is 0. */
export const causesDue = (cfg, root) => {
  if (!(cfg.causes.every > 0)) return 0;
  const unread = unreadOf(readRegistry(cfg, root), readCauses(cfg)).length;
  return unread >= cfg.causes.every ? unread : 0;
};

/** After a landing: starts the read in a process of its own, logging to `causes.log`, which each read starts over. A
 *  failure here is said, never thrown: the landing is done. */
export const readCausesWhenDue = (cfg, root, say) => {
  try {
    const unread = causesDue(cfg, root);
    if (!unread) return;
    const path = join(cfg.state, 'causes.log');
    const log = openSync(path, 'w');
    const child = spawn(nodeBin(), [BIN, 'causes', '--read', '--config', cfg.file, '--root', root], { cwd: root, detached: true, stdio: ['ignore', log, log] });
    child.on('error', (error) => say(`causes: the read could not start (${error.message})`));
    child.unref();
    closeSync(log);
    say(`causes: reading ${unread} new defects for what recurs, in ${path}`);
  } catch (error) {
    say(`causes: not read (${error.message})`);
  }
};
