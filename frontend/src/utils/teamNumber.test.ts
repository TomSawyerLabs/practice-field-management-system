import { describe, expect, test } from 'bun:test';
import { allianceSlots, splitTeamLabel, teamColumn } from './teamNumber';

describe('splitTeamLabel', () => {
  test('splits the number from the robot name', () => {
    expect(splitTeamLabel(792)).toEqual(['792', '']);
    expect(splitTeamLabel('4438-Practice')).toEqual(['4438', '-Practice']);
    expect(splitTeamLabel('5940 B')).toEqual(['5940', ' B']);
  });
  test('keeps a label that is not a number whole', () => {
    expect(splitTeamLabel('(no team)')).toEqual(['', '(no team)']);
    expect(splitTeamLabel(null)).toEqual(['', '']);
  });
});

describe('teamColumn', () => {
  const digits = (teams: Parameters<typeof teamColumn>[0]) => teamColumn(teams)['--team-digits'];
  test('is as wide as the longest number, not the longest label', () => {
    expect(digits([792, '4438-Practice', null])).toBe(4);
    expect(digits([792, 10049])).toBe(5);
  });
  test('holds up with no teams', () => expect(digits([])).toBe(1));
});

describe('allianceSlots', () => {
  test('is the biggest of each alliance', () => {
    const matches = [
      { red: [1, 2, 3], blue: [] },
      { red: [1], blue: [4, 5] },
    ];
    expect(allianceSlots(matches)).toEqual({ red: 3, blue: 2 });
  });
  test('keeps room for an empty one', () => expect(allianceSlots([])).toEqual({ red: 1, blue: 1 }));
});
