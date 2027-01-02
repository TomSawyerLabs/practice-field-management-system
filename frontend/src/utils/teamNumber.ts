type TeamLabel = string | number | null | undefined;

/** A team or robot label as its leading number and the rest: "4438-Practice" →
 *  ["4438", "-Practice"]. The number is '' when it doesn't start with one. */
export function splitTeamLabel(label: TeamLabel): [number: string, rest: string] {
  const text = String(label ?? '');
  const number = /^\d+/.exec(text)?.[0] ?? '';
  return [number, text.slice(number.length)];
}

/** `sx` for whatever holds a list of teams: every TeamNumber inside is as wide
 *  as the longest number in `teams`, so they line up. */
export function teamColumn(teams: Iterable<TeamLabel>): { '--team-digits': number } {
  return { '--team-digits': Math.max(1, ...Array.from(teams, t => splitTeamLabel(t)[0].length)) };
}

/** How many teams each alliance has at most, over these matches. A list keeps
 *  that much room in every row, so "vs" and the blue teams line up down it. */
export function allianceSlots(matches: { red: number[]; blue: number[] }[]): { red: number; blue: number } {
  const most = (alliance: 'red' | 'blue') => Math.max(1, ...matches.map(m => m[alliance].length));
  return { red: most('red'), blue: most('blue') };
}
