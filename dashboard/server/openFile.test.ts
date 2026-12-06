import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createOpenFile, editorArgsFor } from './openFile.ts';

const root = mkdtempSync(join(tmpdir(), 'skulkr-open-'));
mkdirSync(join(root, 'src'));
writeFileSync(join(root, 'src/a.ts'), '');
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('createOpenFile', () => {
  it("opens a file under the tenant's root, asking its root once, and refuses anything else", async () => {
    const rootOf = vi.fn().mockResolvedValue(root);
    const launch = vi.fn().mockResolvedValue(undefined);
    const open = createOpenFile(rootOf, launch);
    await open('w', 'src/a.ts');
    expect(launch).toHaveBeenCalledWith(join(root, 'src/a.ts'), null);
    await open('w', 'src/a.ts', '12');
    expect(launch).toHaveBeenLastCalledWith(join(root, 'src/a.ts'), 12);
    await expect(open('w', 'src/a.ts', '0')).rejects.toMatchObject({ status: 400 });
    await expect(open('w', '../etc/passwd')).rejects.toMatchObject({ status: 400 });
    await expect(open('w', '/etc/passwd')).rejects.toMatchObject({ status: 400 });
    await expect(open('w', 'src')).rejects.toMatchObject({ status: 404 });
    await expect(open('w', 'src/nope.ts')).rejects.toMatchObject({ status: 404 });
    expect(rootOf).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledTimes(2);
  });
});

describe('editorArgsFor', () => {
  it("hands SKULKR_EDITOR the file as path:line, else opens VS Code's URL", () => {
    expect(editorArgsFor({ SKULKR_EDITOR: ' code  -g ' }, '/r/a.ts', 9)).toEqual(['code', '-g', '/r/a.ts:9']);
    expect(editorArgsFor({}, '/r/my a.ts', null)).toEqual(['/usr/bin/open', 'vscode://file/r/my%20a.ts']);
    expect(editorArgsFor({}, '/r/a.ts', 9)).toEqual(['/usr/bin/open', 'vscode://file/r/a.ts:9']);
  });
});
