# Draft: Chief Delphi post introducing pFMS

> Suggested category: **Technical → Control System** (or General Forum). Tags: `fms`, `practice-field`, `open-source`.

---

**Title:** pFMS: an open-source FMS for shared practice fields

---

Hi CD!

For nearly two years we've been building and running **pFMS** (the Practice Field Management System) at Tom Sawyer Labs' practice field in East Palo Alto, California. Teams bring their robot exactly as it's set up at home, and everything just works. At least 29 teams have used it. It's open source (ISC), and we think it's ready for other fields to try:

**https://github.com/TomSawyerLabs/practice-field-management-system**

### Why another FMS?

[Cheesy Arena](https://github.com/Team254/cheesy-arena) (and [Cheesy Arena Lite](https://github.com/Team254/cheesy-arena-lite)), [Freezy Arena](https://github.com/Freezy-Arena/freezy-arena), and FIRST's [Offseason FMS](https://frc-events.firstinspires.org/OffSeasonEvent) are great at running events. [Freezy Ultralite](https://github.com/Freezy-Arena/freezy-arena-ultralite) sets up the radio and switch and leaves drivers in control, but doesn't run matches.

pFMS is for the rest of the year. On a busy day, up to a dozen teams come and go. Mostly they just want to drive. Sometimes a few want a real match, with nobody stuck in the scorekeeper's chair, and sometimes we run a full scrimmage.

### What it does

- **Your robot works just like it does at home.** Enter the SSID and WPA key it already uses, once, and the field serves that network. Laptops stay on the site's Wi-Fi, with internet. Driver Station, code deploys, `.local` names, NetworkTables, and dashboards all just work.
- **Free drive by default.** Up to six robots at once, each under its own Driver Station until its team joins a match. When the field is full, teams get in line from a QR code, and a TV shows who's next.
- **Self-serve matches and scrimmages.** Teams join Red or Blue and ready up, from 1v1 to 3v3, with official timing and field audio. For a scrimmage, pFMS makes a small schedule from the teams there that day, and one button sets up each match.
- **Several robots per team, all active at once.** Drive your comp bot and practice bot together, each from its own laptop, even a roboRIO and a SystemCore side by side.
- **E-stop, even in free drive.** Staff can stop any robot within a second. The field tells the Driver Station to stop, and holds back its control packets only as a backstop until it does. Cameras and telemetry keep flowing.

A team's page, with two of its robots on the field:

![Team 4438's page with a two-minute live timeline of its two robots](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/team.png)

The scoreboard on the field TV:

![Scoreboard in endgame, with every robot's battery along the top and a sketch where the field camera's live video goes](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/scoreboard.png)

_(Screenshots are from a demo field with simulated robots and made-up team numbers. [More here](https://github.com/TomSawyerLabs/practice-field-management-system/tree/master/docs/screenshots).)_

### Things that grew out of running it every week

- **Ready for 2027.** SystemCore and the new FIRST Driver Station work alongside the roboRIO and NI DS.
- **Any game.** Sensors, cameras, and ref tablets post scores to an HTTP API, and you set what each is worth. Each season is a swappable layer: REBUILT is built in, BIOCORE will follow after kickoff, and you can write your own.
- **Practice video.** Every free-drive enable becomes a clip, with the robot's telemetry, for the team to take home. Matches are recorded too, and each day becomes a timelapse.
- **Diagnostics.** Each team gets a live timeline of Wi-Fi, comms, battery, and radio signal. Field staff get a page of detected problems and what to try.
- **Optional passwords.** A team can lock its settings and robots to its own laptops. Stop buttons never need a login.

What field staff see when a robot has trouble:

![CSA page with two problems and what to try for each](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/csa.png)

A day on the field:

![Timelapse page: a sketch where the field camera's video goes, above a timeline of matches and robots](https://raw.githubusercontent.com/TomSawyerLabs/practice-field-management-system/master/docs/screenshots/timelapse.png)

### What you need

- A **Vivid-Hosting VH-113 or VH-109** field AP
- **Any managed switch with VLANs** (802.1Q); no Cisco L3 switch needed
- **A Linux box**, with root: a NUC, small server, or Pi 4/5
- One static route on your site router
- Optional: a spare 2.4 GHz Wi-Fi card (connects returning robots automatically), cameras, a speaker, and a Google Cast TV

pFMS is one program file with a setup wizard. Start with the [getting-started guide](https://github.com/TomSawyerLabs/practice-field-management-system/blob/master/docs/getting-started.md), or run it with `DRY_RUN=1` on any OS to try the UI without hardware.

### Limitations

- **It's for practice, not events.** No rankings, alliance selection, or playoffs. For an offseason event, use [Cheesy Arena](https://github.com/Team254/cheesy-arena) or [Freezy Arena](https://github.com/Freezy-Arena/freezy-arena).
- **Only the VH-113 and VH-109 radios, for now.** Every Wi-Fi change takes all robots offline for about 30 s. pFMS waits until no robot is enabled, but you'll notice it on a busy day.
- **Neither VH [firmware](https://frc-radio.vivid-hosting.net/access-points/fms-ap-firmware-releases) is a clean fit.** `OFFSEASON` has simpler, more capable routing, but its firewalls stop most teams from uploading code. So we recommend `PRACTICE`, and pFMS uses NAT to work around its built-in DHCP.

### What we'd love from you

- **Run a shared field?** Try it and tell us what's missing. We want to make it easy for a second field to adopt.
- **Want a different field radio supported?** Tell us which one. We'd love to add it.
- **Want to help?** Bug reports, ideas, and PRs are welcome on [GitHub](https://github.com/TomSawyerLabs/practice-field-management-system/issues). Ask about the network setup or the DS protocol right here.

Thanks to the [Cheesy Arena](https://github.com/Team254/cheesy-arena) folks and the [FRCture](https://frcture.readthedocs.io/) docs. Both made this a lot easier.

Cameron Tacklind · Tom Sawyer Labs
