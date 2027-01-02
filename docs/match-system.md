# Match System

pFMS runs self-service practice matches: teams join from their own station
pages, a match controller drives the lifecycle from `/match`, and the FMS
only ever takes control of stations that have joined. Stations that have
**not** joined receive no FMS packets and stay in free-drive mode.

## Timing

Matches follow the official timing of the [game](games.md) the field runs
— 2026 REBUILT unless staff pick another on `/admin`. Durations are
**fixed** (not user-adjustable) — the only per-match options are _skip
autonomous_ and, for a game that has one, the _auto winner_ selection. (The
one exception is the [speed challenge](#speed-challenge), a non-match format
for field events whose window the host does set.) Those options are set only
on `/match`; a team's station page shows the timeline of what's about to run
but has no way to change it.

The phases are the same for every game; the durations below are REBUILT's
(the [generic game](games.md#built-in-games) runs 15 / 3 / 135 / 20 s, and a
custom game sets its own):

| Phase       | Duration | Notes                                                                       |
| ----------- | -------- | --------------------------------------------------------------------------- |
| `countdown` | 3 s      | Pre-start countdown; all joined stations disabled                           |
| `auto`      | 20 s     | Autonomous period (skipped entirely by a game with no auto)                 |
| `autoPause` | 3 s      | Pause between auto and teleop; robots disabled                              |
| `teleop`    | 140 s    | Teleop clock total; the last 30 s displays as `endgame`                     |
| `endgame`   | 30 s     | Final portion of the teleop clock; triggers the warning sound               |
| `postMatch` | —        | 3 s counting window (balls in flight), then holds until cleared (see below) |

Other phases: `idle` (no match), `created` (match set up, teams joining),
`paused` (clock frozen, robots disabled — resume or cancel).

## Match Flow

1. **Create** — the match controller creates a match from `/match`. Teams
   can now join from their station pages. A set-up match that no team
   joins **cancels itself after 10 minutes** (the match page says when):
   a match that exists holds teams' Wi-Fi requests, so one that was set up
   and walked away from would lock arriving teams off the field. The clock
   stops when a team joins and starts again if the last one leaves. A team
   whose robot is waiting behind it doesn't have to wait out the clock: its
   page explains the hold and offers **Clear the empty match**, which works
   the same as the clock running out (refused once any team has joined).
2. **Join** — teams choose an alliance (Red or Blue, up to 3 stations
   each) from their station page. Joining hands the Driver Station to the
   field: it is disabled until the match starts — leave the match to drive
   freely. Joining, leaving and switching alliance each close the Driver
   Station's field session so it re-handshakes and picks up the answer
   within seconds — by the DS address the station has on record, and also
   by team number, which catches a DS still holding a session for a
   station its team was just moved off (journal: `Closing N TCP
connection(s) from team T's DS … to force a fresh handshake: slot4
joined`). Moving a team between stations, or releasing it, closes its
   session the same way. The roster names the robot that joined — a team whose Wi-Fi
   request is still held (see below) joins under its own number, not the
   number of the team the radio still holds for that slot. If that robot
   changes during setup (its team releases the Wi-Fi, staff release the
   slot, or the held request is withdrawn), the station leaves the match.
3. **Ready check** — so teams can't sit "ready" indefinitely, nobody can
   ready up until the controller **opens the ready check**. Then teams —
   and every required field-staff role — mark themselves ready. A team can
   only ready up while the field is hearing its Driver Station (a status
   heartbeat within the last 5 s): the station page greys the button as
   "Waiting for Driver Station…" and explains, and a ready team whose DS
   goes quiet during setup is un-readied (journal: `Station slotN
un-readied: the field stopped hearing from its Driver Station`). A DS the
   field can't hear would not enable at the start — in match 64 on
   2026-09-27 a team readied with its DS holding a stale session for the
   station it had just moved off, and sat out the match. The match control
   page marks such a station "DS offline" and offers **Ready anyway** for
   the case where staff can see the DS is fine and pFMS is wrong. Any roster
   change (a late join/leave/swap/kick, or a config change) re-closes the
   check, so it always reflects the current lineup. Calling **Get Ready**
   (the attention sound) or asking for ready again while the check is open
   clears every team's ready flag, so each drive team confirms afresh; the
   check itself stays open and staff readiness is kept.
4. **Hold to Start** — once every joined team and every required staff
   role is ready, the controller **holds** the start button through the
   whole 3‑2‑1 countdown. Letting go before the robots enable aborts the
   start — output is cut immediately and a fault sound plays (the match
   returns to the setup state with everyone still joined and ready).
   Releasing once the start horn is playing does nothing. A joined team can
   also kill the countdown from their own station page by pressing **Not
   Ready**, so a start can abort for a reason the controller didn't
   trigger. Phases then run automatically: countdown → auto → pause → teleop → endgame →
   post-match.
5. **During the match** — only the match controller can pause, resume, or
   **Cancel Match** (running or paused; it asks once). Cancelling ends the
   match for the robots in it only — they're disabled and the match goes to
   post-match as usual; a robot free-driving outside the match keeps
   driving. Teams can self-service disable, e-stop, or leave mid-match.
   **Resuming runs a 3-second "3… 2… 1…" countdown** before robots
   re-enable, so drive teams get the same warning they do at match start.
   Robots stay disabled — and the field keeps actively streaming that
   disable — for the whole countdown, and pressing Pause again during it
   cancels the resume and leaves the match on hold.
6. **Post-match** — a short 3-second counting period runs after the buzzer
   (balls in flight). The match then stays in post-match until the
   controller clears it, creates a new match, or **2 minutes** pass — then
   it auto-clears back to free play (scoring included). A match the field
   E-Stop ended auto-clears too — the field E-Stop latch, not the match, is
   what keeps robots stopped.

## Field Staff Ready-Up

Field staff ready up from their own pages: `/staff?role=…` for the
**Head Referee**, **Scorekeeper**, and **Safety Monitor** roles.

- No staff role can ready until the controller opens the ready check.
- The controller can toggle any role to **not required** for a given
  match — a self-service field ignores them, and the choice sticks across
  matches (it resets only when the server restarts).
- Staff presence is tracked with a heartbeat; a role whose page disconnects
  for more than ~6 seconds loses its ready mark.

A device that is currently a **Driver Station** (its IP matches a connected
DS) cannot act as the match controller or field staff: `/match` and
`/staff` show a full-page notice with a QR code of the current URL so the
page can be reopened on a phone or spare device in one scan. The check is
live — plugging a DS in (or unplugging it) flips the pages without a
reload, and a blocked staff page also stops sending presence heartbeats.
The **E-STOP** stays on that notice, because the match may be false and a
stop works from any device.

The server decides this, per connection, and refuses the same actions
itself. A laptop wired to the field for its DS but browsing over guest Wi-Fi
has a different address on each interface, so a device with the same
**hostname** as a connected DS is treated the same way, except that teams do
share names like DRIVERSTATION: the notice then offers **This isn't a Driver
Station**, which lasts as long as that browser tab. `/csa` and `/test` show a
warning rather than a block, since they are still useful to look at, and
their staff actions are refused the same way.

Team pages are unaffected, a logged-in admin overrides the check, and
anything that stops robots (Stop match, abort countdown, pause, disable,
E-Stop) is never refused. See [who may send what](internals.md#who-may-send-what).

A field with an [operator code](support.md#operator-login) also needs a login
to run a match. The pages stay visible without one, with the stop buttons
working and everything else held back. A logged-in device can show a QR code
to bring another phone in. An operator login doesn't get past the Driver
Station check; an admin login does.

## Setup checks on the scoreboard

Turn on **✅ checks** on the scoreboard (`/scores?checks=1`, remembered per
browser; for a Cast TV or the wired display, use its **checks** chip under **Admin → Scoring →
Displays**, or turn checks on before casting) and, between matches, every
robot on the field gets a column of the checks it has to turn green,
roughly in the order a team gets through them:

| Check      | Green when                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DS link    | The Driver Station sends the FMS status (it holds a station assignment). **Yellow**: connected to the FMS but not sending status — normal for a DS that hasn't joined a match yet. Red: not seen. |
| Radio link | The robot radio is linked to the field radio.                                                                                                                                                     |
| Comms      | The DS reports robot comms — or, when the DS isn't sending status, the robot is answering its DS (those replies always cross pFMS).                                                               |
| Joysticks  | The DS's control packets to the robot carry at least one joystick. **?** when that traffic doesn't cross pFMS (it only does for DSes routed through the field), and for 2027 (SystemCore) DSes.   |
| Battery    | At least 12.2 V; **yellow** from 11.8 V, red below (shown live). A reading has to cross a line by 0.05 V to change colour, so a battery resting on one doesn't flicker.                           |
| Ready      | The team pressed Ready. Grey until the ready check opens, or while the robot isn't in the match.                                                                                                  |

A robot needs a column at all only once its Wi-Fi is on a field station.
The first red check is highlighted and the ones after it are dimmed, since
they usually fail because of it; the column's border shows the robot's
overall state. The checks are worked out by the backend (`src/stationChecks.ts`)
and sent to the scoreboard as `stationChecks`.

When the match starts, the columns fold down into the usual battery row
and a big 3-2-1 plays. As the match goes live its "0" pops up, splits in
two, and the halves fly into the two score boxes — which start at 0. After
the match clears, the columns open back up. The countdown and the split
play with checks off too; lite mode and the video layouts skip them.

**During any match** (with or without checks on), a robot in the match that
has a problem shows it in place of its battery chart: **E-STOPPED**,
**A-STOPPED**, **NO DS** (its DS stopped sending status), **NO ROBOT**
(DS without robot comms), **BLOCKED** (controller policy), or **DISABLED**
while robots should be driving (**LEG DONE**, in grey, for a relay robot
whose leg is over). Match robots keep their card even when their telemetry
stops, instead of it vanishing after 15 s.

## Stops, Disables, and Recovery

E-Stop and A-Stop are latched **backend-only** states — the FMS never
sends the e-stop or a-stop bit to the DS, only disable packets — so a DS
can never get stuck in a hardware-latched stop from an FMS action.

### Field E-Stop

The big **E-STOP** at the top of `/match`, `/staff` and `/csa` (and above the
tabs on `/admin`) is a field-wide **latch** for emergencies. It's one tap with
no confirmation and no login, even on a page locked by the operator code:

- It stops every robot on the field — in a match or free-driving — and ends
  a running match (reason `estop`; a match being set up stays set up).
- It is separate from the match: ending, clearing, or creating a match
  leaves it latched, and no match can start until staff clear it. Once
  pressed it becomes a **FIELD E-STOPPED** banner on all of those pages
  with **Clear field E-Stop** (which asks whether the field is safe), so the
  way to clear it is on screen in every phase.
- `/match` and `/csa` warn if a robot still says it's enabled 2 s after the
  stop, and say what they can't see: see
  [e-stop](network.md#driver-station-generations).
- Every team's page shows a big **E-STOPPED — Field E-Stop** notice (even a
  team with no robot on the field), the scoreboard shows an **E-STOPPED**
  band across the screen, and a Driver Station held out of a match shows
  `Field E-Stop` (`FieldES` on a 2027 DS) as its game data.

### A stop pressed with no connection

A press is not done when the page sends it: it's done when the field's own state
shows it. This covers every stop on a page: the field E-Stop, a robot's E-Stop
(team or staff), A-Stop, the team's **Stop robot**, Disable, Cancel Match, Pause
and cancelling a countdown (`frontend/src/utils/stopDelivery.ts`).

- While the page isn't connected, the stop controls say so before anyone presses.
- A press with no connection waits, says plainly that it **has NOT reached the
  field**, and goes out as soon as the page reconnects.
- A press the field hasn't shown within 2 s says **NOT CONFIRMED**. The page drops
  that socket for a new one, rather than wait up to 30 s for its watchdog, and sends
  the stop again.
- A press is given up on 30 s after it was pressed, so it can't fire long after
  someone has dealt with whatever prompted it. It stays on screen as **DROPPED** with
  the time, until it's dismissed or pressed again.

### E-stops survive a restart

The field E-Stop, each robot's own e-stop and each team Stop are saved on every
change (`estop-state.json`) and restored at startup, after a graceful reload, a
crash or a reboot alike. A restart lifts none of them: a Driver Station still
set to Enabled is cut off its robot again, and is taken under field control as it
reconnects. The daily configuration clear doesn't
touch them. `/health` says whether anything is e-stopped, and `update.sh` waits
for that as it does for a match (`./update.sh force` overrides it).

### Coming out of an e-stop

Whenever a robot comes out of an e-stop — the field E-Stop cleared, its own
e-stop cleared, or a match cleared — it starts **disabled**, and runs again
only after someone presses **Enable**. Nothing brings it back by itself:

- **In a match**, the robot is marked disabled-after-e-stop. The next phase
  change (auto → teleop, a resume) passes it by; the team presses
  **Re-enable** on their page (or staff press Enable on `/match`).
- **Out of a match**, the field lets go of the Driver Station it was holding
  disabled. The DS returns to local control, still disabled, and the team
  enables from it. An e-stop can't be cleared until pFMS has seen that DS stop,
  or a DS still set to Enabled would start the robot again:
  see [e-stop](network.md#driver-station-generations).
- An e-stop latched while a match is being set up stays latched through
  the start: that robot sits the match out until staff clear it and the
  team enables it.

### E-Stop (one robot)

- Emergency stop for one robot for the rest of the match. Triggered from
  the station page or match window (a single tap — field staff can clear a
  mistake), from the DS itself, or by field staff from `/match` or `/admin`.
  Its alliance partners and every other robot are untouched.
- The team's page shows **E-STOPPED — your robot only**, with who latched it
  (its Driver Station, the team's page, or field staff) and what to do, so
  the team can tell their own stop from the field's.
- Requires a human to clear (per robot on `/match`, or on `/admin`; a robot
  that left the match still e-stopped is listed at the top of `/match`);
  clearing the match clears it too.
- After staff clear it, the team (or staff) can re-enable the robot
  mid-match.

### A-Stop

- Stops the robot for the rest of auto and **automatically re-enables it
  for teleop** — no clear action needed.
- Can be armed any time from joining the match (e.g. when a team knows
  their auto won't run) through the end of auto, including from the DS's
  A-Stop button.
- A pre-armed A-Stop can be cancelled up until the countdown starts —
  after that it latches, matching official FMS behavior.
- A DS asserting its A-Stop bit into teleop cannot keep the station down —
  the bit is only honored while an A-Stop is still meaningful.

### Accidental Disable Recovery

A stopped robot is recoverable mid-match:

- After an accidental disable from the console button, a **Re-enable**
  button appears on the station page and match window while robots are
  running. It clears the field's disable and resumes enable packets.
  Untested: whether a Driver Station that latched its own local disable
  (the Enter key) follows that back to enabled, or has to be re-enabled at
  the DS.
- A Driver Station that reports a disable and then goes quiet for 5 s or
  more was reacting to losing the field, not to the driver: when it
  re-attaches during auto/teleop/endgame, pFMS re-enables it on its own
  (journal: `Re-enabled: slot1 (DS back after dropping off the field)`). A
  driver's own disable keeps the DS talking, so that still latches.
- A disable applied by field staff can only be lifted by field staff. A
  staff Disable arriving within 1.5 s of a staff Enable on the same station
  is ignored as a double click (journal: `Ignoring Disable for slotN …`);
  the match control page also keeps Enable and Disable as two fixed buttons
  and marks a station "DS offline" when the field has not heard from its
  Driver Station for 5 s, so an Enable that does nothing is explained.
- Untested: whether a Disable — or an E-Stop — pressed on the 2027 Driver
  Station reaches pFMS. That DS never sets the "enabled" bit in its status,
  so pFMS can't use the bit to notice a disable. pFMS has never logged a
  `DS e-stop reported` line for a 2027 DS; every E-Stop on record came from
  a pFMS page. (The same path does work for a legacy DS — `DS a-stop
reported` has been logged from one — but nobody is known to have pressed
  E-Stop on the 2027 DS itself, so this is untested, not disproven.)
- A Driver Station's own E-Stop latches until the roboRIO reboots, by
  design, and the real FRC DS takes Space as E-Stop even when it isn't the
  focused window. The field cannot undo that one.

### Admin Overrides

The `/admin` page provides safety overrides independent of the
self-service system: the field **E-STOP** sits above the page's tabs
(Match, Wi-Fi, Video, Scoring & integrations, Access; each has its own URL,
e.g. `/admin#video`), and below it, while a match runs, **Cancel match**
ends it early without e-stopping anyone. The match itself is run and watched
on `/match`. Per-team rows
manage the slot, not the robot: **Release** takes the robot off the field
(same path as the team's own Release), **Kick** drops a team from the match
being set up, and **Forget** releases it and deletes its saved passphrase.

**Teams & Controls** lists every team on the field as one flat table — a
team appears as soon as a radio slot is configured for it, and slots with
no team are not shown. It is ordered by how long each team has been
connected (longest first), because that reads as the queue teams arrived
in and does not reshuffle when a robot drops its link or gets enabled.
Any column heading reorders the table: team number, slot, connection time,
or when the field last enabled that robot. "Connected" counts from the
moment the team's SSID became the slot's active radio config, so it
survives a robot dropping and coming back.

**The field E-Stop is field-wide in the strongest sense**: it e-stops all
six stations — including a team that takes a slot after it was pressed —
and sends disable packets to every station whose Driver Station address is
known, including robots merely free-driving outside the match.
It is the only path in pFMS that stops robots across alliances. A
per-station E-Stop touches only that station; there is no code path by
which one team's E-Stop reaches their alliance partners.

## Wi-Fi changes and matches

A team puts a robot on the field with one button, **Enable Robot**, and
takes it off with **Release**. Reconfiguring the radio takes about 30
seconds and drops every robot's Wi-Fi while it does, so the server — not
the team — decides when that happens:

- **Nothing in the way** (no match, no robot enabled, nothing else
  waiting): straight away.
- **Robots enabled**: the change is applied but the radio waits, and
  reconfigures the moment the last robot is disabled. The team's page says
  "Connecting…" with the reason.
- **A match exists** — created, counting down, running, or post-match —
  the admin page's **Hold Wi-Fi changes** box is ticked, or other changes
  are already waiting: the request goes on the _pending list_. The team's
  page opens a dialog saying the match admin has to apply it, and they can
  cancel it. Waiting changes reach the radio only when staff press **Apply
  now**; the hold lifting does not send them by itself.

The match page has a switch, **Hold teams' Wi-Fi requests while a match is
set up** (also on the admin page; setting `holdRadioChangesForMatch`, on by
default). Turned off, a request made while a match is set up or just over
applies as it comes, exactly as with no match. A running match holds
requests whatever the switch says. Turning it off does not send what is
already waiting — press Apply now.

One exception to "only staff apply": when a set-up match is cancelled —
by staff, by its own clock because nobody joined, or by a waiting team with
**Clear the empty match** — the robots waiting to **join** go through. A
match that never ran has nothing to protect, and once it's gone nobody may
be at the match page to apply them. Robots queued to **leave** stay on the
list for staff, and nothing goes through while the admin hold is on.

The pending list is a list of changes, not a slot table. A new change
overrides anything earlier about the same robot: a release followed by an
enable of the same robot cancels out and the robot simply stays; two
enables keep the later one. A robot already on the field never changes
station — asking for it again on another station is a no-op, and a new
key is a change in place. When staff apply, the list is reconciled with
the field: releases free their stations, enables take their preferred
station if it is free or the first free one otherwise, and the radio gets
one update with the result. An enable that finds no free station first
gets a second look after the rest of the list (a release further down still
makes room for it); failing that it stays on the list, in line for a full
field.

**After a match**, every robot on the field is queued to leave (a release
per robot, marked "the match is over"), so the next match starts clean
without anyone pressing Release. A robot that joins the next match, or
whose team presses **Keep** or **Enable Robot** again, comes off the list
and stays. Nothing leaves until staff apply. The admin page's "Queue every
robot to leave when a match ends" box turns this off.

The match page and the admin page show a **Wi-Fi changes waiting** panel
whenever something is on the list or deferred: each change named by robot
with a ✕ to withdraw it, the robots currently on the field with their link
and enable state, and an **Apply now** button. Apply now applies the whole
list regardless of the hold; it is disabled while a match is running, and
if robots are enabled the radio still waits for them to be disabled first.
This is how a scrimmage day works: teams queue up their robots while a
match is on, and the match manager applies the whole batch between
matches, when nobody is driving.

If the radio and pFMS disagree about what is configured, pFMS pushes its
config again after 15 seconds, then backs off (1, 2, 4, 8 minutes, capped
at 10) until the radio agrees, logging both sides' SSIDs each time. Every
push shows "Field Wi-Fi is updating" on every page and the scoreboard TVs
and drops each robot's Wi-Fi, which is why it does not retry faster. For a field that is
stuck anyway, the admin page has a **Field reset** card: **Clear all robots
from the radio** empties every station and drops waiting requests (teams
press Enable Robot again), and **Restart pFMS** restarts the backend the
same graceful way a deploy does, keeping network rules so robots stay
connected. Both ask first and refuse while a match is running.

Teams are never shown slot numbers — a robot is named by its SSID, and
"the field is full" is what they see when all six slots are taken. Teams
cannot bump another team's robot themselves, but they are not turned away
either:

- **Enable Robot puts the robot in line.** Its row says **In line** with a
  Cancel button. A robot in line holds nothing else up: other teams'
  requests still apply as they come. It joins in the same radio update as
  whatever frees a station — its team's release, a staff Release, or the
  idle release below. Apply now has nothing to do for it.
- **pFMS releases an idle robot for it.** While a robot is in line, the
  visiting robot that has been off the field Wi-Fi longest is released once it
  has been off **5 minutes** (admin page, Wi-Fi changes card; 0 turns it off;
  setting `idleReleaseMinutes`), and the waiting robot takes its slot. One
  robot is released per robot in line. Never during a match (set up, running
  or just over), never a host robot, and never while anything else waits for
  staff. "Off since" is the last time pFMS saw it linked, and never earlier
  than when it took the slot or the radio last started answering, so a pFMS
  restart or radio outage doesn't make a robot look long gone. With nobody in
  line an idle robot keeps its slot indefinitely. The released team's page
  says what happened for the next hour.
- **Staff see it on the CSA page**: "N is waiting for a slot — the field is
  full", with a Release for the robot off the Wi-Fi longest. On a full field,
  any robot off the Wi-Fi offers Release, not only a parked host robot. Admin
  Teams & Controls still has Release on every row.

### Host team

The admin page's **Host team** card names the teams that host the field
(setting `hostTeams`). Every robot of a host team:

- **stays configured through the daily reset** (`RADIO_CLEAR_SCHEDULE`), and
  anything waiting for it stays on the pending list. A reset with nothing
  else to clear does not touch the radio.
- **isn't queued to leave** when a match ends.
- **sits last** on the lists staff read to choose who to release: Teams &
  Controls on the admin page, and the robots on the CSA page. Both label it
  as the host.
- **counts as parked while it's off the Wi-Fi.** The CSA page shows a note
  instead of a problem, since a host robot being off is normal. When the field
  is full, the CSA and admin pages call it out as the slot to release, and the
  team page's "field is full" message says how many of the robots are parked.
- **only adds to [field usage](internals.md#usage-tracking) with a Driver
  Station connected**, so one left powered on overnight doesn't run up hours.

This only changes what pFMS proposes. Staff and the team can still release a
host robot, and **Clear all robots from the radio** still takes everything
off: it is for a stuck field.

A scrimmage suspends all of this, and the [match queue](#match-queue) is how
pFMS knows one is on: while its line is open or a match is queued, on deck
or playing, the host team's robots come and go like everyone else's, and the
card shows **Scrimmage**. It ends by itself once the line is closed and no
match is left in the queue. This is the same test that turns practice clips
off. A match left in the queue keeps it on, so clear the queue after a
scrimmage.

`hostTeams` is admin-only, like every other setup setting.

## Match queue

`/queue` (admin-gated) keeps one ordered list of upcoming matches so the
field always has a known **next match**. Two things feed it:

- **A schedule** — the backbone of an event day. The **Schedule** card
  generates one from the teams here today (matches per team, shape, first
  match time and minutes between matches: every team plays the same
  number of matches, never against itself, never back to back when the
  numbers allow), or reads one pasted in, one match per line
  (`14:05 1234 5678 v 2468 1357`, `red: 1 2 | blue: 3 4`, or a plain list
  split by the shape). Both preview first, then add to the queue or
  replace the queued matches. Single matches can also be typed in.
- **The fill line** — teams press **Play next** on their own page (with an
  optional Red/Blue wish) and wait in order. The queue manager forms the
  next match from the front of the line with whatever shape suits the
  moment — 1v1 for a demo, 2v2 early in the day, 3v3 once everything
  works — and it goes ahead of the schedule. Short lines form short
  matches when allowed. The line is closed until the queue manager opens
  it, so a day with no queue manager gathers no line. Teams can also join
  from [the teams' page](#the-teams-page), and the queue manager can add
  one by number on `/queue`.

The **Next up** card, on `/queue` and at the top of `/match`, shows the
match to set up next with three buttons:

- **Set up next match** does everything: every robot in the match goes on
  the pending Wi-Fi list from its saved credentials (a robot already on
  the field is kept; everyone else's post-match release stands), the list
  is applied as one radio update, the match is created, and each robot is
  joined to its alliance. Teams still press Ready.
- **Stage Wi-Fi only** and **Create match only** do one half each.

A team with no saved Wi-Fi, or no robot on the field yet, is reported and
the rest of the match is still set up; it can join from its page when its
robot arrives. The match is **on deck** from then on, **playing** once it
starts, and **played** when it ends.

**No-shows**: with a no-show time set, a team on deck with no robot on the
field and no join by the deadline is flagged on the Next up card and on
its own page; tap **swap** to bring in the next team from the line (a
no-show that came from the line goes to the back of it).

Teams see where they stand at the top of their page: "You're in Match 12
on the Red alliance — next up", "3rd in line", or the Play next button.

### The teams' page

`/line` is the queue for teams, with no login: the match playing, the one on
deck, the next few, and the line. A team types its number to see where it
stands, join the line, or leave it. Match notes are left out.

- **On a phone,** the page remembers the team.
- **On a tablet on the wall,** open `/line?kiosk`. It adds a number pad and
  the QR codes, and goes back to the number pad after 20 seconds untouched.
  Right after joining, **Undo** takes the team back out.

Three settings on `/queue`, under **Settings**, control it:

- **Who can join or leave the line:**
  - **Anyone** (the default): anyone can add or remove any team.
  - **Team logins**: a team with a password has to be logged in. A team
    without one stays open to anyone.
  - **Staff only**: only field staff change the line. Teams still see it.

  This covers the team pages' **Play next** button too.

- **Teams can open the queue over the internet** (off by default): the queue also
  goes to browsers off the field network, so a phone on cellular works. Off
  site, joining and leaving is limited to 10 changes a minute per address
  and 60 in all. A proxy in front of pFMS has to let `/line` through; see
  [setup.md](setup.md#external-access).
- **Guest Wi-Fi for the tablet's QR code:** with a name saved, the tablet
  shows a QR code that joins a phone to that network, next to the one that
  opens the page. The password goes only to pages on the field network, and
  anyone who scans the code can read it, so use a guest network.

### The queue on a TV

The scoreboard page has a **queue view**: the queue full screen, for a TV in
the pits or by the field. It shows the match playing now, the one on deck
(no-shows struck through), the next five, and the fill line in order with
each team's alliance color if it asked for one.

- **In a browser:** the **📋 queue** chip on the scoreboard, or the **Queue
  display** link on `/queue`, which opens `/scores?view=queue`. The choice
  is remembered per browser, like the leaderboard view.
- **On a Cast TV or the wired display:** switch to the queue view before casting, or tap the
  display's view chip under **Admin → Scoring → Displays** until it reads
  **📋 queue** (it cycles scoreboard → leaderboard → queue).

**The queue stays on the field network** unless **Teams can open the queue over the
internet** is on. `/scores` is public, but pFMS sends the queue only to a
scoreboard page on an on-site address (the same rule as the field's own
pages, and never another site's page). Anywhere else the queue view says it
is only shown on the field network. A TV at the
field that loads the public name gets the queue as long as that name
resolves to the field's host on site (split DNS); a Chromecast that skips
the network's DNS and goes through the internet reads as off site. pFMS
logs each scoreboard connection's address with `on site` or `off site`.

### Nudges: Slack and push

Each team picks, at the bottom of its Robots tab under **Match nudges**,
how it wants to hear that it is next up, on deck, or being waited for:

- **The page banner** — always on.
- **A Slack DM** — to Slack members whose display name contains the team
  number (the same lookup the practice-day notifier uses). Only offered
  once field staff have connected Slack on `/admin`.
- **A notification on this device** — web push. Ticking it asks the
  browser for permission and subscribes the device; a team can subscribe
  several devices and **Send a test notification** to all of them. A
  device the push service reports gone is forgotten automatically.

Each nudge goes once per team per match. Push needs the site over HTTPS
(the field's public address, or the LAN name behind Caddy's certificate)
and the first run generates the VAPID key pair into `push-keys.json` —
keep that file, since every subscribed device is bound to it.

The team page is installable as an app named for the team ("Team 1234"
opens on that page); installed, pushes arrive with the tab closed. On an
iPhone, Add to Home Screen first, then turn notifications on from the app.

## The Match Window

Tapping **Join** also opens a small match window for that station:

- **Before the match:** everyone's ready status with a Ready toggle,
  A-Stop pre-arm, and this robot's E-Stop (a single tap).
- **From the countdown:** the phase and timer, dominated by a giant A-Stop
  button through auto. It closes itself after the match (a checkbox lets
  it close at match start instead).
- A 🔊/🔇 toggle plays the match audio (countdown, horn, phase cues) for
  that station — off by default, since the window is often next to the
  field speaker.

Because it opens from the Join tap itself, no pop-up permission is
needed — just keep it open. If it got closed, allow pop-ups for the field
site (or use the **Pop Out** button) to bring it back.

## Auto Winner and the Match Timeline

In a game with an auto winner (REBUILT: which alliance's goal goes inactive
first during the teleop shifts), it can be set to scores-based, pre-selected
(red/blue), or manually chosen during a pause between auto and teleop. A
game without one hides the control, and skipping auto needs no winner.

The match timeline draws the game's periods, labelled with the game's name:
auto, the pause, each teleop period, the endgame. A period that switches a
goal off is coloured by the alliance that scores in it — solid red/blue when
the auto winner is known (REBUILT's 25-second shifts), diagonal stripes while
it isn't. Periods with both goals on are green.

## Match Audio

Sound effects play on phase transitions via a detected system audio player
(`aplay`, `paplay`, `ffplay`, `mpv`, `play`, or `afplay`). Place `.wav`
files in `sounds/`:

| Sound            | Played on                                                       |
| ---------------- | --------------------------------------------------------------- |
| `countdown1`–`4` | Start of the 3-second countdown (see below)                     |
| `start`          | Auto begins without a countdown (e.g. after pause)              |
| `end`            | End of auto, and normal match end                               |
| `resume`         | autoPause → teleop                                              |
| `resume321`      | Resume countdown — tones at 0/1/2 s, "live" tone at 3 s         |
| `warning`        | Teleop → endgame                                                |
| `pause`          | Match paused, or a resume countdown cancelled                   |
| `abort`          | Match cancelled, field e-stopped, emptied, or countdown aborted |
| `getready`       | Ready-check announcement                                        |

A [game](games.md) can also cue one of these as teleop moves from one of its
periods to the next (a period's `cue`). REBUILT cues none.

A spoken "3… 2… 1…" announcer plays when the countdown begins:
`countdown1.wav`–`countdown4.wav` are pre-timed clips (four different
voices) with the numbers at 0/1/2 seconds and the charge horn baked in at
exactly 3 seconds — no separate start sound plays after a countdown. The
voice is picked per match from the match id (char-sum mod 4, implemented
identically on the server and in the browser), so the field speaker and
every open page agree.

Each variant must remain a single clip: the server plays sounds through an
exclusive ALSA device, so separate clips would race each other and drop
sounds. The chosen ALSA device persists in `audio-config.json`.

Sounds are optional individually — at startup the server scans `sounds/`
and only registers the files that exist, so a missing clip means that
transition is silent rather than an error. The same files must also reach
the web root as `/sounds/*.wav` for browsers to play match audio
(`update.sh` handles this; a hand-rolled deploy must copy them).

`pause.wav` and `resume321.wav` are synthesized tones rather than
recordings, generated by `bun scripts/generate-sounds.ts` (pass `--force`
to overwrite). Edit the constants in that script — or just drop your own
recordings over the files — if you'd rather have something else.

Every clip is levelled to **−14 LUFS** integrated loudness with a −1 dBFS
peak ceiling, so no cue comes out louder or quieter than the rest over the
field speaker — the field's volume is then set once, at the mixer.
`src/sounds.test.ts` enforces this for every file in `sounds/` (±0.5 LU),
using a BS.1770 meter in `src/loudness.ts` that reads within ~0.1 LU of
ffmpeg's `ebur128`. The generator levels its tones itself. When you add or
replace a recording, match it:

```bash
ffmpeg -i in.wav -af ebur128 -f null -                     # read "I:" (LUFS)
ffmpeg -i in.wav -af "volume=<−14 minus I>dB,alimiter=limit=0.891:level=0:latency=1" \
  -c:a pcm_s16le out.wav                                   # keep the sample rate
```

`latency=1` matters for the countdown clips: it compensates the limiter's
look-ahead, so the horn still lands at exactly 3.0 seconds.

## Speed Challenge

A **speed challenge** is a field event rather than a match: one robot (or
two racing each other) is enabled for a window the host chooses, and staff
tally laps by hand. It exists because a practice field gets used for
things that aren't matches — obstacle courses, driver-skill runs, anything
where "go for 60 seconds" is the whole rule set.

Pick it from the format switch on `/match` while setting a match up. The
window is 30/45/60/90/120 s as one-tap chips, or stepped 5 s at a time
between 10 s and 5 minutes. Two timing styles:

| Timing      | Clock       | Ends when                                  | Ranked by                   |
| ----------- | ----------- | ------------------------------------------ | --------------------------- |
| `window`    | Counts down | The buzzer                                 | Laps, less the penalty cost |
| `stopwatch` | Counts up   | Staff press Finish (window is the cap)     | Time, plus the penalty cost |
| `relay`     | Counts up   | The last robot is home (window is the cap) | Time, plus the penalty cost |

Everything else about a match still applies: the ready check, the 3-2-1
countdown and horn, E-Stop and A-Stop, pause and resume, video recording,
and the post-match QR code. What a challenge does **not** have is an
autonomous period, the game's periods (REBUILT's alliance shifts), an
endgame, or an auto winner — so no goal ever goes inactive during one, and
balls scored count normally. It runs the same whatever game is selected.

The format sticks between runs, so an event host picks it once rather than
every time. The setup card and the TV both say "Speed Challenge" so a run
can't be mistaken for a 0–0 match.

**What a penalty costs** is set on the same screen: a lap (default 1) in a
window run, or seconds on the clock (default 5) in a stopwatch run. The two
are stored separately, so switching timing can't reinterpret "5 seconds" as
"5 laps". **Zero is allowed** — staff can tally fouls for the record without
them changing the result.

Each finished run records the cost that was in force when it happened, and the
leaderboard scores it with that. Changing the cost part-way through an event
therefore applies from the next run on; it does not re-score the morning.

### Tallying

While a run is going, `/match` shows a large **Lap** button per alliance
with Undo beside it and a **Penalty** button. Counts travel as deltas, not
totals, so two people tallying the same run can't overwrite each other,
and taps before the horn are refused. The tally stays editable through the
post-match wrap-up — a miscount is always noticed a few seconds too late —
and corrections made there are written back to the history entry.

In a stopwatch run each alliance gets a **Finish** button, which stops that
alliance's robot where it stands and records its time; once everyone on the
field has finished, the run ends rather than waiting out the cap. An
alliance that never finishes keeps no time at all — a DNF, which ranks
behind every finish however many laps it managed.

### Relay race

A **relay** is a stopwatch run where each alliance's robots go one at a
time: red 1 and blue 1 go on the horn, do the course, come home, and hand off
to red 2 and blue 2. The first alliance with every robot home wins. Legs run
in match-slot order (the order the teams joined), frozen when the run
starts — swap or kick before the horn to change it.

How the baton passes is the **hand-off** setting on the setup card:

| Hand-off | Who is enabled             | What sends the next robot                                         |
| -------- | -------------------------- | ----------------------------------------------------------------- |
| `staff`  | One robot per alliance     | A line ref presses **Home** on `/match` or `/staff`               |
| `ds`     | One robot per alliance     | The runner presses Disable on its own Driver Station (or console) |
| `manual` | Every robot, from the horn | Nobody — a plain timer; staff press Finish when the last is home  |

In `staff` and `ds` hand-offs the FMS holds every other robot disabled: the
station console says "Relay — not your leg" and the re-enable button does
nothing until it is that robot's turn. Pressing Home on the last robot stops
the alliance's clock, exactly like Finish in a stopwatch run, and each
hand-off records a split so the summary shows every leg's time.

The `ds` hand-off only works with the **legacy NI Driver Station**. The
2027 SystemCore DS never reports itself enabled, and pFMS only honours a
disable from it after an enabled→disabled transition, so its Disable is
never seen as a hand-off. The Home button stays available as a backup in
`ds` mode, so a mixed field can still be run by the line ref.

A line ref standing at one end of the field picks their side with the
**Both / Red / Blue** buttons on `/staff` to get just that side's hand-off
and penalty buttons on their phone. The choice lands in the URL
(`?alliance=red`), so it survives a reload and can be bookmarked.

### Leaderboard

The leaderboard is a view over match history, not a store of its own: each
challenge run's history entry carries its timing and per-alliance tally.
One row per set of teams showing their best attempt, with the number of
runs they've had. Window, stopwatch and relay runs are ranked in separate
tables — they aren't comparable. Ties go to whoever got there first.

It ranks **today's** runs by default — those since midnight on the field's
own clock — so one event's results don't carry into the next. The **Today /
All time** toggle on its `/match` card switches every leaderboard (the card,
the scoreboard, leaderboard TVs) to every run in history and back; like the
TV switch below, it goes back to Today when pFMS restarts. The card stays on
`/match` on a day with no runs yet, as long as history has any, so All time
is always one click away.

It appears on `/match` while the field is idle, and a TV can show it two
ways — both opt-in, because history keeps every past event's runs and a
leaderboard that showed whenever one existed would sit on the TVs through
ordinary practice days:

- **A leaderboard TV.** Set a display to the leaderboard view and the whole
  screen is the leaderboard: every table in its own column (top 10), with a
  strip across the top following the run on the field — who's up, the
  clock, each alliance's laps or time. On a browser, use the **🏆
  leaderboard** chip on the scoreboard (or open `/scores?view=leaderboard`,
  over https — the http→https redirect drops query strings), and **📊
  scoreboard** to go back; the choice is remembered per browser. For a Cast
  TV, use its **scoreboard / leaderboard** chip under **Admin → Scoring →
  Displays**, or switch view before casting.
- **Between runs on the scoreboard.** The **Show on the scoreboard TVs**
  switch on `/match` puts the top 5 on the bottom of every scoreboard
  between runs, so a single TV is the leaderboard while the next team lines
  up. It is off by default and turns itself off when pFMS restarts.

## Match History

Finished matches are recorded (teams, per-alliance scores, auto winner,
end reason, duration) to `match-history.json` (last 250 matches — a field
event can put a hundred challenge runs through it in a weekend, and the
leaderboard reads back from this list). Duration
is wall-clock from start to end and **includes any time the match spent
paused**, so it can exceed the sum of the periods. The
`/match` page shows recent history while the field is idle, including
reviewed scores when a match has been re-scored through the
[match review API](scoring.md#match-review) — a reviewed value overrides
the live sensor count, and disagreements are highlighted, with a link to
the recording review page when one was registered.

### Investigating a match incident

Start from `match-history.json` for the **whole day**, not the journal
window around the one match — the first two passes at the 2026-09-13
incidents both went wrong by reasoning from a single match's logs. Once the
right match and minute are identified, go to the journal for that minute.

Reading the journal: a station changing colour while already joined logs
`switched to`, a fresh join logs `joined`, and the controller's Swap button
logs `swapped to`. Note that journald drops pFMS lines under load, so a
missing line is weak evidence — confirm against `match-history.json` or a
packet capture before concluding anything from an absence.

## Match Video Recording

pFMS can keep a full video of every match, independent of the score-review
integration. In **Admin → Video → Match Video Recording** (`/admin#video`), list one or more stream
URLs (anything ffmpeg can pull — for the field's stitchd/MediaMTX that is
`rtsp://<host>:8554/<stream>`), enable the ones to record, and **Test** each
before saving. Use the stream server's IPv4 address: on the reference field
the server can't resolve the bare hostname, and the FQDN resolves only to
IPv6 while stitchd listens on IPv4. From the next match on:

- One ffmpeg per enabled stream starts as soon as the field is startable
  (ready check open, every team and required staff role ready) — so the
  hold-to-start, the countdown and the first seconds of auto are on tape —
  keeps running through pauses, and stops 5 s after the match ends. A
  pre-roll whose match never starts (or is aborted in the countdown) is
  discarded. The video is copied as-is (no transcoding), so the only cost is
  disk: roughly 1 MB/s per stream at 8–12 Mbps.
- Capture goes to fragmented MP4 parts, which stay playable if anything dies
  mid-match. If the source drops, recording resumes into a new part; at the
  end the parts are joined and remuxed into a normal `+faststart` MP4.
- The files are attached to the match in **Match History** (`/match`) and on
  each participating team's **station page** (that team's last five
  recorded matches, matched by team number — not by slot, so a team never
  sees videos left behind by whoever used the slot before them), with one
  download button per stream. Downloads are served by the backend at
  `/api/recordings/<matchId>/<file>` with a friendly attachment name and
  Range support, so a browser can also scrub through them; the same path
  with `?thumb=1` returns a JPEG poster frame, and the sidecar names
  (`/api/recordings/<matchId>/metadata.json` and the two CSVs) return those
  files.
- **`/recordings`** is open to anyone, no login: every match and practice
  run still kept, each opening into its videos, and the field timelapse
  archive below. It changes no settings (those are in Admin → Video). A
  browser logged in as admin (the token stored by `/admin`) also sees the
  disk view and the delete and build-a-film controls; the server checks
  admin again for every delete or build, whoever sends it.
- For an admin, **Recordings on Disk** opens with the whole disk as one bar:
  match videos, team clips, the timelapse (films, scrub copies, stills),
  everything else on the disk (system, programs, reserved blocks) and what
  is free, with a mark at the free-space floor where team clips pause. Every
  number is in the legend beside it (`MatchRecorder.measureStorage()`, which
  walks every file, nested timelapse days included). Sizes there are in the
  same GB as the floor setting, `df -h` and the Slack notes (1024³ bytes).
  Below it: the last week's growth by kind, and how long the free space
  lasts at that rate — counting matches and timelapse only, since team clips
  hold at a week's worth. Then everything still stored (matches and
  practice runs, with dates, teams and sizes) and per-team totals. Every row shows a poster frame and opens into the
  recording itself: a player per stream, its download, the data recorded
  alongside it (`metadata.json`, `scores.csv`, `telemetry.csv`) and a link
  to the match's public summary page. All times shown are the local time of
  the device you are reading them on. Poster frames are made by ffmpeg in
  the background — a minute after pFMS starts, after every match, and every
  five minutes for new practice clips; one at a time, never while a match is
  being recorded — and cached beside the video, so the list normally opens
  instantly. A row shown before its frame is ready gets one made on the spot
  (two at a time at most, ahead of the background queue). An admin can
  delete any recording there, or everything older than N days at once; deleted
  matches keep their history entry but lose their download buttons.
- Each match directory carries a `recording.json` sidecar.

#### How long things are kept, and what happens when the disk fills

Three kinds of video, three lifetimes, each its own setting:

| What                               | Kept              | Set in        |
| ---------------------------------- | ----------------- | ------------- |
| Match videos                       | 30 days           | Admin → Video |
| Teams' practice clips              | 7 days            | Admin → Video |
| Timelapse chunks / archival frames | 60 days / forever | Admin → Video |

An hourly sweep deletes what is past its window (`MatchRecorder.sweep()`:
`practice-*` directories by the clip window, every other one by the match
window; the timelapse sweeps itself). Practice clips are the short one on
purpose: there are far more of them — every enable of every robot, a
separate file per robot — at about 5.5 GB per hour of enable time, and they
are the team's to take home, not the field's record. The practice-day page
and the Slack message both say how long each is kept.

Free space on the recordings volume is checked every minute against two
floors:

- **Under the configured floor (default 25 GB): practice clips pause.** A
  clip in progress is closed and kept, no new one starts, and the ring
  buffer stops. Matches are still recorded. Nothing is deleted early — the
  week-long window is what frees the space — so clips resume by themselves,
  or sooner if an admin deletes some. The station page tells the team why,
  and the admin page shows a warning.
- **Under 2 GB (fixed): nothing is recorded, matches included.** Match
  history, settings and logs live on the same volume, and a full disk
  breaks more than video.

Each crossing is posted once to the Slack support channel — clips paused,
recording stopped, room again — saying what stopped and where to free
space. The level last announced is remembered across restarts
(`recordings/.space-state.json`), so a deploy while the disk is low does not
say it again.

A volume whose free space cannot be read counts as fine: a failed
measurement must not stop recording.

Environment seeds (`MATCH_RECORDING_STREAMS`, `MATCH_RECORDINGS_DIR`,
`MATCH_RECORDING_RETENTION_DAYS`) are in [configuration.md](configuration.md#scoring--scoreboard);
values saved in the admin panel win.

### Post-match QR code and match summary

When a match ends, the scoreboard shows a QR code in its corner. It opens
`/matches/<token>` — a summary of that match (teams, scores including
any human review, auto winner, duration) with a player and download button
for each recorded stream. The token is 32 random characters minted when the
match started; it grants read access to that one match and nothing else, so
the page needs no login and works from a phone on cellular as long as
`PUBLIC_URL` points at an address the field is reachable at (the reverse
proxy must serve `/matches/*` as the scores page and expose it, `/assets/*`
and `/api/public/*` without its access check). The `/match` page offers the same link ("Summary", "Copy
link") for every match in history and shows the QR code after each match.

### Record while enabled (practice runs)

Most field time is not matches: a robot is enabled from its own Driver
Station for a minute at a time. **Every team gets a clip of every such
enable by default**, from 3 s before the robot was enabled to 3 s after it
was disabled. A team that doesn't want them unticks **Record while enabled**
on its station page (the Video card); that choice is remembered.

How it works (`src/practiceRecorder.ts`):

- While any recording team is on the field (its DS or robot is sending
  telemetry) one ffmpeg per enabled stream pulls the source continuously
  into 1 s MPEG-TS segments under `recordings/.practice-buffer/`, and
  segments older than ~15 s are deleted. That ring buffer is what makes the
  3 s pre-roll possible; it costs one extra RTSP reader per stream and no
  transcoding. The buffer stops when no recording robot has been heard from
  for 15 s.
- An enable (the DS status's enabled bit, outside a match) starts that
  robot's run; its disable ends it. Every robot gets its own clip cut to its
  own times — six robots running independently make six files of the same
  field view, not one.
- **A disable and a re-enable within 6 s stay one clip**, gap and all.
  Drivers stop to reposition, reset a mechanism or re-home, and cutting
  there would split the thing they were working on across two videos. The
  window is measured from the disable and checked once a second, so the real
  cutoff is 6–7 s; the clip still ends one 3 s pad after the _last_ disable.
  A run longer than 20 minutes is split regardless.
- The segments spanning the window are joined (`-c copy`, `+faststart`)
  into `recordings/practice-<stamp>-<id>/<stream>.mp4` with the same
  `recording.json` sidecar matches have, so the retention sweep treats runs
  and matches alike. Padding is "at least 3 s": segments split on keyframes,
  so up to one GOP more can be included on either side.
- Matches are the match recorder's job. The buffer stops and a run in
  progress is closed the moment a match leaves the idle/created phases.
- **No clips while matches are being run.** While a match is set up on the
  field (any phase but idle) or the match queue is in use (the line is open,
  or a match is queued, on deck or playing), enables are not recorded:
  every match is recorded anyway, and a clip of each pit-side enable on a
  scrimmage day is noise at 5.5 GB an hour. A clip in progress when that
  begins is closed there and kept. The station page says so in place of the
  usual hint. A line left open by mistake would keep clips off for good, so
  an open line with nobody in it, nothing queued and no match on the field
  for three hours closes itself. Clips are paused the same way when the disk
  is short of space
  ([how long things are kept](#how-long-things-are-kept-and-what-happens-when-the-disk-fills)).

Runs are listed on the team's station page next to its matches, and are
indexed in `practice-recordings.json` (teams that opted out, runs, day
tokens).

### Recording metadata: balls scored and telemetry

Every recording — match or practice run — gets three sidecars written by
`src/sessionMetadata.ts` from a rolling half-hour record of the field:

- `metadata.json` — every score event the goal sensors reported during the
  window, exactly as the scoring engine judged it (element, alliance, when
  the ball scored, phase/sub-period, whether it counted and why not), plus
  every robot's telemetry samples (battery voltage and the sag floor between
  broadcasts, RTT, lost packets, CAN utilisation, DS CPU, brownout, the DS
  status: enabled, mode, E-Stop/A-Stop, robot comms, and the field's own round
  trip and packet loss to the robot). The field radio's status is in samples of
  its own, one whenever it changes (about every 5 s): Wi-Fi quality, signal,
  noise, and bandwidth.
- `scores.csv` and `telemetry.csv` — the same, one row per event/sample,
  with a `video_s` column (seconds into the recording) so a row can be found
  in the clip.

The window for a match is the recording's window (pre-roll to post-roll);
for a practice run it is the padded enable window.

### Practice day links

Each team gets one link per practice day, `/practice/<token>`, listing every
match and practice run the team was part of that day with the videos,
the sidecars, and one **Download everything** zip (store-only, ZIP64, built
by `src/zipStream.ts` — MP4s don't compress, and a day can exceed 4 GB).
Each entry carries an **activity strip**: a thin map of the video showing
how many balls were scored in each slice (red above, blue below) and the
spans where that team's robot was enabled. It is what makes a column of
clips comparable at a glance — where the scoring bursts were, and where the
driver was stopped, including the gaps inside a merged clip. Tapping it
jumps every player for that recording to the moment under your finger. The
data is binned server-side from `metadata.json` (`activityFor` in
`src/sessionMetadata.ts`, at most 120 bins) and ships with the listing, so
the strip costs no extra request.

A practice day runs 04:00–04:00 local, so a session past midnight stays
together. The token is 32 random characters minted with the day's first
recording; it grants that team's recordings for that day and nothing else,
the same model as the match summary link. The station page shows the link
("Today's videos") as soon as the first recording exists, with a copy
button, for taking home.

The data is at `/api/public/practice/<token>` (`src/practiceApi.ts`), which
like `/api/public/match/*` must be reachable without the external-access
check, and the page path `/practice/*` must be served as the scores bundle
by the reverse proxy exactly as `/matches/*` is.

### Spare robots on 99xx team numbers

Some teams set their second robot up as a 99xx team number (5940's spare
as 9940), because other software can't tell two identical `10.TE.AM.x`
subnets apart. pFMS could (see [Duplicate Team Handling](network.md#duplicate-team-handling)),
but on the field the robot stays exactly what it was set up as: 9940's own
SSID, `10.99.40.x`, station and routes. Nothing on the network changes.

What changes is where its records go, and what it's called. Team numbers
9900–9999 are reserved for this, so 9940's team page asks which team the
robot is for today. Once linked:

- 9940's practice runs, and the matches it played that day, are filed under
  5940's practice day: on 5940's day link and in its zip, in the mentors'
  Slack message, and in both team pages' video lists.
- `/match`, its match history and the public match summary call it
  **5940 B** (a second spare that day is 5940 C). Past days keep the name
  they had.

Runs and match history keep the robot's own number; the link is applied
when reading, so it covers the whole day whenever it is made, and
**Unlink** (on either page) puts it all back. A link lasts one practice day
(`team-links.json`, `src/teamLinkStore.ts`); the next day the page asks
again.

**Team passwords are respected.** If 5940 has set a team password, linking
(and unlinking) takes a device logged in as 5940, so the 9940 page offers
5940's login right there. A 99xx number can never have a password of its
own: it only ever borrows the team it joins. While linked, 9940's settings
(Wi-Fi, internet, ports, recording, and so on) are 5940's too: they need
5940's login, and 9940's page offers it. If 5940's robots are locked to its
own laptops, 9940 is too. Moving a linked spare to another team takes the
login of the team that has it now. An admin can link anything. A team without
a password can be linked from the spare's page by anyone, the same trust as the
rest of the team page. Where the field
[makes every team log in](support.md#making-every-team-log-in), linking always
takes the team's login, and nobody reaches a spare until it's linked.

**Automatically.** When a 99xx robot is enabled with a Wi-Fi passphrase
that only one real team's saved robots use, pFMS links it to that team for
the day. A passphrase two teams share decides nothing, a team with a
password is never linked automatically, and a robot someone unlinked isn't
re-linked until the next day.

### Sending the link to the team's mentors

When a team that recorded something has been quiet for 20 minutes (no robot
heard from, no run or match ending) — or the practice day rolls over — the
link is sent on Slack, once per team per day, as a direct message to
everyone on that team (`src/practiceNotifier.ts`). Who is on a team is read
off Slack names, which is how the pfms-support workspace already works:
any 1–5 digit number in a member's display name, real name or title
("Mark 5940", "Aidan Honnold (5940)", "Stephan Massalt (971/9584)",
"Christina Lee (Team 6036)"). Nothing to configure; a mentor who wants the
links puts their team number in their Slack name. Later recordings that day
land on the same live link; nothing is re-sent. A team nobody in Slack
claims gets nothing, and nothing is posted about it: with every team
recording by default, those notes would be most of the support channel. The
day stays unsent, so a mentor who adds their number later still gets the
link. This needs only the `users:read` and `chat:write` scopes the bot
already has.

## Long-Term Field Timelapse

**Admin → Video → Field Timelapse** (off until switched on) keeps a record of the
field over a season, using the same streams as match recording. Two things
behind one switch:

- **Archival frames.** At a few fixed local times a day (default 09:00,
  13:00, 17:00), one full-resolution JPEG per enabled stream. On the
  reference field's 12 MP stitched stream that is about 3 MB a frame, so
  three a day is ~3.4 GB a year. They are kept as stills, not video, so a
  film can be re-rendered later at any size — including crops and pans a
  finished film would have thrown away.
- **A fast timelapse while robots are here.** Any packet from any Driver
  Station starts it; it keeps running for five minutes after the last one,
  so a practice night is one piece rather than confetti. It pauses from the
  countdown to the final buzzer — the match recorder owns the streams then,
  at full rate — and picks up again for the post-match count. Once a
  match's recording is finished, a chunk is made from it at the same
  settings (a keyframe-only decode of a few minutes of file: seconds of
  CPU), so the film runs straight through every match. At startup, matches
  still on disk that have no chunk yet (recorded before this existed, or
  while it was off) get one too, unless they are older than the practice
  films are kept or the live timelapse already covers most of the match. The default samples
  keyframes only, which costs about a fifth of the CPU of decoding every
  frame to keep one, and runs at 60× — a three-hour practice is three
  minutes of film, about 60 MB. "Every second" instead gives 30× and
  smoother motion for roughly the same disk, at most of a CPU core.

Every chunk is **finalized** once it closes, for the viewer:

- a sidecar (`<chunk>.json`) records the wall-clock span it covers and its
  length as film, which is what places it on the timeline;
- the chunk is remuxed to a faststart MP4, so a browser can seek anywhere in
  it at once (it is captured fragmented, so a crash still leaves a playable
  file);
- a sheet of small frames (`<chunk>.scrub.jpg`, one 160 px tile per 20 s of
  field time) is cut from it, for the hover preview and the filmstrip;
- a **scrub copy** (`<chunk>.scrub.m4v`) is encoded: the same frames at the
  same times, 960 px wide, with every frame a keyframe. This is what a drag
  runs on — see below. It is about the size of the chunk itself, so the
  timelapse costs roughly twice the disk it did (~40 MB per hour on the
  field instead of ~20).

That is under two seconds of CPU per half-hour chunk on a desktop, runs one
at a time and never during a match, and chunks from before any of it existed
are brought up to date in the background at startup.

Alongside, a **field activity log** (`activity/<day>.jsonl`,
`src/fieldActivityLog.ts`) records what the timeline draws: when each
station had a robot (radio linked, or telemetry in the last 15 s — keyed by
the team on that station), when each robot was enabled, and every match
(copied from history, which only keeps 250). Spans still open are
checkpointed every 10 s, so a restart closes them where their evidence
ended rather than stretching them over the downtime. It is a few kB a day,
runs whether or not the timelapse is on, and is swept with the archival
frames.

Everything lives in `<recordings>/.timelapse/` — `frames/<day>/`,
`active/<day>/`, `activity/` and `renders/`. The leading dot keeps it clear
of the match retention sweep; the timelapse sweeps itself, with separate
retention for frames (default: forever) and practice films (default: 60
days).

### Watching it, and taking it away

**`/timelapse`** (open to anyone, like `/recordings`; also linked from both) is the place to watch it: one practice day (04:00–04:00) as **one
logical film**, not a list of files. Every chunk of the day — live capture
and the ones made from matches — is placed on the wall clock and played back
to back, skipping the quiet gaps between them; in a gap the archival still
taken in it is shown instead. Under the film is a timeline of the day:

- **Video** — where there is footage, drawn as a filmstrip from the chunks'
  scrub sheets, with a marker at each archival frame.
- **Matches** — one block per match (hover for the teams and score).
- **On field** — how many robots were here (grey) and enabled (green) at
  every moment.
- **One row per team** — when its robot was on the field, and each enable.

Crowds are **decimated** to the zoom: spans closer together than a few
pixels merge into one bar, shaded by how much of it was actually busy and
labelled with how many it holds (`×12`); hovering says how many enables and
how long, and double-clicking zooms to it, where they come apart again.

Scrubbing is built to keep up with a dragged mouse. Landing on a frame
in a chunk means decoding from its last keyframe — up to thirty 1920×1714
frames, about 52 ms measured in Chrome, so dragging on the chunk itself
updates at under 20 frames a second. A drag therefore never touches the
chunk: it seeks the chunk's scrub copy, laid over the film, where every
frame is a keyframe and a seek takes about 2.4 ms. When the drag ends the
chunk seeks once to that frame and the copy is taken away, so the picture
sharpens in place. Only one seek per video is ever in flight (newer targets
queue behind it, latest wins). Measured in Chrome on a real event day: 151
pointer moves in 2.6 s landed 132 frames, with no seek of the full chunk
until the release. Until a scrub copy has loaded — or for the chunk still
being written, which has none — the scrub sheet's tile stands in.

| Encoding of a half-hour chunk               | Size  | Seek, median | p90   |
| ------------------------------------------- | ----- | ------------ | ----- |
| The chunk: 1920 wide, keyframe every 30     | 16 MB | 52 ms        | 77 ms |
| 1920 wide, keyframe every 5                 | 59 MB | 23 ms        | 29 ms |
| 960 wide, keyframe every 5                  | 17 MB | 5 ms         | 8 ms  |
| **Scrub copy: 960 wide, every frame a key** | 24 MB | 2.4 ms       | 4 ms  |
| 640 wide, every frame a key                 | 12 MB | 1.7 ms       | 3 ms  |

The timeline is **continuous across days**: pan or zoom straight over a
04:00 boundary (a labelled divider) and the next day's data is fetched
around the view, a day to spare either side. It zooms out to three days.
The day picker, the previous/next-day buttons (labelled with the day they
go to; `[` and `]`) and playback running off the end of a day into the next
one with footage are all jumps along that one timeline.

Controls: drag on the timeline to scrub, wheel to zoom around the pointer,
drag the time axis (or Shift-drag) to pan, double-click to zoom to a match
or cluster; Space plays and pauses, ←/→ steps a frame (2 s of field time),
Shift ←/→ a minute, `,` and `.` jump to the previous/next match or enable,
`[` and `]` go to the previous/next day with footage, F fits the day's
activity. The speed menu runs from 15× to 960× real time.
The address bar follows the playhead (`/timelapse?day=…&t=…`), so a link
opens on the same moment. A view that includes now refreshes every 20 s.

The page reads `GET /api/timelapse/timeline?from=&to=` (the day assembled
server-side by `src/timelapseApi.ts` and `src/timelapseTimeline.ts`) and
`GET /api/timelapse/days` (the day picker). For days from before the field
activity log existed, robots come from the usage sessions (which bridge
link drops, so they look more continuous than they were) and enables from
practice runs (teams that recorded only); a dashed line marks where the log
takes over.

The admin section keeps the file-level tools:

- **Browse** a date range to get each day's frames as a strip of thumbnails
  (a small copy is written beside every archival frame at capture time, so a
  page of them costs ~40 kB each rather than 3 MB) and its practice films as
  play buttons. Clicking either loads it into a player at the top of the
  section — full-resolution frame, or the film with a scrubber.
- **Build one film for a date range** from either source: the daily frames
  encoded at a frame rate you pick (the season film), or every practice film
  in the range joined end to end. Joining is a stream copy when the chunks
  match, so it is near-instant; it falls back to a re-encode only if the
  capture settings changed partway through the range.
- **Films built** lists every film still on disk with its size, and plays,
  downloads or deletes each one. Rendering is on demand and one at a time, so
  it never competes with a match.

### Lights

Every archival frame looks the same only if the field is lit the same way.
Three ways to arrange that, and doing nothing is the default.

#### Home Assistant webhooks — no credential either way

The recommended one. Home Assistant owns the whole sequence; pFMS holds no
token, and does not guess how long the lights take:

```
pFMS  → POST /api/webhook/<start id>   {"nonce": "…"}
HA    → record the current light state, turn the lights on,
        wait until they report on
HA    → POST <pfms>/api/timelapse/lights-ready   {"nonce": "…"}
pFMS  → shutter, immediately
pFMS  → POST /api/webhook/<done id>    {"nonce": "…"}
HA    → restore what it recorded (or restore anyway, if pFMS goes quiet
        for longer than the automation's timeout)
```

The admin panel **generates the two webhook ids and writes the YAML** — a
`rest_command` for `configuration.yaml` (then `rest_command.reload`, no
restart), a one-line script, and the automation itself, with your entities
and timings filled in. Copy it into Home Assistant before leaving the page:
the ids are secrets, so once saved the server never sends them back to a
browser (regenerate if you need the YAML again, and update the automation to
match).

**Three traps, all learned the hard way on the reference field:**

_A fixture that does not answer must not skip the restore._ Home Assistant has
no try/finally: any action that raises ends the run. One Zigbee switch failing
to acknowledge `light.turn_on` ("Failed to send request: device did not
respond") did exactly that — every other light had come on, the run stopped
at that step, and the shop stayed lit. The generated automation therefore
marks both `light.turn_on` and the final `scene.turn_on` as
`continue_on_error: true`; if yours predates that, add it to both.

_The callback must not be able to kill its caller._ Calling the
`rest_command` straight from the automation reads better and is wrong:
`continue_on_error` does **not** suppress a missing-service error, so if the
command is absent — not yet reloaded, renamed, mistyped — the run aborts at
that step, the restore never happens, and every light stays on. That is why
the generated automation calls a one-line script with `script.turn_on`
instead: it is fire-and-forget, so whatever happens in there, the wait and
the restore below it still run. Verified by leaving the service missing on
purpose and watching the lights go back anyway.

_The request must arrive at Home Assistant from a private address._
`local_only: true` accepts private, loopback and link-local sources only. A
LAN running IPv6 hands out globally-scoped addresses, so a request from the
next rack over is judged remote — answered `200` and silently dropped, with
`Received remote request for local webhook …` in the log the only evidence
(HA answers unregistered and rejected webhooks identically).

That does **not** mean giving up `https://`. Keep the real hostname, so the
certificate is properly verified, and set **Connect to** to the IPv4 address:
pFMS then connects there rather than to whatever DNS returns — exactly what
`curl --resolve` does. Verified on the reference field: `https://` to the
public name, pinned to the LAN v4 address, valid Let's Encrypt certificate,
webhook accepted. What makes it work is the last hop — Home Assistant's own
reverse proxy forwards `X-Forwarded-For: <the v4 client>`, which is private,
so HA calls it local.

Why the callback rather than just firing a webhook and waiting: Home
Assistant's webhook handler runs the automation with
`hass.async_run_hass_job(...)` and returns an empty `200` _before any of it
happens_ (measured on the reference field: 8 ms, against a sequence that takes
seconds), and custom webhook responses are still unimplemented. A bare
webhook therefore cannot tell you whether the lights came on — every failure
looks like success. The callback is the only honest signal. If it does not
arrive within the configured window (default 20 s) the frame is still taken,
recorded as `lights: failed` with the reason, and the done webhook still
fires so the automation is released and the lights are never left up.

`/api/timelapse/lights-ready` is unauthenticated on purpose — the whole point
is that neither side stores a credential. Its credential is the 128-bit nonce
pFMS just minted: single use, and only accepted while a capture is actually
waiting. The worst a lucky guess achieves is one archival frame taken a few
seconds early.

#### Home Assistant token — the managed one

Paste the base URL and a long-lived access token, press **Connect**, and tick
the lights from the list that comes back. pFMS builds `scene/create`,
`light/turn_on` and `scene/turn_on` itself, and expands groups to their member
fixtures before snapshotting — a group's state is derived, so snapshotting the
group and restoring it would turn on members that were deliberately off.

This mode reports real errors (a failed service call comes back non-2xx), at
the cost of storing a token that can do anything its Home Assistant user can.
Make it from a **non-admin** user; HA tokens are not scoped.

#### Your own HTTP calls — the escape hatch

A short list of calls (method, URL, headers, JSON body) for each slot, run in
order, for Hue, Shelly, a relay board or a script behind a webhook.

#### Rules that apply to all of them

The lights are only touched **when nobody is here**: a running match, an
enabled robot, or any Driver Station heard from in the last five minutes all
skip them. The frame is still taken — the lights are left as whoever is in
the shop set them, since an occupied shop already has its lights on. Whatever
was recorded before the frame is restored after it, including in the failure
paths.

**Secrets are masked.** The settings go out to every internal client on
connect — station pages are not authenticated — so tokens, webhook ids and
custom header values are replaced with `••• unchanged •••` on the way out and
restored on the way back in. They live in `setup-config.json` on the server.

Use **Capture now (with lights)** to prove the chain; the frame list says
whether the lights ran, were skipped, or failed and why.

### What it costs

Measured on the reference field (3686×3290 @ 30 fps, 12.3 Mbit/s h264):

| What                                     | Cost                     |
| ---------------------------------------- | ------------------------ |
| One archival frame (`-q:v 2`, full size) | ~3 MB, ~3 s to take      |
| Fast timelapse, keyframes only, crf 30   | ~19 MB per hour on field |
| Fast timelapse, every second, crf 30     | ~21 MB per hour on field |
| CPU, keyframes only                      | ~20 % of one core        |
| CPU, every second                        | ~85 % of one core        |

Frame rate barely moves the disk cost; `crf` does. The frames are retimed to
30 fps playback before encoding, which is what keeps them cheap — encoding a
timelapse at its capture rate costs roughly 20× more for identical frames.

Files are served at `/api/timelapse/frame/<day>/<name>.jpg`,
`/api/timelapse/active/<day>/<name>.mp4` and
`/api/timelapse/render/<name>.mp4`, with Range support and the same trust as
`/api/recordings`; `?download=1` sends an attachment. What exists is listed at
`/api/timelapse/list?from=&to=`, scanned off the disk rather than from the
log, so the page is right even after files are tidied by hand.

## WebSocket Message Reference

Match control happens over the app WebSocket. The main message types
(see `src/types.ts` for payloads):

- **Field timelapse:** `captureTimelapseFrame` (admin takes a frame now,
  optionally running the light actions), `renderTimelapse` (build a film from
  the frames or the practice chunks), `deleteTimelapseRender` →
  `timelapseState` broadcasts.
- **Practice recording:** `setPracticeRecording` (a station page ticks or
  unticks "record while enabled" for its team), `requestPracticeDayLink` → a
  `practiceDayLink` reply to that client only; broadcast
  `practiceRecordingState`.
- **Recordings on disk (admin):** `requestRecordingsInventory` →
  `recordingsInventory` to that client; `deleteRecording`,
  `deleteRecordingsBefore`.
- **Station self-service:** `stationJoinAlliance`, `stationLeave`,
  `stationReady`, `stationStartMatch`, `stationPauseMatch`,
  `stationResumeMatch`, `stationSelfDisable`,
  `stationSelfEStop`, `stationSelfAStop`, `stationSelfUndisable`,
  `stationClearAStop`
- **Controller:** `matchCreate`, `matchCancel`, `matchAbortCountdown`,
  `matchSwapStation`, `matchKickStation`, `matchSetAutoWinner`,
  `matchRequestReady`, `matchStaffIgnore`, `matchClear`,
  `updateMatchConfig`
- **Admin:** `adminStopMatch` (Cancel Match), `adminGlobalEStop` (field
  E-Stop latch), `adminClearFieldEStop`, `adminStationEStop`,
  `adminStationDisable`, `adminStationEnable`, `adminClearEStop`
- **Staff:** `staffReady`, `staffHeartbeat`
