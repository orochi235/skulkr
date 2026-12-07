import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';

/** Starts the editor on one absolute path, at `line` where given; answers once it has started, or fails. */
export type EditorLauncher = (path: string, line: number | null) => Promise<void>;

/** The command line that opens `path` at `line`: `SKULKR_EDITOR`'s, the file as `path:line` last, else VS Code's URL. */
export const editorArgsFor = (env: NodeJS.ProcessEnv, path: string, line: number | null): readonly string[] => {
  const named = env.SKULKR_EDITOR?.trim().split(/\s+/).filter(Boolean) ?? [];
  const at = line === null ? path : `${path}:${line}`;
  // VS Code's URL opens at a line through `open`, which is always on PATH, where a launchd agent's `code` is not.
  return named.length ? [...named, at] : ['/usr/bin/open', `vscode://file${encodeURI(at)}`];
};

/** Opens a file with the command `SKULKR_EDITOR` names (`code -g`, the file as `path:line` after it), else VS Code;
 *  the child is detached so it outlives the server. */
export const createEditorLauncher = (env: NodeJS.ProcessEnv): EditorLauncher => (path, line) => new Promise((done, fail) => {
  const [bin, ...args] = editorArgsFor(env, path, line) as [string, ...string[]];
  const child = spawn(bin, args, { detached: true, stdio: 'ignore' });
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
 * Opens `path`, relative to the root `rootOf` answers for a tenant, in the editor, at `line` where given; refuses a path
 * outside the root or one that is not a file there. Roots are asked once per tenant.
 */
export function createOpenFile(rootOf: (tenant: string) => Promise<string>, launch: EditorLauncher) {
  const roots = new Map<string, Promise<string>>();
  return async (tenant: string, path: string, line: string | null = null): Promise<void> => {
    if (!path || isAbsolute(path)) throw new OpenRefusal(400, `no file ${JSON.stringify(path)}`);
    if (line !== null && !/^[1-9]\d{0,6}$/.test(line)) throw new OpenRefusal(400, `line is a whole number, not ${JSON.stringify(line)}`);
    let root = roots.get(tenant);
    if (!root) roots.set(tenant, root = rootOf(tenant).catch((e: unknown) => (roots.delete(tenant), Promise.reject(e))));
    const at = await root;
    if (!at) throw (roots.delete(tenant), new OpenRefusal(500, `no repository root for ${tenant}`));
    const base = resolve(at);
    const abs = resolve(base, path);
    if (!abs.startsWith(base + sep)) throw new OpenRefusal(400, `${path} is outside ${tenant}'s repository`);
    if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) throw new OpenRefusal(404, `no file ${path} in ${tenant}`);
    await launch(abs, line === null ? null : Number(line));
  };
}
