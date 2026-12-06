import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createOpenFile, editorCommandFor } from './openFile.ts';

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
    expect(launch).toHaveBeenCalledWith(join(root, 'src/a.ts'));
    await expect(open('w', '../etc/passwd')).rejects.toMatchObject({ status: 400 });
    await expect(open('w', '/etc/passwd')).rejects.toMatchObject({ status: 400 });
    await expect(open('w', 'src')).rejects.toMatchObject({ status: 404 });
    await expect(open('w', 'src/nope.ts')).rejects.toMatchObject({ status: 404 });
    expect(rootOf).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledTimes(1);
  });
});

describe('editorCommandFor', () => {
  it('splits SKULKR_EDITOR, else opens VS Code', () => {
    expect(editorCommandFor({ SKULKR_EDITOR: ' code  -g ' })).toEqual(['code', '-g']);
    expect(editorCommandFor({})).toEqual(['/usr/bin/open', '-a', 'Visual Studio Code']);
  });
});
