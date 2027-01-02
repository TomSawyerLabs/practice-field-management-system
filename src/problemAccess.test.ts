import { describe, expect, test } from 'bun:test';
import { FieldHold, HOLD_LINGER_MS, problemsFor } from './problemAccess.js';
import type { Problem } from './types.js';

const host: Problem = {
  id: 'store:save',
  severity: 'critical',
  title: "pFMS can't save its changes",
  detail: 'EACCES /opt/pfms',
  steps: ['Fix it'],
  command: 'chown root /opt/pfms',
  actions: [{ kind: 'restart' }],
  resolve: 'Try again now',
  teams: 'Changes may be lost.',
  since: 1,
};
const radio: Problem = {
  id: 'setup:radio',
  severity: 'critical',
  staff: true,
  title: "The field radio isn't answering",
  detail: 'No answer',
  adminDetail: 'http://192.0.2.2',
  steps: ['Check its power'],
  actions: [{ kind: 'open', href: '/setup', label: 'Open setup' }],
  since: 2,
};

describe('problemsFor', () => {
  test('an admin gets everything', () => {
    expect(problemsFor([host, radio], true, false).problems).toEqual([host, radio]);
  });

  test('others get no host details, commands, or buttons, and the steps anyone can take', () => {
    const { problems, full } = problemsFor([host, radio], false, false);
    expect(full).toBe(false);
    expect(problems[0]).toEqual({
      id: 'store:save',
      severity: 'critical',
      title: "pFMS can't save its changes",
      teams: 'Changes may be lost.',
      since: 1,
    });
    expect(problems[1]).toMatchObject({ detail: 'No answer', steps: ['Check its power'] });
    expect(problems[1]).not.toHaveProperty('actions');
    expect(problems[1]).not.toHaveProperty('adminDetail');
  });

  test('of what only an admin can fix, and no team has to know, others get the number', () => {
    const { teams: _, ...quiet } = host;
    const state = problemsFor([quiet, radio], false, false);
    expect(state.problems.map(p => p.id)).toEqual(['setup:radio']);
    expect(state.others).toBe(1);
    expect(problemsFor([radio], false, false)).not.toHaveProperty('others');
    expect(problemsFor([quiet], true, false)).not.toHaveProperty('others');
  });
});

test('pages stay uncovered for a while after the field was last in use', () => {
  const hold = new FieldHold();
  expect(hold.check(false, 1000)).toBe(false);
  expect(hold.check(true, 2000)).toBe(true);
  expect(hold.check(false, 2000 + HOLD_LINGER_MS - 1)).toBe(true);
  expect(hold.check(false, 2000 + HOLD_LINGER_MS)).toBe(false);
});
