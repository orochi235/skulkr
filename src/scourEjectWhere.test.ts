import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { commitsNamedIn, errorsIn } from './scourEjectWhere.mjs';
import { project } from './scourTestKit.ts';

const commitIn = (cwd: string, file: string, body: string, message: string) => {
  writeFileSync(join(cwd, file), body);
  execFileSync('git', ['add', '.'], { cwd });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message], { cwd });
  return { sha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim(), branch: 'b', area: 'src' };
};

describe('errorsIn', () => {
  it('reads tsc and linter locations once each, with the names their messages quote', () => {
    const text = [
      "AssertionError: packages/editor/src/open.ts(50,11): error TS2339: Property 'stopWriting' does not exist on type 'RecordCache'.",
      "packages/editor/src/open.ts(50,11): error TS2339: Property 'stopWriting' does not exist on type 'RecordCache'.",
      "src/view.tsx:12:3 lint/style: Type 'readonly FitNode[]' is not 'string'",
    ].join('\n');
    expect(errorsIn(text)).toEqual([
      { path: 'packages/editor/src/open.ts', line: 50, names: ['stopWriting', 'RecordCache'] },
      { path: 'src/view.tsx', line: 12, names: ['FitNode'] },
    ]);
  });
});

describe('commitsNamedIn', () => {
  const branch = () => {
    const p = project();
    p.git('checkout', '-qb', 'b');
    const types = commitIn(p.root, 'src/types.ts', 'export type FitNode = { id: string };\n', 'fix types');
    const use = commitIn(p.root, 'src/use.ts', 'one\ntwo\nthree\n', 'fix use');
    const other = commitIn(p.root, 'src/other.ts', 'x\n', 'fix other');
    return { p, git: gitIn(p.root), commits: [types, use, other] };
  };

  it('lays an error at the commit that wrote its line', () => {
    const { git, commits } = branch();
    expect(commitsNamedIn(git, 'b', commits, "src/use.ts(2,1): error TS2322: Type 'Nope' is wrong.")).toEqual([commits[1]]);
  });

  it('lays an error on a line no batch commit wrote at the commits whose diffs touch a name it quotes', () => {
    const { git, commits } = branch();
    expect(commitsNamedIn(git, 'b', commits, "src/x.ts(1,1): error TS2345: Type 'Spec' is not assignable to type 'readonly FitNode[]'.")).toEqual([commits[0]]);
  });

  it('names nothing when the errors point at no batch commit', () => {
    const { git, commits } = branch();
    expect(commitsNamedIn(git, 'b', commits, 'all passed')).toEqual([]);
  });
});
