import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { problems } from './problems.js';
import { loadStore, retryFailedSaves, saveStore } from './storeFiles.js';

const text = { what: 'saved robots', lost: 'The list starts empty.' };
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pfms-stores-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const shown = (id: string) => problems.list().find(p => p.id === id);

describe('loadStore', () => {
  test('a good file is handed over, and no file is no problem', () => {
    const file = join(dir, 'good.json');
    let got: unknown;
    expect(loadStore(file, text, v => (got = v))).toBe(false);
    writeFileSync(file, '[1]');
    expect(loadStore(file, text, v => (got = v))).toBe(true);
    expect(got).toEqual([1]);
    expect(shown('store:load:good.json')).toBeUndefined();
  });

  test.each([
    ['cut off', '[1, 2'],
    ['empty', ''],
    ['the wrong shape', '{}'],
  ])('a file that is %s is set aside and shown, and a save no longer destroys it', async (_, contents) => {
    const file = join(dir, 'bad.json');
    writeFileSync(file, contents);
    const load = () =>
      loadStore(file, text, v => {
        if (!Array.isArray(v)) throw new Error('not a list');
      });
    expect(load()).toBe(false);
    expect(readFileSync(`${file}.unreadable`, 'utf-8')).toBe(contents);
    expect(saveStore(file, 'saved robots', '[]')).toBe(true);
    expect(readFileSync(`${file}.unreadable`, 'utf-8')).toBe(contents);

    const problem = shown('store:load:bad.json')!;
    expect(problem.title).toBe("The saved robots couldn't be read");
    expect(problem.detail).toContain('The list starts empty.');

    // The next start still shows it, until someone settles it
    problems.clear('store:load:bad.json');
    expect(load()).toBe(true);
    expect(shown('store:load:bad.json')).toBeDefined();
    await problems.resolve('store:load:bad.json');
    expect(shown('store:load:bad.json')).toBeUndefined();
    expect(existsSync(`${file}.unreadable`)).toBe(false);
    expect(readdirSync(dir).some(f => f.startsWith('bad.json.damaged-'))).toBe(true);
  });

  test('something there that cannot be read is never written over', () => {
    const file = join(dir, 'folder.json');
    mkdirSync(file);
    expect(loadStore(file, text, () => {})).toBe(false);
    expect(shown('store:read:folder.json')).toBeDefined();
    expect(saveStore(file, 'saved robots', '[]')).toBe(false);
    expect(statSync(file).isDirectory()).toBe(true);
    rmSync(file, { recursive: true });
    retryFailedSaves();
    expect(readFileSync(file, 'utf-8')).toBe('[]');
    problems.clear('store:read:folder.json');
  });
});

describe('saveStore', () => {
  test('failed saves are one problem, and the newest text is written once it works', async () => {
    const gone = join(dir, 'gone');
    const a = join(gone, 'a.json');
    const b = join(gone, 'b.json');
    expect(saveStore(a, 'saved robots', '"old"')).toBe(false);
    expect(saveStore(a, 'saved robots', '"new"')).toBe(false);
    expect(saveStore(b, 'match queue', '1')).toBe(false);
    const problem = shown('store:save')!;
    expect(problem.severity).toBe('critical');
    expect(problem.detail).toStartWith('Saved robots, match queue:');
    expect(problem.steps![0]).toContain('is gone. Create it again');
    await expect(problems.resolve('store:save')).rejects.toThrow("Still can't save");

    mkdirSync(gone);
    await problems.resolve('store:save');
    expect(shown('store:save')).toBeUndefined();
    expect(readFileSync(a, 'utf-8')).toBe('"new"');
    expect(readFileSync(b, 'utf-8')).toBe('1');
  });

  test.skipIf(process.platform === 'win32')('keeps the mode a file has, and sets one when asked', () => {
    const file = join(dir, 'mode.json');
    writeFileSync(file, '1', { mode: 0o640 });
    saveStore(file, 'x', '2');
    expect(statSync(file).mode & 0o777).toBe(0o640);
    saveStore(file, 'x', '3', { mode: 0o600, sync: true });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });
});
