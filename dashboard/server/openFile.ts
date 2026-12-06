import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';

/** Starts the editor on one absolute path; answers once it has started, or fails. */
export type EditorLauncher = (path: string) => Promise<void>;

/** What opens a file when `SKULKR_EDITOR` names nothing. `open` is always on PATH, where a launchd agent's `code` is not. */
const DEFAULT_EDITOR = ['/usr/bin/open', '-a', 'Visual Studio Code'] as const;

/** The editor command `SKULKR_EDITOR` names, split on whitespace (`code -g`, `webstorm`), the file after it; else VS Code. */
export const editorCommandFor = (env: NodeJS.ProcessEnv): readonly string[] => {
  const named = env.SKULKR_EDITOR?.trim().split(/\s+/).filter(Boolean) ?? [];
  return named.length ? named : DEFAULT_EDITOR;
};

/** Launches `command` with the file appended, detached from the server so it outlives it. */
export const createEditorLauncher = (command: readonly string[]): EditorLauncher => (path) => new Promise((done, fail) => {
  const [bin, ...args] = command as [string, ...string[]];
  const child = spawn(bin, [...args, path], { detached: true, stdio: 'ignore' });
  child.once('error', fail);
  child.once('spawn', () => (child.unref(), done()));
});

/** A request the route refuses, with its status. */
export class OpenRefusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * Opens `path`, relative to the root `rootOf` answers for a tenant, in the editor; refuses a path outside the root or
 * one that is not a file there. Roots are asked once per tenant.
 */
export function createOpenFile(rootOf: (tenant: string) => Promise<string>, launch: EditorLauncher) {
  const roots = new Map<string, Promise<string>>();
  return async (tenant: string, path: string): Promise<void> => {
    if (!path || isAbsolute(path)) throw new OpenRefusal(400, `no file ${JSON.stringify(path)}`);
    let root = roots.get(tenant);
    if (!root) roots.set(tenant, root = rootOf(tenant).catch((e: unknown) => (roots.delete(tenant), Promise.reject(e))));
    const base = resolve(await root);
    const abs = resolve(base, path);
    if (!abs.startsWith(base + sep)) throw new OpenRefusal(400, `${path} is outside ${tenant}'s repository`);
    if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) throw new OpenRefusal(404, `no file ${path} in ${tenant}`);
    await launch(abs);
  };
}
