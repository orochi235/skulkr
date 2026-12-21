import { describe, expect, it } from 'vitest';
import { queueArgvOf, queueSpellingOf } from './scourQueueWords.mjs';

const VALUES = ['--lanes', '--sources', '--tenant'];
const of = (...argv: string[]) => queueArgvOf(argv, VALUES);

describe("the queues' grammar", () => {
  it("reads each queue's verbs as its handler's form, kind first or verb first", () => {
    expect(of('delve', 'run', 'a', 'b')).toEqual(['cut', 'a', 'b']);
    expect(of('run', 'delve', 'a', 'b')).toEqual(['cut', 'a', 'b']);
    expect(of('delve', 'run')).toEqual(['cut', '--clear']);
    expect(of('delve', 'ls')).toEqual(['cut']);
    expect(of('delve', 'drain')).toEqual(['run', '--cut']);
    expect(of('fix', 'run', 'a', '--lanes', '2')).toEqual(['queue', 'run', 'a', '--lanes', '2']);
    expect(of('add', 'fix', 'a')).toEqual(['queue', 'add', 'a']);
    expect(of('fix', 'drain', '--lanes', '2')).toEqual(['fix', '--lanes', '2', '--queue']);
    expect(of('split', 'run', 'p')).toEqual(['split', 'cut', 'p']);
    expect(of('split', 'run')).toEqual(['split', 'cut', '--clear']);
    expect(of('split', 'drain')).toEqual(['split', '--queue']);
    expect(of('triage', 'run', 'a')).toEqual(['triage', 'run', 'a']);
    expect(of('run', 'triage', 'a')).toEqual(['triage', 'run', 'a']);
    expect(of('drain', 'triage', '--lanes', '2')).toEqual(['triage', 'drain', '--lanes', '2']);
  });

  it('reads past flags and their values to find the words', () => {
    expect(of('--sources', 'codex', 'delve', 'run', 'a')).toEqual(['cut', '--sources', 'codex', 'a']);
  });

  it('leaves every other command as it was, a one-off delve, fix or run among them', () => {
    for (const argv of [['delve', 'a'], ['fix', 'a', '--dry'], ['run', 'a', 'b'], ['split', 'p'], ['split', 'ls'], ['queue', 'ls']]) expect(of(...argv)).toEqual(argv);
  });

  it('refuses a verb its queue has no use for', () => {
    expect(() => of('delve', 'add', 'a')).toThrow(/every area is on the delve queue/);
    expect(() => of('split', 'drop', 'p')).toThrow(/split queue/);
    expect(() => of('fix', 'ls', 'a')).toThrow(/takes no areas/);
    expect(() => of('triage', 'add', 'a')).toThrow(/triage queue holds every area/);
  });

  it('names the new spelling of a form that came before it', () => {
    expect(queueSpellingOf(['cut', 'a'], VALUES)).toBe('scour delve run [areas…]');
    expect(queueSpellingOf(['cut'], VALUES)).toBe('scour delve ls');
    expect(queueSpellingOf(['run', '--cut'], VALUES)).toBe('scour delve drain');
    expect(queueSpellingOf(['queue', 'add', 'a'], VALUES)).toBe('scour fix add');
    expect(queueSpellingOf(['fix', '--queue'], VALUES)).toBe('scour fix drain');
    expect(queueSpellingOf(['split', 'cut', '--clear'], VALUES)).toBe('scour split run [parents…]');
    expect(queueSpellingOf(['delve', 'run', 'a'], VALUES)).toBeNull();
  });
});
