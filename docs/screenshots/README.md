# Screenshots

pFMS running a demo field: the robots and Driver Stations are simulated, the team numbers are made up, and a sketch stands in for the field camera. To take the pictures again, run `scripts/demo-field/run.sh` (see [Demo Field](../internals.md#demo-field)).

## For teams

**Team page** (`/<team>`): a live timeline of Wi-Fi, comms, robot state, battery, signal, and bandwidth. Here a team has two robots on the field, 12345 and its practice bot.

![Team 12345's page with a two-minute live timeline of its two robots](team.png)

**Equipment checks**: what would fail at an event, and how to fix it.

![Equipment checks listing an old radio firmware and a wrong roboRIO team number](team-equipment.png)

**On a phone**: the team page, and the line for the next match (`/line`).

<img src="team-phone.png" width="300" alt="Team page on a phone"> <img src="line-phone.png" width="300" alt="The match queue on a phone, with the team second in line">

**Tablet by the door** (`/line?kiosk`): see your place in line, or join it.

![Match queue on a tablet, with a number pad for joining the line](line-kiosk.png)

## Matches

**Scoreboard** (`/scores`) on the field's TV, in endgame, with the field camera.

![Scoreboard at 147 to 132 with 21 seconds left, every robot's battery along the top, and a sketch where the field camera's live video goes](scoreboard.png)

**Match queue on the TV** (`/scores?view=queue`).

![Match queue with the match on deck, the next five, and three teams in line](queue-tv.png)

**Match control** (`/match`) during the ready check.

![Match control with four of six teams and one of three field staff ready](match.png)

**Schedule and line** (`/queue`) for field staff.

![Queue page with the next match, the line, and the schedule](queue.png)

**Field staff on a phone** (`/staff`).

<img src="staff-phone.png" width="300" alt="Head Referee page with E-stop and Ready Up buttons">

**Match summary**, from the QR code on the scoreboard: scores and the match video.

![Match summary with the scoring breakdown, a graph of the score, and a sketch where the match video goes](match-summary.png)

## Running the field

**CSA page** (`/csa`): what's wrong on the field right now, and what to try.

![CSA page with two problems, each with something to try](csa.png)

**Network** (`/network`): every device on every robot.

![Network page listing each robot's radio, controller, camera, and Driver Station](network.png)

**Field timelapse** (`/timelapse`): the whole day, with matches and every team's driving below.

![Timelapse page: a sketch where the field camera's video goes, above a timeline of matches and robots](timelapse.png)

**Usage** (`/usage`): who has used the field, and for how long.

![Usage page with hours by team and by day](usage.png)

**Games** (`/admin`): switch games, or upload your own.

![Admin page with the REBUILT and generic games](admin-games.png)
