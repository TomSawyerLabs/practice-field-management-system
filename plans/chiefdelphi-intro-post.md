# Chief Delphi: survey of FMS software + pFMS introduction post

## Goal

1. Survey Chief Delphi for other FMS / practice-field software and the
   threads where people struggle to run one, so pFMS can be positioned
   honestly against what already exists.
2. Draft a post introducing pFMS to the FIRST community.

The draft itself is in
[`chiefdelphi-intro-post-draft.md`](chiefdelphi-intro-post-draft.md).
Nothing has been posted; posting is the user's call.

## Environment / context

- Repo is public: `github.com/TomSawyerLabs/practice-field-management-system`
  (ISC licence).
- First commit 2025-03-25; ~830 commits as of 2026-10-12.
- Best forum category is probably **Technical → Control System** or
  **General Forum**, tagged `fms`. The `fms` tag page
  (`chiefdelphi.com/tag/fms`) is where the comparable threads live.

## Findings: what already exists (as of 2026-10-12)

| Project                                                        | What it is                                                                                                                                                        | Relevance to pFMS                                                                                                                                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Cheesy Arena** (Team 254, Go)                                | Full event FMS: scheduling, scoring, audience display, PLC, switch + AP config. The default answer on CD.                                                         | Built for events with a scorekeeper. DSes are under FMS control whenever connected. Wants a Cisco L3 switch it can configure; Linksys/OpenMesh support dropped Feb 2025. |
| **Cheesy Arena Lite**                                          | Slimmed CA for practice/offseason; people run it on a Pi 5 with VH-109→VH-113 practice firmware and a TL-SG108E. Talk of merging back into CA.                    | Closest existing comparison for a practice field. Still match-centric.                                                                                                   |
| **Freezy Arena** (Corey Applegate, fork of CA)                 | Moved to its own GitHub org Feb 2026. Adds e-stop/a-stop on scoring pages, hub-light ESP32 API, week-0 branches.                                                  | Event-focused.                                                                                                                                                           |
| **Freezy Ultralite** (Python, Windows)                         | Configures VH-113 (practice firmware only) and Cisco 3500–9300 switches, WPA keys, a schedule and a match timer. **Does not control DSes.** "Under construction". | The only other tool aimed at "keep drivers in control". No routing, matches or video.                                                                                    |
| **Rootbeer PLC** (FRC 2481)                                    | ~$7k Automation Direct PLC replacing CA's ~$17k Allen-Bradley PLC.                                                                                                | Hardware for CA. Not competition for pFMS.                                                                                                                               |
| **Offseason FMS** (FIRST, ex-FMS Lite)                         | Official.                                                                                                                                                         | Windows, event-oriented. Its timers drift.                                                                                                                               |
| Older/dead: OpenFMS, O!FMS, Team 537 fms, Java-FRC-FMS         | Proofs of concept from 2013–2018.                                                                                                                                 | Historical.                                                                                                                                                              |
| Team 9611 (2024)                                               | Wanted to write its own multi-robot FMS and asked about the protocol. Pointed at CA's `driver_station_connection.go` and FRCture.                                 | Shows demand; pFMS's 2027 DS notes could help people like this.                                                                                                          |
| Rebuilt Match Timer, DS practice mode, OBS FMS-synced overlays | Timing-only tools.                                                                                                                                                | Show how many teams settle for "enable on three".                                                                                                                        |

### Recurring pain points on CD (pFMS answers several of these)

- **Switch hell.** People buy an HP 1920 or TL-SG108E and then learn that CA
  needs L3 routing on a Cisco 3560 "S" variant (`/t/fms-help/507156`).
  pFMS does the routing on the Linux host, so any 802.1Q switch works.
- **Radio confusion.** It's unclear whether to run PRACTICE or OFFSEASON AP
  firmware, the VH-109→VH-113 conversion is a puzzle, and Linksys/OpenMesh
  support was dropped. pFMS supports both and recommends PRACTICE, because
  OFFSEASON's firewalls stop most teams uploading code. (PRACTICE's own DHCP
  is a cost, not the reason. pFMS has to reverse-NAT around it.)
- **Safety under FMS control.** Ryan_Blue points out that under full FMS
  control a DS can't be disabled locally, so "your software is solely
  responsible" (`/t/information-about-the-fms-protocol/470616`). pFMS only
  takes control of stations that joined a match, and its e-stop also works
  outside matches by dropping UDP 1110.
- **Shared fields have no software story.** Shared fields exist (Piedmont,
  Oakland, Richmond, East Palo Alto, Iowa: `/t/.../519911`), but no thread
  describes self-service software for one. That gap is exactly where pFMS
  sits.
- **6 GHz congestion / packet loss** at a field with 12–20 neighbouring
  networks (`/t/.../507791`). pFMS has a 6 GHz competing-AP watch.
- **Match-start process debate** (`/t/a-new-match-start-process/507748`):
  dual confirmation and staff ready-ups. pFMS already has field-staff ready
  checks and hold-to-start, a useful talking point.

## Decisions already made (don't re-ask)

- **Both AP firmwares are supported; PRACTICE is recommended** (user,
  2026-10-12, correcting an earlier "required"). OFFSEASON's firewalls stop
  most teams uploading code. Don't say the reason is that PRACTICE does
  DHCP: its DHCP is a headache that pFMS works around with reverse NAT.
  The repo docs were fixed in `5a13573`.
- **Link every FMS the post names** (user, 2026-10-12).
- **Lead with "bring your robot as it is at home, everything just works"**
  (user, 2026-10-12): no radio reprogramming, the field serves the robot's
  own SSID/key, and mDNS, deploys and the DS all work unchanged.
- **Invite support for radios beyond the VH-109/VH-113** (user,
  2026-10-12), given their firmware limits.
- **The FMS comparison may stay in this public repo** (user, 2026-12-29).
- **Tone: pFMS complements Cheesy Arena** (user, 2026-12-29).
- **Ask for both other fields and contributors** (user, 2026-12-29).
- **Promise a BIOCORE game layer after kickoff** (user, 2026-12-29).
- **The draft is not hard-wrapped**: Discourse turns single newlines into
  line breaks.
- **The screenshots come from a demo field with fake robots** (user,
  2026-12-31: "we should have screenshots of the app and it's various
  pages/features. make fake robot(s) if you need"). They show made-up team
  numbers and no real field, so they never needed the field's permission.

## Progress log

- [x] Searched CD (tag `fms`, Cheesy Arena/Lite, Freezy, practice-field
      threads) and fetched the key threads.
- [x] Drafted the post (`plans/chiefdelphi-intro-post-draft.md`).
- [x] 2026-11-07: draft refreshed with the features added since 2026-10-13
      (`298daf7`), and the e-stop bullet brought in line with `4c4b24a`.
      Draft is open in plan-presenter session `s-1d33cba1cd4d`.
- [x] 2026-11-07: per the user's review comment, launched a separate thread
      (branch `feat/game-layers`, plan `plans/game-layers.md` there) to make
      each season a swappable game layer and support custom games. When it
      lands, update the draft's "hub shifts are the one game-specific rule"
      wording; that thread will propose the new text.
- [x] 2026-11-08: game layers merged to local master (`b9a3f1c`). Applied
      the user-approved wording: scoring bullet ends "a new game file, not
      new code", plus a new "Swappable games" bullet.
- [x] 2026-12-29: draft refreshed for everything since November
      (auto-connect, `/line` and the queue TV, team passwords, 99xx spares,
      the live timeline, robot cameras), made to survive the 2027 kickoff
      (January 9, BIOCORE), and tightened after a Gemini 4 Neon review.
- [x] 2026-12-31: demo field built (`scripts/demo-field/`, "Demo Field" in
      `docs/internals.md`) and the pages photographed into
      `docs/screenshots/`; the draft's two screenshot placeholders are filled.
- [x] Location, team count, time running, and name filled in (see "Where the
      draft's facts come from").
- [x] User's last read of the draft: yes, 2027-01-01, with no changes.
- [x] 2027-01-01: shortened (user: "All feels a little wordy. Can you get neon
      to help streamline?"). About 1,860 words down to 830, with every link and
      picture kept. Gemini 4 Neon reviewed it. Taken: merged bullets, the
      spare-Wi-Fi-card condition on automatic connecting, "swappable layer",
      clips only for free drive, and optional passwords. Not taken: its
      telegram-style wording, and the custom-game file formats. The long
      version is in `e591a96`.
- [x] User read the short version twice (2027-01-01); every comment is in. Gone,
      don't add back: the "for practice, not events" limitation, "Stop buttons
      never need a login", and a Bay Area invitation (tried, "doesn't work").
      "Ready for other fields to try" is now "other fields might like to use it too".
      The hardware list says "a TV for the scoreboard", not "a Google Cast TV": any
      TV that opens a web page will do.
- [ ] User posts it. Asked 2027-01-01, the answer was no: don't ask again, they
      decide when.

## Findings: the demo field (2026-12-31)

- Fixed from the pictures: three five-digit teams were cut off on `/line` on
  a phone, the time ran into the next column on `/logs`, `/csa`'s problem
  count drew its icon in the chip's own color, and `/network` described a
  SystemCore as a roboRIO.
- Two problems logged in `ISSUES.md`: `/csa` tells staff to release one of a
  team's two robots, and a Driver Station already running when its robot
  comes up isn't NATed.
- A roboRIO must reply to the DS from a port of its own, not 1110. With both
  robots of one team replying from 1110, their flows collide in conntrack and
  their telemetry swaps. That was the fake robot's mistake, not pFMS's.
- User, 2026-12-31: the first camera video looked like a render of real robot
  poses, which pFMS doesn't have. It is now a hand-drawn sketch that says
  "your field camera here", with no team numbers on the robots. Keep it that
  way.
- `/test` has nothing to show there: it needs `TEST_INTERFACE`.
- Every number in a picture must belong to no team, typos included, and look
  like a real one (user, 2026-12-31: "team numbers are rarely 5 digits and if
  they are, start with 1. find non-existent/defunct team numbers"). The ones in
  use have never been an FRC team: absent from The Blue Alliance, Statbotics,
  and FIRST's list for 2026 and 2027. `scripts/demo-field/teams.ts` has them.
- The demo robots replay real batteries (user, 2027-01-01: "literally use those
  raw recordings. rename them to fake teams. if you need to make up
  enable/disable data to match the battery voltage, that's fine").
  `scripts/demo-field/traces.json` has a practice for each robot, and a match for the six that play one,
  with every reading as recorded and no team or date. In practice the laptops
  enable when the real drivers did; in a match the field does, and real matches
  have the same 20 s, 3 s, and 140 s. Only the SystemCore robot's practice
  enables are made up. Before, they were smooth 2.4 V waves, 25 s on and 10 s
  off, where real drives dip about 5 V in quick spikes.
- Reading `telemetry.csv`: an empty `enabled` cell means "not reported", not
  disabled; before November `brownout` is often true at healthy voltages; and
  one recording has a team's two robots mixed on one station.
- The demo robots' round trips are real too (user, 2027-01-01: "sure"), in
  `scripts/demo-field/roundTrips.json`. Field to robot: a minute for each
  robot, 3,000 control packets, from the 2026-11-03 packet captures (usually
  1.5 ms, spikes to 65 ms). Laptop to robot (usually 9-23 ms) is only sent
  in a match; four of the five come from the same recording as that robot's
  match battery. pFMS loses most of those readings in the demo, and likely at
  the real field, so the line stays mostly empty: see `ISSUES.md`.
- Checked in the demo's match recording (2027-01-01): each robot gets a radio
  row every 5.0 s and a field round trip with a median of 1.6-1.8 ms.
- The team page's Equipment dot came out amber in two runs. The committed demo
  did the same side by side, so it wasn't the new data: name lookups there
  sometimes fail (`ISSUES.md`). The scene now reruns the checks until they pass.
- Signal, noise, and bandwidth in the demo are still made up, because pFMS kept
  no history of them: the journal has one signal reading each time a robot
  links (582, mostly -52 to -46 dBm), and the timeline lives in memory for ten
  minutes. They no longer wave: the demo radio looks every 5 s like the real
  one, the signal moves only while the robot drives, and bandwidth follows the
  driving. Recordings keep all three since `e2da3f3` (user, 2027-01-01: "yes"),
  live on the field since 1:38 PM PST (21:38Z) 2027-01-01, so a recording made
  after that can replace them.
- The post's images load from `raw.githubusercontent.com`. Pushed 2026-12-31
  (`ea5f61f`) and 2027-01-01 (`7e97591`, then `a502e6f` with the retaken team
  page), each with the user's yes; all four load. A picture retaken after that shows only after another push.

## Open questions for the user

None about the draft's facts. The user OK'd publishing the field's details on
2026-12-31, with the number of teams that have _used_ the system over its
lifetime, from the logs.

## Where the draft's facts come from (2026-12-31)

- **At least 29 teams.** 27 had a robot linked to the field radio
  (`usage-data.json` on the field server, which starts 2026-07-16). Two more
  used it in spring 2026: both are in `saved-teams.json` (starts 2026-03-25),
  one also said so in Slack, and the other set up its robot on two different
  days. Left out: 99xx spare robots, and saved numbers that never linked
  (tests and a typo). Nothing recorded teams before March 2026, hence "at
  least". Don't list the teams in this public repo.
- **Nearly two years.** First commit 2025-03-25; first version at the field
  in April 2025.
- **Up to a dozen teams on a busy day.** The most in one day is 12.
- **East Palo Alto.** City only, not the address.

## Things not to do

- Don't post to Chief Delphi on the user's behalf. It's outward-facing and
  permanent.
- Don't overclaim hardware support. Docs say VH-113/VH-109 only, Linux host
  only, and the station↔VLAN map is fixed at 10–60.
