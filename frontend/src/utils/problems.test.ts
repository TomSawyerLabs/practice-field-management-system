import { describe, expect, test } from 'bun:test';
import type { Problem, ProblemsState } from '../../../src/types';
import {
  issuesBesides,
  NOT_NOW_MS,
  problemsBesides,
  readNotNow,
  sayNotNow,
  SETTLED_MS,
  shouldOpen,
  tidyNotNow,
} from './problems';

const serious: Problem = { id: 'setup:tools', severity: 'critical', title: 'Tools', since: 0 };
const minor: Problem = { id: 'slack:connect', severity: 'warning', title: 'Slack', since: 0 };
const state = (own: Partial<ProblemsState> = {}): ProblemsState => ({
  type: 'problemsState',
  problems: [serious, minor],
  full: true,
  hold: false,
  ...own,
});
const NOW = 1_000_000;
const idle = { now: NOW, typing: false, dialogOpen: false, lastInputAt: 0 };

describe('shouldOpen', () => {
  test('opens for someone who can fix it', () => {
    expect(shouldOpen(state(), {}, idle)).toBe(true);
  });

  test('not for others, not with nothing wrong, and not before the server has spoken', () => {
    expect(shouldOpen(state({ full: false }), {}, idle)).toBe(false);
    expect(shouldOpen(state({ problems: [] }), {}, idle)).toBe(false);
    expect(shouldOpen(null, {}, idle)).toBe(false);
  });

  test('never while the field is in use', () => {
    expect(shouldOpen(state({ hold: true }), {}, idle)).toBe(false);
  });

  test('waits for someone who is typing, clicking, or in another dialog', () => {
    expect(shouldOpen(state(), {}, { ...idle, typing: true })).toBe(false);
    expect(shouldOpen(state(), {}, { ...idle, dialogOpen: true })).toBe(false);
    expect(shouldOpen(state(), {}, { ...idle, lastInputAt: NOW - 500 })).toBe(false);
  });
});

describe('not now', () => {
  const quiet = sayNotNow({}, [serious, minor], NOW);

  test('keeps it closed, for a serious problem not as long', () => {
    expect(shouldOpen(state(), quiet, idle)).toBe(false);
    const later = { ...idle, now: NOW + NOT_NOW_MS.critical };
    expect(shouldOpen(state(), quiet, later)).toBe(true);
    expect(shouldOpen(state({ problems: [minor] }), quiet, later)).toBe(false);
  });

  test('a new problem still opens it', () => {
    const fresh: Problem = { ...minor, id: 'store:save' };
    expect(shouldOpen(state({ problems: [serious, fresh] }), quiet, idle)).toBe(true);
  });

  test('a problem that went away and came back is news', () => {
    expect(tidyNotNow(quiet, [minor], NOW, SETTLED_MS)).toEqual({ [minor.id]: NOW + NOT_NOW_MS.warning });
  });

  test('a restart of pFMS, which empties the list for a moment, is not', () => {
    expect(tidyNotNow(quiet, [], NOW, 10_000)).toEqual(quiet);
  });

  test('survives a browser that stored nonsense', () => {
    for (const stored of [null, '', '[1]', '{', 'null']) expect(readNotNow(stored)).toEqual({});
  });
});

test('the CSA page says each thing once', () => {
  const radio: Problem = { ...serious, id: 'setup:radio' };
  const wifi: Problem = { ...minor, id: 'robotWifi-scan-error' };
  expect(problemsBesides([radio, wifi, minor], ['radio-unreachable', 'robotWifi-scan-error'])).toEqual([radio, minor]);
  const issues = [{ id: 'radio-unreachable' }, { id: 'robotWifi-scan-error' }];
  expect(issuesBesides(issues, [radio, wifi])).toEqual([{ id: 'robotWifi-scan-error' }]);
  expect(issuesBesides(issues, [minor])).toEqual(issues);
});
