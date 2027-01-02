import Box from '@mui/material/Box';
import { splitTeamLabel } from '../utils/teamNumber';

/**
 * A team's number in any list of teams, right-aligned in a column of its own so
 * the digits line up from row to row, whatever the font. The list sets the
 * column's width with `teamColumn()`; without it there is room for five digits.
 * Takes a robot's label too ("4438-Practice", "5940 B"): only the number is in
 * the column, and the rest follows it.
 *
 * Use this, never a bare number, wherever teams are stacked or side by side.
 */
export function TeamNumber({ team }: { team: string | number | null | undefined }) {
  const [number, rest] = splitTeamLabel(team);
  if (!number && rest) return rest;
  return (
    <>
      <Box
        component="span"
        sx={{
          display: 'inline-block',
          minWidth: 'calc(var(--team-digits, 5) * 1ch)',
          textAlign: 'right',
          fontVariantNumeric: 'tabular-nums',
          // `ch` leaves letter spacing out
          letterSpacing: 0,
        }}
      >
        {number}
      </Box>
      {rest}
    </>
  );
}
