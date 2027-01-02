import { describe, expect, test } from 'bun:test';
import { ProblemRegistry } from './problems.js';

const warning = { severity: 'warning', title: 'Something is off' } as const;

describe('ProblemRegistry', () => {
  test('lists what is raised, serious first, until it is cleared', () => {
    const r = new ProblemRegistry();
    let changes = 0;
    r.onChange(() => changes++);
    r.raise('a', warning);
    r.raise('b', { severity: 'critical', title: 'Worse' });
    expect(r.list().map(p => p.id)).toEqual(['b', 'a']);
    r.clear('b');
    expect(r.list().map(p => p.id)).toEqual(['a']);
    expect(changes).toBe(3);
  });

  test('raising it again keeps the start time, and only says so when the text changed', () => {
    const r = new ProblemRegistry();
    r.raise('a', warning);
    const { since } = r.list()[0];
    let changes = 0;
    r.onChange(() => changes++);
    r.raise('a', { ...warning });
    expect(changes).toBe(0);
    r.raise('a', { ...warning, detail: 'More is known now' });
    expect(changes).toBe(1);
    expect(r.list()[0]).toMatchObject({ since, detail: 'More is known now' });
  });

  test('a blip shorter than `after` is never shown', async () => {
    const r = new ProblemRegistry();
    let changes = 0;
    r.onChange(() => changes++);
    r.raise('a', { ...warning, after: 30 });
    r.clear('a');
    r.raise('b', { ...warning, after: 30 });
    expect(r.list()).toEqual([]);
    await Bun.sleep(60);
    expect(r.list().map(p => p.id)).toEqual(['b']);
    expect(changes).toBe(1);
    expect(r.list()[0]).not.toHaveProperty('after');
  });

  test('setGroup clears what is no longer wrong, and leaves other ids alone', () => {
    const r = new ProblemRegistry();
    r.raise('other', warning);
    r.setGroup('setup:', new Map([['setup:x', warning]]));
    r.setGroup('setup:', new Map([['setup:y', warning]]));
    const ids = r.list().map(p => p.id);
    expect(ids.sort()).toEqual(['other', 'setup:y']);
  });

  test('the button runs here, and only its label is sent', async () => {
    const r = new ProblemRegistry();
    r.raise('a', { ...warning, resolve: { label: 'Fix it', run: () => r.clear('a') } });
    expect(r.list()[0].resolve).toBe('Fix it');
    await r.resolve('a');
    expect(r.list()).toEqual([]);
    await r.resolve('a'); // gone already: nothing to complain about
    r.raise('b', warning);
    await expect(r.resolve('b')).rejects.toThrow("can't fix this one");
  });
});
