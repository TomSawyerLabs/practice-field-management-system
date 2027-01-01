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
  numbers and no real field, so they don't wait on the permission below.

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
- [ ] User fills the placeholders (location, team count, name) and reviews
      the tone.
- [ ] User posts it (or asks for revisions).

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
- Every number in a picture must be made up, typos included. The robot with a
  wrong hostname first used 1732, a real team (caught by the Gemini 4 Neon
  review); it is now 17230.
- The post's images load from `raw.githubusercontent.com`. Pushed 2026-12-31
  (`ea5f61f`, user's yes); all four load.

## Open questions for the user

1. **Permission**: the user is asking whether it's OK to publish the field's
   details (2026-12-29). Location, team count, and name wait on that answer.
   Don't fill them in before then.

## Things not to do

- Don't post to Chief Delphi on the user's behalf. It's outward-facing and
  permanent.
- Don't overclaim hardware support. Docs say VH-113/VH-109 only, Linux host
  only, and the station↔VLAN map is fixed at 10–60.
