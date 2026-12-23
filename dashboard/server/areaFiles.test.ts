import { describe, expect, it, vi } from 'vitest';
import { areaFilesIn, createAreaFiles } from './areaFiles.ts';

const listing: Parameters<typeof areaFilesIn>[0] = {
  areas: [
    { id: 'audio', files: ['a/x.ts', 'a/y.ts'], fileLines: { 'a/x.ts': 10, 'a/y.ts': 200 } },
    { id: 'graph_1', parent: 'graph', files: ['g/b.ts'], fileLines: { 'g/b.ts': 3 } },
    { id: 'graph_2', parent: 'graph', files: ['g/a.ts'] },
  ],
};

describe('areaFilesIn', () => {
  it("answers an area's own files, a cut parent's parts' together in path order, and null for none", () => {
    expect(areaFilesIn(listing, 'audio')).toEqual({ files: ['a/x.ts', 'a/y.ts'], lines: { 'a/x.ts': 10, 'a/y.ts': 200 } });
    expect(areaFilesIn(listing, 'graph_1')?.files).toEqual(['g/b.ts']);
    expect(areaFilesIn({ areas: [{ id: 'a', files: ['x'], fileLines: { x: 9 }, fileCode: { x: 6 } }] }, 'a')).toEqual({ files: ['x'], lines: { x: 6 } });
    expect(areaFilesIn(listing, 'graph')).toEqual({ files: ['g/a.ts', 'g/b.ts'], lines: { 'g/b.ts': 3 } });
    expect(areaFilesIn(listing, 'nope')).toBeNull();
  });
});

describe('createAreaFiles', () => {
  it('runs the listing once per head, and again after a failure', async () => {
    const run = vi.fn<(args: readonly string[]) => Promise<string>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(JSON.stringify(listing));
    const files = createAreaFiles(run);
    await expect(files(['a'], 'h1', 'audio')).rejects.toThrow('boom');
    expect((await files(['a'], 'h1', 'audio'))?.files).toEqual(['a/x.ts', 'a/y.ts']);
    expect((await files(['a'], 'h1', 'graph'))?.files).toEqual(['g/a.ts', 'g/b.ts']);
    expect(run).toHaveBeenCalledTimes(2);
    await files(['a'], 'h2', 'audio');
    expect(run).toHaveBeenCalledTimes(3);
  });
});
