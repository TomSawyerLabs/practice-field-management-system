# Draft: Chief Delphi post introducing pFMS

> Suggested category: **Technical → Control System** (or General Forum). Tags: `fms`, `practice-field`, `open-source`. Fill in or delete everything in `[brackets]` before posting.

---

**Title:** pFMS: an open-source FMS for shared practice fields (self-serve matches, free drive the rest of the time)

---

Hi CD!

For the last [nearly two years] we've been building and running **pFMS** (the Practice Field Management System) at [Tom Sawyer Labs' practice field in LOCATION]. Teams bring their robot exactly as it's set up at home, drive freely by default, and run their own matches whenever they want. [N] teams have used it. It's open source (ISC), and we think it's ready for other fields to try:

**https://github.com/TomSawyerLabs/practice-field-management-system**

### The problem it solves

[Cheesy Arena](https://github.com/Team254/cheesy-arena) (and [Cheesy Arena Lite](https://github.com/Team254/cheesy-arena-lite)), [Freezy Arena](https://github.com/Freezy-Arena/freezy-arena), and FIRST's [Offseason FMS](https://frc-events.firstinspires.org/OffSeasonEvent) are great at running an _event_: a schedule, a scorekeeper, every Driver Station under field control. [Freezy Ultralite](https://github.com/Freezy-Arena/freezy-arena-ultralite) goes the other way: it sets up the radio and switch and leaves the drivers in control, but doesn't run matches.

A shared practice field is different. On a typical [Saturday] we'll have several teams coming and going all day. Most of the time each one just wants to drive its own robot, with its own Driver Station, without fighting over Wi-Fi. Every so often a few of them want to run a real match against each other, with nobody volunteering to sit in a scorekeeper's chair. And sometimes we want a full scrimmage: a mini schedule for the teams who showed up, matches set up one after another, and the field going straight back to free drive afterwards.

pFMS is built for that:

- **Bring your robot exactly as it's set up at home. Everything just works.** No radio reprogramming and no kiosk. Type in the SSID and WPA key your robot already uses (once; pFMS remembers it) and the field AP serves that network. On your next visit, just turn the robot on: with a spare Wi-Fi card in the host, pFMS hears the robot radio's own 2.4 GHz network, checks the key, and puts the robot on the field by itself. Laptops stay on the site's ordinary Wi-Fi, with internet, and everything they do at home works unchanged: Driver Station by team number, code deploys, `roboRIO-TEAM-FRC.local`, `limelight-*.local`, and other mDNS names, NetworkTables, dashboards, and device web pages.
- **Free drive by default.** Your robot gets one of the field's six Wi-Fi slots (we call them stations), and your DS keeps its own Enable/Disable. The FMS only takes over a station when the team **joins a match**. Leave the match and you're back in free drive within seconds.
- **Self-service matches and scrimmages.** Teams join Red or Blue from their team page and ready up, and field staff (ref, scorekeeper, and safety) ready up from their phones. Hold-to-start, official match timing, field audio, and E-stop/A-stop all work for 1v1, 2v2, and 3v3. For a scrimmage, pFMS generates a schedule from the teams there that day (everyone plays the same number of matches, never back to back when the numbers allow), or you can paste one in. One button then sets up the next match: the robots' Wi-Fi, the match, and every team joined to its alliance. Teams can still queue for pickup matches in between.
- **A line for busy days.** When all six stations are taken, teams can get in line from their team page or a QR code by the door, and a TV can show who's playing, on deck, and next. A robot that's been off the Wi-Fi for 5 minutes gives up its slot to the team waiting.
- **E-stop works outside matches too.** Robots in free drive can still be stopped from any staff page, and the robot stops within a second. The field takes the DS under control, the same way a real field does. A DS in free drive may not be talking to the field at that moment, so until it takes the stop, the host briefly holds back that DS's control packets. Nothing else is touched: cameras, NetworkTables, and telemetry keep flowing. An E-stop survives a pFMS restart, and it can't be cleared while a Driver Station is still telling the robot to drive.
- **Multiple robots per team, all active at once.** Bring your comp bot and your practice bot and drive both together, each from its own laptop, even a roboRIO and a SystemCore side by side. Each laptop's DS link, routing, `.local` names (Limelights, roboRIO), and E-stop reach only the robot it drives. One tap on the team page picks which robot that is. A spare set up on a 99xx number works too, and links to its real team.

A team's own page, with two of its robots on the field (12345 and its practice bot):

![Team 12345's page with a two-minute live timeline of its two robots](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/team.png)

The scoreboard on the field TV, with live video:

![Scoreboard in endgame, with every robot's battery along the top and a sketch where the field camera's live video goes](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/scoreboard.png)

_(The screenshots in this post are from a demo field, with simulated robots, made-up team numbers, and a sketch where your field camera would be. There are [more screenshots](https://github.com/TomSawyerLabs/practice-field-management-system/tree/master/docs/screenshots) in the repo.)_

### Hardware (deliberately boring)

- A **Vivid-Hosting VH-113 or VH-109** field AP running the [`PRACTICE` (recommended) or `OFFSEASON` firmware](https://frc-radio.vivid-hosting.net/access-points/fms-ap-firmware-releases)
- **Any 802.1Q-capable managed switch.** The Linux host does the routing, so you don't need a Cisco L3 switch
- **A Linux box** with a NIC that can carry a VLAN trunk (NUC, small server, or Pi 4/5)
- Optional: a spare 2.4 GHz Wi-Fi card in that box, for connecting robots automatically
- Optional: network cameras for practice video and the timelapse, a speaker for field audio, and a Google Cast TV for the scoreboard
- One static route on your site router (`10.0.0.0/8` → the pFMS host)

pFMS ships as **one program file** for Linux (x64 or arm64), with its web interface built in: teams and staff use it from any browser on the site network. It updates itself from the admin page, rolling back on its own if a new version doesn't start. Download it, start it, open `/setup`, and a wizard checks each step as you go: packages, trunk NIC, radio reachable, team VLANs, test sound, scoreboard cast. If you'd rather read than click, there's also a [linear getting-started guide](https://github.com/TomSawyerLabs/practice-field-management-system/blob/master/docs/getting-started.md). `DRY_RUN=1` runs the whole UI on any OS without a radio if you just want to poke at it.

### Things that grew out of running it every week

- **Ready for 2027: SystemCore and the new FIRST Driver Station** work alongside the roboRIO and NI DS, with the same battery voltage, link quality, enabled/mode, and E-stop warnings. (We learned a few protocol surprises the hard way and are happy to share notes with anyone writing their own FMS.)
- **Practice video for every team.** Every enable outside a match becomes a clip, with a little time either side, the points scored, and the robot's telemetry. Teams get a per-day link (and a zip) to take home. Matches are recorded too, ready to download right after they end. Each day also becomes a **field timelapse**, with a timeline of robots, enables, and matches underneath.
- **Game-agnostic scoring.** Goal sensors, cameras, ESP32s, and ref tablets post events to an HTTP API. You configure what each one is worth: point values, auto-only bonuses, fouls that go to the other alliance, and de-duplication when two sensors watch the same goal. Devices report how long ago a score happened, so a slow vision pipeline still lands in the right period. A new game is a new game file, not new code. Scores show on a **TV scoreboard** you cast to the field TV, with optional live video.
- **Swappable games.** Each season's rules live in one game layer: the timing, which goal is live when (REBUILT's hub shifts, for example), the game data sent to the robots, and starter scoring elements. REBUILT (2026) is the default, a plain generic match ships alongside, and you switch on `/admin`. BIOCORE will get its own layer after kickoff. Your own game is a short JSON file, or a JS/TS plugin for rules JSON can't express, so off-season events and made-up games run without forking pFMS.
- **Diagnostics for teams and CSAs.** Each team's page has one live timeline of Wi-Fi, comms, robot state, battery, and radio signal, so you can see what happened first. It flags dropouts and brownouts, and if your robot is E-stopped until power cycled, it says which Driver Station sent the E-stop. For staff, `/csa` lists only the problems it has detected and what to try. There's also a plug-in **robot network tester** and a watch for competing 6 GHz APs.
- **Logins only where you want them.** A team can set a password to keep its settings to its own devices, and lock its robots so only its own laptops can reach them. Staff can lock the operator pages with a code, or a QR code from a logged-in phone. Stop buttons never need a login.
- **Smaller things:** robot camera streams on the scoreboard TVs or in OBS, speed challenges and relay races with a leaderboard for outreach days, and a support widget bridged to Slack so teams can ask for help from any page.

What field staff see when a robot has trouble:

![CSA page with two problems and what to try for each](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/csa.png)

A day on the field, with every match and every team's driving underneath:

![Timelapse page: a sketch where the field camera's video goes, above a timeline of matches and robots](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/timelapse.png)

### Limitations

- **It's for practice fields, not events.** The schedule is for a casual scrimmage. There are no qualification rankings, alliance selection, or playoffs. For a full offseason event, [Cheesy Arena](https://github.com/Team254/cheesy-arena) and [Freezy Arena](https://github.com/Freezy-Arena/freezy-arena) are still the right tools. pFMS is for the rest of the year.
- **Linux host only**, and it needs root to manage the networking. (The UI runs anywhere in dry-run mode.)
- **Only the VH-113/VH-109 field radio for now**, with the six stations on VLANs 10–60. That radio's firmware is the biggest source of friction:
  - Every Wi-Fi change reconfigures the whole radio. That means about 30 s with **every** robot's Wi-Fi down, even when only one team is joining or leaving. Robots that turn on together share one change, and pFMS waits until no robot is enabled and no match is set up, but on a busy day you'll still notice it.
  - Neither firmware image is a clean fit. `OFFSEASON` is actually the better match for pFMS: pFMS hands out the robots' addresses itself, so routing is simple and does more. But its firewalls stop most teams from uploading code, and that's the bigger problem. So we recommend `PRACTICE`. Its own DHCP means pFMS has to NAT laptop ↔ robot traffic to make it behave like an ordinary network.

  We'd be very happy to support other field APs (see below).

### What we'd love from you

- **Other shared or multi-team fields**: give it a try. We'd like to make it easy for a second field to adopt it (per-field branding and layout config are on the roadmap), and real feedback from another site is the fastest way there.
- **Other field radios**: if you'd like pFMS to drive an AP other than a VH-109/VH-113, tell us which one. We'd love to add it.
- **Bug reports, ideas, and PRs** are welcome on [GitHub issues](https://github.com/TomSawyerLabs/practice-field-management-system/issues).
- Questions about the network setup, VLANs, or the DS protocol: ask away here.

Thanks to the [Cheesy Arena](https://github.com/Team254/cheesy-arena) folks and the [FRCture](https://frcture.readthedocs.io/) docs. Both made this a lot easier.

[Name] · [Team / Tom Sawyer Labs]
