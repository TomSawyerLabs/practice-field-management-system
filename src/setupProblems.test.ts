import { describe, expect, test } from 'bun:test';
import { problemsFromProbe, type SetupProblemContext } from './setupProblems.js';
import type { SetupCheckStatus, SetupProbeState, SetupStepId } from './types.js';

type Bad = [step: SetupStepId, id: string, status: SetupCheckStatus, fix?: string];

function probe(bad: Bad[], own: Partial<SetupProbeState> = {}): SetupProbeState {
  const steps = [...new Set(bad.map(([step]) => step))].map(id => ({
    id,
    label: id,
    blurb: '',
    status: 'fail' as const,
    checks: bad
      .filter(([step]) => step === id)
      .map(([, check, status, fix]) => ({ id: check, label: check, status, detail: `${check} is wrong.`, fix })),
  }));
  return {
    type: 'setupProbeState',
    checkedAt: 0,
    vlanInterface: 'eth1',
    radioUrl: 'http://192.0.2.2',
    dryRun: false,
    steps,
    ...own,
  };
}

const settled: SetupProblemContext = {
  unclaimed: false,
  missingTools: [],
  testerInUse: false,
  audioUnused: false,
  skipAudio: () => {},
};
const ids = (p: SetupProbeState, ctx: Partial<SetupProblemContext> = {}) => [
  ...problemsFromProbe(p, { ...settled, ...ctx }).keys(),
];

describe('problemsFromProbe', () => {
  test('a field that works has none', () => {
    expect(ids(probe([['audio', 'player', 'pass']]))).toEqual([]);
  });

  test('a field nobody has set up is one problem, not a list', () => {
    const p = probe([['host', 'tools', 'fail', 'sudo apt install fping']], { vlanInterface: undefined });
    expect(ids(p, { unclaimed: true })).toEqual(['setup:new']);
  });

  test('a field in use without a passphrase says so', () => {
    expect(ids(probe([]), { unclaimed: true })).toEqual(['setup:passphrase']);
  });

  test('only the first broken link on the way to the robots is shown', () => {
    const radio: Bad = ['radio', 'reachable', 'fail'];
    const control: Bad = ['fieldControl', 'address', 'fail'];
    const link: Bad = ['interfaces', 'selected', 'warn'];
    const tools: Bad = ['host', 'tools', 'fail', 'sudo apt install fping'];
    expect(ids(probe([radio]))).toEqual(['setup:radio']);
    expect(ids(probe([radio, control]))).toEqual(['setup:fieldControl']);
    expect(ids(probe([radio, control, link]))).toEqual(['setup:link']);
    expect(ids(probe([radio, control, link, tools]))).toEqual(['setup:tools']);
  });

  test('missing tools come with the command and the button that installs them', () => {
    const found = problemsFromProbe(probe([['host', 'tools', 'fail', 'sudo apt install fping']]), settled);
    expect(found.get('setup:tools')).toMatchObject({
      command: 'sudo apt install fping',
      actions: [{ kind: 'installTools' }],
    });
  });

  test('a service that is not installed comes with the button, one that is only switched off with the command', () => {
    const fix = 'sudo systemctl enable practice-field-management-system';
    const service = (status: SetupCheckStatus) =>
      problemsFromProbe(probe([['deployment', 'unit', status, fix]]), settled).get('setup:service');
    expect(service('fail')).toMatchObject({ actions: [{ kind: 'installService' }] });
    expect(service('warn')).toMatchObject({ command: fix });
    expect(service('warn')).not.toHaveProperty('actions');
  });

  test('a network still starting up is not a problem, one that failed is', () => {
    expect(ids(probe([['interfaces', 'running', 'warn']]))).toEqual([]);
    expect(ids(probe([['interfaces', 'running', 'fail']]))).toEqual(['setup:network']);
  });

  test('a dry run says nothing about this computer', () => {
    expect(ids(probe([['host', 'root', 'fail']], { dryRun: true }), { missingTools: ['curl'] })).toEqual([]);
  });

  test('dhcpcd only matters to a field that uses the robot tester, curl to every field', () => {
    expect(ids(probe([]), { missingTools: ['dhcpcd'] })).toEqual([]);
    expect(ids(probe([]), { missingTools: ['dhcpcd'], testerInUse: true })).toEqual(['setup:optional-tools']);
    expect(ids(probe([]), { missingTools: ['curl'] })).toEqual(['setup:optional-tools']);
  });

  test('a field without a speaker can say so, and then hears nothing more about it', async () => {
    let skipped = false;
    const p = probe([['audio', 'device', 'warn']]);
    const found = problemsFromProbe(p, { ...settled, skipAudio: () => void (skipped = true) });
    await found.get('setup:audio')?.resolve?.run();
    expect(skipped).toBe(true);
    expect(ids(p, { audioUnused: true })).toEqual([]);
  });
});
