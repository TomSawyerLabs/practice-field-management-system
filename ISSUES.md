# Known Issues & Technical Debt

## Flaky: savedTeamStore "its robots' own first" test

`src/savedTeamStore.test.ts:22` failed once in a full `bun test` run (1:30 PM PST
2026-11-20) and passes alone: `keysForTeam(1234)` returned `key00004` before
`robotkey`. Looks like passphrases saved in the same millisecond tie on their
timestamp. A flaky test makes every other thread's full run look red.

## Check per-laptop `ip rule` entries on the field server on a day with teams

The cleanup (`480bc89`) deployed in `0586d9a` with no team on the field, so two
things have only run against a fake kernel. Read-only on the field server, while laptops
are driving or routed:

- `ip rule list` should show rules numbered from 32765 down, one per laptop, no
  duplicates. This is the first real use of `ip rule add ... priority N`.
- After a graceful reload (`systemctl reload`) with teams on, the journal should
  show `Restored route preference`, and those laptops' rules should still be there.

If rules don't appear, or the journal shows `Could not remove stale ip rule`, that
matters: Drive and auto-connect depend on them. Close this entry once both are
seen. Background: `plans/ip-rule-cleanup.md`.

## The scoreboard socket shows match state to the internet

`/ws/scores` is open to everyone, on purpose, for `/scores` and Cast TVs. It sends
the whole `matchState`, which includes each connected Driver Station's address
(`connectedStations`), plus `stationChecks` and `telemetry` (seen 2026-10-30).
`/ws` no longer shows these to strangers (`plans/ws-internet-guard.md`). Matters
because this is the remaining way to read the field from outside: a trimmed public
copy of what the scoreboard actually draws would close it.

## Anyone on site can clear the field E-Stop

`adminClearFieldEStop` is `staff`, and `/match` clears aren't behind the operator
code (`plans/operator-login.md`), so clearing the field E-Stop lets every robot run
again with no login. The user chose to leave it open for now (2026-10-30). Revisit
later: an operator login for the field clear only, with a team still able to clear
its own from its DS.

## A laptop without the team's login can take a locked robot's drive session

The team network lock (`src/teamLock.ts`) keeps such a laptop's packets off the
robot, but `DriveSessions.claim` (`src/driveSessions.ts`) never asks about the lock,
and the `drive` message is open to anyone (`src/wsAccess.ts`). Found by reading the
code (2027-01-01), not tried. To reproduce: lock a team's network, then set the
Driver Station on a laptop that isn't logged in to that team number before the
team's own connects. Expected from the code: it gets the session, and the team's
laptop is blocked as a duplicate until the first goes quiet for 20 s. Matters
because one laptop could keep a team from driving, which is what the lock is for.
Background: `plans/team-password-login.md`.

## Stops still cut comms

An e-stop out of a match cuts a DS's control traffic (`stopCut` in
`src/matchEngine.ts`, `setStopCut` in `src/networkManager.ts`) until the DS is seen
to stop, and the team page's **Stop robot** cuts it for as long as it lasts. Matters
because the user doesn't want to cut comms, and would rather everything stayed
connected, but an e-stop has to act within 1 s, 250 ms at best (2026-10-30), and a
DS's next TCP handshake can be about 8 s away. Check 7 in
`plans/field-verification-checklist.md` shows whether a DS in local control obeys
the disabled UDP packets on its own. If it does, remove the cut, and move Team Stop
to the same field control. Note the journal's
`slotN: e-stop: <why>, N ms after the stop` lines, which time every real stop.

## Nothing warns about a running robot that isn't reporting to the field

A DS connected to its robot some other way (tethered, or the robot's own Wi-Fi)
never crosses the field, so it keeps driving while `/match`, `/csa` and the team's
page say E-STOPPED. `/match` and `/csa` warn once the robot's own status says it's
still enabled, but a robot whose replies don't cross the field sends pFMS nothing,
so there's no warning for it, only a note on those pages during any e-stop.
Matters because staff could still believe a running robot is stopped.

## Unverified behaviour we depend on

Each needs a field visit. What to try and what each result means is in
`plans/field-verification-checklist.md`.

- **Re-enable after a DS-side disable (check 1).** `undisable()` clears the
  field's latch and resumes enable packets, but a DS that latched a local Enter
  disable may not follow. There's no clean sample: since telemetry began on
  2026-09-27, every disable followed by a re-enable was a dropped DS or a lost
  robot link.
- **2027 DS stop reporting (check 2).** pFMS can't see a Disable pressed on a
  2027 DS: `dsReportedStatus` only counts a disable after seeing the enabled
  bit, which that DS never sets (0 of 37,736 telemetry rows for team 5940, whose
  e-stop and a-stop bits were never set either). The field would show that
  robot as enabled. Whether the DS signals a stop some other way is unknown.
- **DSes that keep reporting outside a match (checks 3, 4).** pFMS drops a DS
  that streams status while not in a match, so it returns to local control. It
  doesn't always take: 590 drops from 2026-10-09 to 2026-10-28, repeating every
  15 s, including 173 in 43 minutes for one DS of team 2813 on 2026-10-25. Nobody
  has looked at such a laptop, so it isn't known if the team could still drive.

## Depends on things outside this repo

- The balls-counter deployed on the GPU host runs from the unmerged branch
  `fix/package-for-latest-uv` (`897046d`, PR #1 open, mergeable, 9 ahead of
  master, as of 2026-10-30), not its master. A `git pull` on master there
  silently breaks match score recording.

## Not started

- The Blue Alliance reporting (from the match-review work) was scoped and
  never begun.

## SystemCore gaps

- pFMS can't read a SystemCore robot's own traffic yet. Since `cb0db29` it
  records UDP 1110 both ways but doesn't decode it, so outside a match there's
  no battery, link or dropout data for these robots. In a match, battery does
  show, because the DS reports it to the field. Waiting on a first capture
  (check 5 in `plans/field-verification-checklist.md`), then a parser:
  `plans/systemcore-robot-capture.md`.

## A robot just released can leave its slot a false "last linked"

`RadioManager` clears `lastLinked` when a change is applied, but the status poll
stamps it again while the radio still shows the old robot linked (seen 2026-10-30
on a fake radio). `/csa` then told a new team in that slot "dropped off the field
Wi-Fi, last linked 24 s ago", 1 s after it arrived. Matters because staff look for
a lost robot, not one still joining.

## An e-stop cut can still pulse for two robots of one team

The laptop-side copy of a DS control packet can't be matched to a station when a
team has two robots and pFMS doesn't know which robot that laptop drives
(`RobotPacketCapture.resolveStation` returns undefined rather than guess). While
the stop cut drops the forwarded copy, nothing reaches `noteDsControl`, so the wait
lapses after 2 s (`DS_CONTROL_QUIET_MS`), the cut lifts, and the next packet re-arms
it: the robot gets a burst of enabled packets about every 2 s. Seen by reading the
code, not on a field. Matters because it's the one case left of the pulsing fixed
for a deferred release: the laptop is the only thing that could say which robot.

## Most page actions throw if pressed while the socket is connecting

Stops now go through `stopDelivery`, but the other ~100 `ws?.send(...)` calls in
`frontend/src/hooks/useBackend.ts` don't. One pressed in the moment a socket is
CONNECTING throws `InvalidStateError` in the click handler, and one pressed while
it's closed is lost with no sign (Clear field E-Stop, Ready, Join). Reproduced in
headless Chrome. None of them stops a robot, so it's lost actions, not a safety gap.

## `/csa` still tells staff to release one of a team's two robots

With two robots of one team on the field and each of its laptops tied to its own
robot by **Drive**, `/csa` shows "Team N is on 2 stations at once… Their laptops
cannot tell which robot to drive" and suggests releasing one (seen 2026-12-31 on the
demo field, `scripts/demo-field/`, scene `practice`). Both robots were driving at the
time, each from its own laptop. Matters because running two robots at once is a
supported thing to do, and staff who follow the advice take a working robot off.

## A Driver Station already running when its robot comes up isn't NATed

Robots put on while their laptops' Driver Stations were already sending to
`10.TE.AM.2`: the robot keeps seeing the laptop's own address instead of pFMS's
`10.TE.AM.254`, for as long as the Driver Station stays open. Seen on 6 of 6 stations
2026-12-31 on the demo field (`scripts/demo-field/`), not on a real one. pFMS logs
"Robot link down … pFMS isn't forwarding that to the robot's network" though it is.
To see it: start scene `practice` without the `reopen` line in `lib.ts`, then
`conntrack -L -p udp | grep dport=1110` in the container; a flow with
`src=192.168.1.x` in both halves is one of them. Matters because a robot with a static
address and no gateway (or another gateway) can't answer such a laptop, which then
shows no robot communication until its Driver Station has been closed for 30 s.

## Most of what a Driver Station says about its robot never reaches a page or a recording

Its round trip to the robot, lost packets, CAN use, and its laptop's CPU. In the
demo field's match (2027-01-01), five roboRIO Driver Stations each sent two
readings a second for 160 s; the recording kept nine from one of them and none
from the other four. In real recordings, 138 of 233 robots have none either,
though some of those had no Driver Station that sends them. To see it, run
`scripts/demo-field/run.sh <out> match` and look at `rtt_ms` in the match
recording's `telemetry.csv`.

Matters because the team page's "Laptop ↔ robot" line, the packet and CPU
numbers on `/csa`, and its high round trip warning are blank when someone is
looking for a lag problem. Before fixing it: `/csa` and `/control` show only the newest
telemetry message, so numbers that come twice a second would flicker, and a
Driver Station says 255 ms when it has no answer.

## In the demo field, name lookups sometimes fail and the SystemCore robot isn't found

With six healthy robots on `scripts/demo-field` (2027-01-01), the equipment
checks for `radio.local` and `roboRIO-TEAM-FRC.local` said "no response" in some
runs and passed in others, usually for several robots at once. The SystemCore
robot, 2296, got "No roboRIO or SystemCore found on team subnet" every time. To
see it, run `scripts/demo-field/run.sh <out> practice` with `KEEP=1` and press
re-run on a team's Equipment tab a few times.

Matters if it isn't only the demo: a real team would see an amber Equipment tab
with nothing wrong, and a SystemCore team wouldn't get its checks. Nobody has
compared it with a real robot yet.
