import { afterEach, beforeEach, expect, test } from 'bun:test';
import { checkSwitchSettings, numberSetting, freeThePort } from './configProblems.js';
import { problems } from './problems.js';

const NAME = 'PFMS_TEST_NUMBER';

/** Every test file shares the one list. */
beforeEach(() => problems.setGroup('', new Map()));

afterEach(() => {
  delete process.env[NAME];
  problems.setGroup('', new Map());
});

const read = (value?: string) => {
  if (value !== undefined) process.env[NAME] = value;
  return numberSetting(NAME, { min: 1, max: 65535, fallback: 'port 80' });
};

test("a number that can be used is used, and an unset one is nobody's problem", () => {
  expect(read()).toBeUndefined();
  expect(read('8080')).toBe(8080);
  expect(problems.list()).toEqual([]);
});

test("a number that can't be used is shown with what pFMS does instead", () => {
  for (const bad of ['80a', '0', '70000', '1.5']) {
    expect(read(bad)).toBeUndefined();
    expect(problems.list()).toHaveLength(1);
    expect(problems.list()[0]).toMatchObject({ id: `config:${NAME}`, title: `The setting ${NAME} can't be used` });
    expect(problems.list()[0].detail).toContain(`"${bad}"`);
    expect(problems.list()[0].detail).toContain('pFMS uses port 80 instead');
  }
});

test('a switch that says neither on nor off is shown', () => {
  checkSwitchSettings({ KEEP_NETWORK: 'true', MDNS_REFLECTOR: 'off', SYSLOG_ENDPOINT: '' });
  expect(problems.list()).toEqual([]);
  checkSwitchSettings({ KEEP_NETWORK: 'TRUE', SCORING_REQUIRE_KEY: '1' });
  const ids = problems.list().map(p => p.id);
  expect(ids.sort()).toEqual(['config:KEEP_NETWORK', 'config:SCORING_REQUIRE_KEY']);
});

test('a port in use says how to find the program that has it, any other failure does not', () => {
  const taken = Object.assign(new Error('bind EADDRINUSE'), { code: 'EADDRINUSE' });
  expect(freeThePort(taken, 'UDP', 514, 'rsyslog').command).toBe("sudo ss -ulpn 'sport = :514'");
  expect(freeThePort(new Error('no permission'), 'UDP', 514, 'rsyslog')).not.toHaveProperty('command');
});
