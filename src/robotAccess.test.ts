import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RobotAccess } from './robotAccess.js';
import { TeamAuth } from './teamAuth.js';

const dir = mkdtempSync(join(tmpdir(), 'pfms-robot-access-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const LAPTOP = '192.168.3.10';
const STRANGER = '192.168.3.99';

describe('RobotAccess', () => {
  let auth: TeamAuth;
  let loginRequired: boolean;
  let links: Record<number, number>;
  let access: RobotAccess;

  beforeEach(async () => {
    auth = new TeamAuth(join(dir, `${Math.random()}.json`));
    loginRequired = false;
    links = {};
    access = new RobotAccess({ auth, loginRequired: () => loginRequired, ownerOf: t => links[t] ?? t });
    const r = await auth.setPassword(1678, 'gearbox42!');
    if (!r || !('token' in r)) throw new Error('set failed');
    auth.bindAddress(1678, r.device.id, LAPTOP);
  });

  test("a robot is anyone's to reach until its team locks it", () => {
    expect(access.isLocked(1678)).toBe(false);
    expect(access.mayReach(1678, STRANGER)).toBe(true);

    auth.setLock(1678, true);
    expect(access.isLocked(1678)).toBe(true);
    expect(access.mayReach(1678, LAPTOP)).toBe(true);
    expect(access.mayReach(1678, STRANGER)).toBe(false);
    // Another team's robots are its own business.
    expect(access.mayReach(254, STRANGER)).toBe(true);
  });

  test("devices on the robot's own network always reach it", () => {
    auth.setLock(1678, true);
    expect(access.mayReach(1678, '10.16.78.5')).toBe(true);
    expect(access.mayReach(1678, '10.16.7.5')).toBe(false);
    expect(access.mayReach(1678, '10.167.8.5')).toBe(false);
  });

  test('a field that requires logins locks every robot, with a password or not', () => {
    loginRequired = true;
    expect(access.isLocked(1678)).toBe(true);
    expect(access.mayReach(1678, LAPTOP)).toBe(true);
    expect(access.isLocked(254)).toBe(true);
    expect(access.mayReach(254, LAPTOP)).toBe(false);
  });

  test("a linked spare is behind its team's login, and behind nobody's once unlinked", () => {
    auth.setLock(1678, true);
    expect(access.isLocked(9978)).toBe(false);
    links = { 9978: 1678 };
    expect(access.mayReach(9978, LAPTOP)).toBe(true);
    expect(access.mayReach(9978, STRANGER)).toBe(false);

    links = {};
    loginRequired = true;
    expect(access.mayReach(9978, LAPTOP)).toBe(false);
  });

  test('says when who reaches what may have changed', () => {
    const heard: boolean[] = [];
    access.onChange(({ network }) => heard.push(network));
    auth.setLock(1678, true);
    access.refresh();
    access.refresh({ network: false });
    expect(heard).toEqual([true, true, false]);
  });
});
