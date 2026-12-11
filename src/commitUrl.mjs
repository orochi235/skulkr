/** Where a commit of the project's own repository shows on the web, read from its `origin` remote. */
import { execFileSync } from 'node:child_process';

/**
 * The web page prefix a sha completes, `https://github.com/<owner>/<repo>/commit/`, for a remote URL on GitHub —
 * https, `git@` or `ssh://`, and an SSH host alias ending in `github.com` (`pw.github.com`); null for any other host.
 */
export const commitUrlFor = (remote) => {
  const m = /^(?:https?:\/\/|ssh:\/\/)?(?:[^@/]+@)?([^/:]+)[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(String(remote ?? '').trim());
  if (!m || !/(^|\.)github\.com$/.test(m[1])) return null;
  return `https://github.com/${m[2]}/${m[3]}/commit/`;
};

/** `commitUrlFor` the `origin` of the repository at `root`; null with no origin. */
export const commitUrlIn = (root) => {
  try {
    return commitUrlFor(execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
};
