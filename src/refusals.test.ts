import { describe, expect, test } from 'bun:test';
import { whileAnswering, appRefuse } from './appLogger.js';
import { readableRefusal } from './refusals.js';

const robotOn = (s: string) => (s === 'slot2' ? 254 : null);

describe('readableRefusal', () => {
  test.each([
    ['Cannot create match in phase teleop', "Can't create match during teleop"],
    ['Cannot join station slot2: no match is set up', "Can't join team 254: no match is set up"],
    ['slot2 is not joined', 'Team 254 is not joined'],
    ['Cannot clear the e-stop on slot2', "Can't clear the E-Stop on team 254"],
    ['Station slot1 is not joined', 'Station 1 is not joined'],
    [
      'Cannot swap slot2 to red: alliance already has 3 stations',
      "Can't swap team 254 to red: alliance already has 3 stations",
    ],
    ['Cannot do it in phase nonsense', "Can't do it in phase nonsense"],
  ])('%s', (from, to) => expect(readableRefusal(from, robotOn)).toBe(to));
});

describe('appRefuse', () => {
  test('tells whoever asked, and nobody once the request is done', () => {
    const heard: string[] = [];
    whileAnswering(
      r => heard.push(r),
      () => appRefuse('no'),
    );
    appRefuse('nobody asked');
    expect(heard).toEqual(['no']);
    expect(() =>
      whileAnswering(
        r => heard.push(r),
        () => {
          throw new Error('broke');
        },
      ),
    ).toThrow('broke');
    appRefuse('still nobody');
    expect(heard).toEqual(['no']);
  });
});
