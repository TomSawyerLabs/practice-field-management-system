# Deploy log

The one place for what pFMS is running, what is waiting to go out, and what each
open thread still owes. Owned by
[pFMS: deploys and recent changes](t3-thread://v1/mcp:b119bf7b-abb9-4a1c-b999-8675a10cf74f).

## Goal

One thread manages every pFMS push and deploy, so nothing goes out by accident
and nothing is lost between threads.

## Environment / context

- Repo: `C:\Users\camer\git\practice-field-configurator`, a shared tree.
  `TomSawyerLabs/practice-field-management-system`. Commit only your own paths:
  `git commit -- <paths>`.
- Ignore the older clone at `C:\Users\camer\git\practice-field-management-system`.
- The field server: `http://localhost:9005/health` gives `phase` and `version`. Port
  9005, not 3000. Everything read from the field server here is read-only.
- Bookings: Google calendar "All Field Events"
  (`bea8g5ik32q9mljspkcmpc5a30brlpd5@import.calendar.google.com`), an import of
  the scheduler, so it can lag. pFMS itself knows nothing about bookings.
- Deploy: `ssh field-server "cd practice-field-management-system && ./update.sh"`.
  It waits out a live match. See `.claude/skills/deploy/SKILL.md`.

## Rules (from the user, 2026-10-30)

- Pushing `master` or deploying needs the user's yes for that specific push and
  deploy, in this thread. No other thread pushes or deploys without that yes.
- Never force-push.
- Check for an active session before proposing a time, and say what teams notice.
- An addon version change needs its tag and release published before master goes
  out, or `bun run build` fails.
- Don't delete worktrees or branches without the user's yes.

## Deployed

| What                        | State                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Running on the field server | `b900673`, 2:47 AM PST (10:47Z) 2027-01-02, user's yes in the team-number alignment thread                   |
| `origin/master`             | `b900673`, 2:47 AM PST (10:47Z) 2027-01-02                                                                   |
| Last published release      | `build-20270102-0241-b900673`                                                                                |
| Addon                       | `mdns-socket-v0.3.0` (pinned TCP), published 1:02 PM PST (21:02Z) 2026-11-20; the field server fetched 0.3.0 |
| Release workflow            | Passed on `b900673`                                                                                          |
| Checked after deploy        | Health, journal, served bundle, and status codes; see the `b900673` entry                                    |

`8a2dd38` (2026-10-31). Before the deploy, at 1:08 PM PDT (20:08Z): phase idle, no team on any slot, no DS, no
pending radio commit, all six `eStop` false, no `fieldEStop`, no bookings. The admin
file is copied to `admin-auth.json.bak-before-scrypt-20261031` beside the original on
the field server, `0600`, identical to the original at the time. It's the only way back from
the scrypt upgrade.

After it: `/health` reports `8a2dd38` and `eStopped:false`. All three stale NAT rules
removed, none left. No `has team X but the config says`, no `Could not check the
bridges`, no radio reconfiguration, nothing matching error or exception in the journal.
From this PC, `ws://pfms.example/ws` still delivers `robotDropouts`, `firmwareStoreUpdate`
and `networkStats`, and `https://pfms.tomsawyerlabs.com/` answers 200.

Seen since: the user confirmed the login page from outside (2026-10-31), and
`admin-auth.json` upgraded at 3:46 PM PDT (22:46Z), now `0600`.

Not seen on the real system yet:

- **Real data in those three messages.** The field was empty, so they prove delivery,
  not contents. The `onFieldClient` move gets its real test with teams on.
- **`estop-state.json`.** It doesn't exist until the first stop. The service runs as
  root in a directory that holds its other state, so a write should work, but none
  has happened.

Earlier deploys: `4c4b24a` at 8:42 PM PDT and `c08e287` at 9:02 PM PDT on 2026-10-30.

Those two ran inside
Team 8048's 7:00–10:00 PM PDT booking, with the user's yes. Nobody was there: no team
on a station, no DS connected, no recording that night.

The on-site check sends a read-only `subscribe` to `ws://pfms.example/ws` from this PC
(`10.20.0.77`). An outsider gets `This only works from the field network`; this got
its data, both before and after the Caddy `X-Forwarded-For` change went live. A laptop
on the team network hasn't been tried. Look for that refusal next time teams are on.

Earlier on 2026-10-30: `67bb54e` at 5:17 PM PDT, `0586d9a` at 3:33 PM PDT.

Game layers (`1239b28`, from `563e474`): pushed and deployed from the game-layers
thread on the user's "deploy". Before: phase idle, no e-stop, no bookings in "All
Field Events" that night. After: `/health` `1239b28`, idle, `eStopped:false`; the
served bundle is `1239b28`; the journal shows `Games: rebuilt-2026, generic` and no
errors. No `games/` directory on the field server yet, so REBUILT runs as before. Not seen
yet: the /admin Game card in a browser, and a match on another game.

Web links (`64949cd`): pushed and deployed from the Web-links thread on the user's
"deploy", with Team 2854 on slot 1 (user knew and said deploy). After: `/health`
`64949cd`, idle, `eStopped:false`; 2854's DS reconnected and linked to `10.28.54.2`
within 5 s; robot traffic still flowing; no errors in the journal. From `br-slot1`,
`10.28.54.1` answers 302 and `10.28.54.2` answers 200, so both should show **Web**.
Not seen yet: the chip in a browser.

`c3d0436`: pushed master, tagged `mdns-socket-v0.3.0`, waited for its release
(both binaries), then `update.sh`. Deploy announcement posted (52 changes,
`64949cd` → `c3d0436`), service active, no errors in the journal. Includes other
threads' commits that were on local master (spare-robot links, team passwords,
queue TV view, Radio tab timeline, auto-connect). Not seen yet: Watch through
Caddy, stills, and the robot code line with a robot on.

`0c14994`: pushed master and ran `update.sh` 2026-11-20 7:36 PM PST (03:36Z
Nov 21). No crate change. Deploy announcement posted (6 changes, `c3d0436` →
`0c14994`), `/health` idle with `eStopped:false`, service active, no errors in
the journal, `/camera-feed` serves the scores page (200). Brings the main
display camera toggle and the livestream feed. Not seen yet: either one with a
real camera.

`9eefbed`: pushed by sha and deployed 2026-12-21 1:12 AM PST (09:12Z), asked for by
[Front Door Tablet Home Assistant App](t3-thread://v2/ab3781d7-a1dd-4bbb-b3e9-6331e19b7569/5ade186f-d665-4820-b2ae-3fa4c5884f9f).
The user's "1. yes" there named this push and deploy, and was read in that thread
before acting on it. Before: typecheck, 1586 tests and the frontend build passed on
that commit; phase idle, no team, no DS, no e-stop, no pending radio commit, no
bookings Dec 21–22. After: `/health` `9eefbed`, `eStopped:false`; served bundle
`9eefbed`; no errors in the journal; from the LAN `/line`, `/line?kiosk`, `/queue`
and `/test` answer 200 and `/overview` 404. Brings the `/line` match queue page and
removes `/overview`. Not seen
yet: `/line` in a browser or on the tablet, and a team joining.

`7ba9b79`: pushed by sha and deployed 2026-12-21 1:36 AM PST (09:36Z), from the same
thread, on the user's "yes" there at 1:33 AM PST (09:33Z), read before acting. Before:
typecheck, 1589 tests and the frontend build passed on that commit; field empty and
idle, no bookings. After: `/health` `7ba9b79`, `eStopped:false`; served bundle
`7ba9b79`; no errors in the journal; `/test` 200. Brings back picking a field port to
test, now on `/test`. `http://pfms.example/line` now answers 301 to
`https://pfms.tomsawyerlabs.com/line` (200): that's the Caddy change, ops `6d503f7f`,
not this deploy. Not seen yet: a field port test with a real robot.

`ecfb202`: pushed by sha and deployed 2026-12-22 2:24 PM PST (22:24Z), on the user's
"yes, you may push and deploy" in
[Patch the critical Vite dev-server hole across all repos](t3-thread://v2/ab3781d7-a1dd-4bbb-b3e9-6331e19b7569/mcp:launch:1725cb5171a3e019f8a92bad89ae7541cf570de2b9dee92ca9209ed793f78a95),
read there before acting. Brings Vite 6.4.6 (`6b202a2`) and the /test button-border
fixes (`195d328`, `a12da90`). Before, at 2:23 PM PST (22:23Z): local master unchanged
since the checks, field idle with no team, DS or stop, no bookings. After: `/health`
`ecfb202`, `eStopped:false`; the field server built with `vite v6.4.6`; `/`, `/test`, `/queue`
and `/line` answer 200; no journal warnings; deploy announcement posted (5 changes). In
Chrome, `/` and `/test` render normally and `/queue` shows its admin login, with no console
errors. Release
[build-20261222-1029-ecfb202](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/51185611265)
passed.

`a502e6f`: pushed by sha and deployed 2027-01-01 1:38 PM PST (21:38Z), on the user's
yes to both in
[Introduce pFMS to FIRST community](t3-thread://v2/ab3781d7-a1dd-4bbb-b3e9-6331e19b7569/8d193262-4d18-48d8-9dad-404a882aef35).
Before: typecheck, 1596 tests and the frontend build passed on that commit; field idle
and empty, no stop, no pending radio commit. After: `/health` `a502e6f`,
`eStopped:false`; served bundle `a502e6f`; no errors in the journal and no radio
reconfiguration; the main pages answer 200; deploy announcement posted (25 changes).
Brings signal, noise, bandwidth, and the field's round trip to recordings (`e2da3f3`),
and five display fixes. Release
[build-20270101-0216-a502e6f](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/53203427530)
passed. Not seen yet: a recording with a real robot's signal and bandwidth in it, and the
five fixes in a browser on the field server.

`53ffa8d`: pushed by sha and deployed 2027-01-01 5:34 PM PST (01:34Z Jan 2), on the
user's "push and deploy" in
[Per-team guest Wi-Fi VLAN passwords](t3-thread://v2/ab3781d7-a1dd-4bbb-b3e9-6331e19b7569/a8e96535-3522-42fd-8693-233500ce7294).
Before: typecheck, 1641 tests and the frontend build passed on that code; field idle and
empty, no stop, no team on any bridge. After: `/health` `53ffa8d`, `eStopped:false`;
served bundle `53ffa8d`; no errors in the journal and no radio reconfiguration; the main
pages answer 200; deploy announcement posted (5 changes). Brings team logins for every
robot (`94bf31d`), which are off here: `teamLoginRequired` isn't set, and none of the 39
teams with a password has its network lock on. Its release
[failed](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/53230102526)
at `bun test`: a new test started a real dnsmasq, which the runner doesn't have. The
field server was never affected. `23f44e6` fixed the test, pushed as `13159d4` on the user's yes there, and
[build-20270101-1738-13159d4](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/53266524634)
passed.
Not seen yet: a lock with a real robot.

`10932c8`: pushed and deployed 2027-01-02 1:42 AM PST (09:42Z), on the user's "yes push
and deploy" in the problems-in-ui thread. Before: 1711 tests, typecheck, and the demo
field passed; field idle, no stop, no bookings through 2027-01-02, and the admin file had
loaded at the last start. After: `/health` `10932c8`, `eStopped:false`; served bundle
`10932c8`; no errors in the journal; the admin file loaded; the public site answers 200;
deploy announcement posted (23 changes). Brings problems on the page with how to fix
them (`plans/problems-in-ui.md`), and a damaged admin passphrase file that locks the
admin pages. Without an admin login the field reports no problems. Its release
[failed](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/53279836239)
at `bun test`: one test left a failed save behind for another, which only shows when all
tests run in one process. `2391eda` fixed it, pushed as `ec6e303` on the user's yes there, and
[build-20270102-0145-ec6e303](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/53281830356)
passed.
Not seen yet: the list as an admin on the real field, or any real problem there.

`b900673`: pushed by sha and deployed 2027-01-02 2:47 AM PST (10:47Z), on the user's
"update the screenshots and deploy" in the team-number alignment thread. Kiosk mode
(`56c9528` to `165584a`) had landed on local master above it and was left out: that yes
wasn't about it. Before: 1717 tests, typecheck, and the demo field passed; field idle, no
stop, no team bridges. After: `/health` `b900673`, `eStopped:false`; served bundle
`b900673`; no errors in the journal and no radio reconfiguration; the main pages answer
200; deploy announcement posted (5 changes). Brings team numbers lined up in every list
(`3317789`) and retaken screenshots. Release
[build-20270102-0241-b900673](https://github.com/TomSawyerLabs/practice-field-management-system/actions/runs/53286617577)
passed. Not seen yet: the challenge leaderboard, the A-Stop pop-out, the reconfigure
notice, and pending radio changes with the new columns.

## On local master only

Check `git log origin/master..master`.

## Pending deploy

Nothing from the team passwords thread.

`/health` has `eStopped`: a forgotten e-stop blocks `update.sh` for 10 minutes and it
gives up; `./update.sh force` overrides it.

`bun run lint` in frontend fails (`--ext` rejected by this ESLint). Not a deploy gate.

## Open threads

The other threads manage their own work (user, 2026-10-30). This log only tracks
what's landed, and raises one only if it gates a deploy.

## Needs a day with teams

- **Team network lock (`94bf31d`):** never tried with a real robot. Needs the user's yes
  for that test; `plans/team-password-login.md` has the steps.
- **Radio columns in recordings (`e2da3f3`):** after the next robot drives, its
  `telemetry.csv` should have a row every 5 s or so with `signal_dbm`, `noise_dbm`, and
  `bandwidth_mbps` filled in. So far only seen with the demo field's fake radio.
- **`ip rule`:** numbers from 32765 down, no duplicates; a graceful reload with teams
  on logs `Restored route preference`. `ISSUES.md` holds the steps.
- **Second laptop (`d2be772`):** the narrowed block has never met real iptables. A
  blocked laptop should still deploy code and see cameras.
- **Guest laptops (`881391a`):** real laptops on a team with two robots.
- **Two robots:** the Network page for both stations, then a real SystemCore with a
  roboRIO. Tue Nov 3 has 5940 and guest 59402, the first chance.
- **Robot tester (`1f50d5a`):** `roboRIO mDNS` still passes with a real robot. Its
  query now leaves from `192.168.69.8`. A failure is a false alarm, never a wrong write.
- **E-stop warnings and `Robot link`:** seen on a real occurrence.
- **DS restart:** next time a team reports one, read the new lines.
- **`plans/field-verification-checklist.md`, checks 1–7.** Check 7 is the important
  one: it times an out-of-match e-stop, and shows whether a DS obeys UDP alone. If
  so, the cut can go. Tonight's journal may already hold a sample:
  `grep 'e-stop:'`.
- **Operator code:** set one on `/admin` → Access next time there's a match.
- **E-stop wait on a real DS:** the cut, the `Waiting for DS` Clear buttons and the
  `e-stop:` timing lines are live, and none has run on a real stop yet.
- **Enabled-through-a-stop warning:** never fed by real robot telemetry.
- **Stops restored after a restart:** a DS going back under field control rests on unit
  tests. So does the cut holding on real packets.
- **`/ws` guard from a team laptop:** on-site is proven from a staff address only.

## Decisions made

- **Field E-Stop clear stays open to anyone on site** (2026-10-30). Logged in
  `ISSUES.md` to revisit later.
- **An e-stop must act within 1 s, 250 ms at best** (2026-10-30).
- **Out of a match, an e-stop cuts the DS's UDP 1110 traffic until the DS is seen to
  stop, and can't be cleared before that** (2026-10-30). The user would prefer no cut
  at all if UDP packets alone stop the DS, so check 7 tests that. pFMS already sends
  them.
- **`28a988b` came over** as `9f483f8`.
- **`/ws` got its own thread,** which has landed its guard.
- **Merged worktrees and branches removed.** `pfms-test-timing/base` stayed for the
  flaky test thread.
- **The batch's merged worktrees removed** (user's yes, 2026-10-31). Their branches
  stayed, because the yes covered worktrees only. All eight are fully on master.
- **No reboot test for the field server's Caddy container** (2026-10-31). The user will wait
  for a power outage to prove it comes back. There's no bare-metal Caddy: the host's
  was retired by ops `e3e3a09`. After any outage, check pFMS answers through Caddy.
- **Setup-page restart idea dropped:** already solved by `edc128c` and `56185eb`.
- **This site has no host team,** so nobody needs to enter one.
- **Firmware uploads pin known releases** rather than hashing against the `checksum`,
  which is what the radio checks after decrypting, not a hash of the file. An unknown
  version can only be checked by the radio.

## Open questions for the user

None.

## Findings / gotchas

- **The proxy change is not waiting.** Older threads call `trusted_proxies_strict`
  staged. It's live: ops `01d9534`, verified 1:48 PM PDT (20:48Z) 2026-10-30.
- The Second Robot thread's "wrong-radio fix, owner unconfirmed" is resolved: `1f50d5a`.
- **The bookings calendar reads as empty** (2027-01-01): "All Field Events" returns no
  events at all through the connector, not even for early November 2026, when teams were
  booked. Until that's explained, an empty answer doesn't mean nobody is booked: check
  the field's live state, or the scheduler itself.
- `/health` on port 3000 returns nothing, which looks like a dead service. Use 9005.

- A worktree installed by pnpm has newer frontend TypeScript, and its frontend build
  fails on `NudgeSettings.tsx`. The field server installs from `bun.lock` and builds fine.
  Run a pre-deploy build in a `bun install` tree, not one of those.
- `curl` in Git Bash on this PC fails HTTPS with `(43) A libcurl function was given a
bad argument`, before any request. It says nothing about the server. Use
  `Invoke-WebRequest`, or `curl` on the field server.
- **A finished thread can start again at any moment.** On 2026-10-31 the "nothing
  running" check passed 13 s before the user messaged the `/ws` thread, which then
  committed from `issues-ws-internet-guard` while its removal was being prepared. Nothing
  was lost, because its work merged and its run ended, but re-check just before each
  removal, not once before the batch. Its idle session still held the folder, so
  `git worktree remove` emptied it, unregistered it and failed with `Permission denied`.
  That folder and `issues-station-test-port` are empty and harmless, and a further
  message to that thread will find no worktree.
- `git worktree remove` of a full `node_modules` takes minutes per tree on this PC.

## Things not to do

- Don't `git push origin master` while another thread is committing to it.
- Don't push before tagging a new addon version.
- Don't settle a running thread.
- Don't touch `frontend/public/tomsawyerlabs.svg` or `recordings/`.
- Don't touch the stale clone.

## Progress log

- [x] Plans, `ISSUES.md` and threads read (2026-10-30)
- [x] Sound commit traced
- [x] Next deploy's checks run
- [x] Finished threads settled
- [x] `67bb54e` pushed and deployed 5:17 PM PDT (00:17Z Oct 31), checked, release passed
- [x] `28a988b` brought over
- [x] `/ws` thread started
- [x] Merged worktrees and branches removed
- [x] Out-of-match e-stop within 1 s built, landed as `4c4b24a`
- [x] `4c4b24a` pushed and deployed 8:42 PM PDT (03:42Z Oct 31), checked, release passed
- [x] `c08e287` pushed and deployed 9:02 PM PDT (04:02Z Oct 31), checked, release passed
- [x] Next batch built and reviewed, on master at `8a2dd38`
- [x] `8a2dd38` pushed and deployed 1:09 PM PDT (20:09Z Oct 31), checked, release passed
- [x] `563e474` (teams get in line at a full field; idle robots released after
      5 min) pushed and deployed 5:03 PM PST (01:03Z Nov 5) 2026-11-04 from the
      idle-release thread at the user's request; service active, 114's two robots
      relinked within a second
