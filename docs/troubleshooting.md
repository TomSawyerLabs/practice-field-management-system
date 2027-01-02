# Investigating field incidents

Where to look when something went wrong on the field, and which sources to
trust. For what is wrong right now, open any page as an admin: pFMS lists its
own problems there, with how to fix each. This page is for what already
happened. Start with
[Investigating a match incident](match-system.md#investigating-a-match-incident)
for match questions; this page covers the rest. Paths are relative to the
service's working directory on the pFMS host.

## The journal is the weakest source

journald rate-limits pFMS. During a Driver Station telemetry flood it has
suppressed about 11,000 lines per 30 s, keeping only the ~14 s after each
`systemd-journald: Suppressed N messages` notice. A missing line proves
nothing. The type-22 TCP dumps (`ds:`, `robot:`, `brownout`) have shown
misparsed values, so don't rebuild state from them either.

Better sources:

- **`match-history.json`.** `startedAt` is stamped on entering auto. An entry
  is written only on the move to postMatch, so an abandoned match, or one
  every station left, never appears.
- **`recordings/<id>/telemetry.csv`.** Every match and practice recording has
  about 4 rows/s per robot, built from the robot's UDP 1150 replies
  (`src/robotPacketCapture.ts`). A gap of more than ~0.75 s between a robot's
  rows with a `battery_v` means the host saw no replies from it for that long.
  The rows with a `wifi` instead are the field radio's, about every 5 s:
  `signal_dbm`, `noise_dbm` and `bandwidth_mbps`. `battery_v`,
  `battery_min_v`, `brownout`, `enabled`, `estop` and `robot_comms` are the
  robot's own status; `rtt_ms` and `lost_packets` are usually empty, but
  `link_rtt_ms` and `link_loss_pct`, which pFMS times itself, aren't. This is
  the after-the-fact record of sub-second drops: for a "brief drop" report,
  list the gaps and brownout rows across the team's runs that day, then
  compare with the Wi-Fi controller's client history for the wireless leg.
  Recordings made before `6e290fb` put both robots of a two-robot team under
  the first station; tell them apart by battery voltage.
- **Packet captures on the host.** `tcpdump -i any udp port 1160` shows DS
  status to the FMS (silence: that DS isn't attached), and
  `tcpdump 'udp and dst port 1150'` shows whether a robot was enabled, in a
  match or not. See
  [Driver Station generations](network.md#driver-station-generations) for
  what each one can and can't show.

## A robot is e-stopped in the roboRIO

pFMS never sets the e-stop bit ([E-stop](network.md#driver-station-generations)),
so a latched robot was e-stopped by a Driver Station: its button, or the
Space bar even when the DS isn't focused. Only a reboot clears it. Before
naming a cause, find when the latch started in the run's `telemetry.csv`
(`estop` column) and read the journal's e-stop lines
([Robots e-stopped in the roboRIO](network.md#drive-sessions-belong-to-the-robot-not-the-slot)), not the time
of the nearest field E-Stop press.

## "The DS needed a restart"

With the DS left alone, a robot's roboRIO usually answers 30–70 s after the
robot is added to the field; configuring the radio alone takes about 30 s.
A team that restarts its DS in that window will report that the restart
fixed it. Line up the `Applying … pending Wi-Fi change(s)`, `Robot linked to
the field radio` and `Robot link …` lines before blaming the DS. A DS being
closed shows as its control packets and FMS status ending together, with no
Wi-Fi disconnect for the laptop.

## "The DS won't enable"

A robot seen enabling is not proof the DS's Enable button is showing: the
DS's `[ ] \` key combo enables even with the button hidden. Ask what the DS
shows and whether the team uses the combo, and check its version, before
concluding anything about DS lockout or calling one team's behaviour a DS
version difference.

## Dating events from Caddy's access log

Caddy's `ts` is when a request **finished**. For a WebSocket that is the close
time, so the start is `ts - duration`. The response `size` tells the public
page (tens of KB) from the internal `index.html` (about 1 KB).

An outside uptime check of the site only ever sees the public page, which
answers 200 whatever the LAN sees. Treat uptime monitoring as evidence that
LAN devices could reach pFMS only if it polls `/health/site`
([Caddy](setup.md#caddy)).

For "did the gateway reboot?" on a UniFi site: the Integration API has no
event log, and the legacy `stat/event` and `stat/alarm` endpoints return 404,
but `/proxy/network/api/s/default/stat/device/<mac>` still answers with an
API key and reports `uptime`.

## The wired display shows nothing

Start with the **Wired display** card on `/admin` under **Scoring &
integrations**. It says what pFMS sees, and its **Restart display** button
fixes most of what a restart can fix.

- **No display.** The computer sees nothing plugged in. Some TVs say they're
  gone when they're off or on another input. Otherwise it's the cable, or the
  wrong output: a computer with a graphics card often has a second set of
  outputs that does nothing. `grep . /sys/class/drm/card*-*/status` lists them.
- **Showing, but the TV is dark.** The scoreboard is on the computer's output.
  The TV is off, in standby, or on another input. pFMS can't see that.
- **Covered.** Someone switched to the computer's login prompt or desktop.
  Press **Restart display**, or Ctrl+Alt+F8 on the computer's keyboard.
- **Not showing.** The scoreboard didn't start, or can't reach pFMS. Press
  **Restart display** and give it a minute. If it stays like this, these
  commands on the pFMS computer show how far the browser and X (the program
  that draws the screen) got:

```bash
cat /run/pfms-kiosk/state             # how far it got
sudo journalctl -t pfms-kiosk -n 50   # what X and the browser said
```

Use `-t`, not `-u`: the session has a systemd unit of its own, so
`journalctl -u pfms-kiosk` leaves most of it out. X's own log is
`/var/lib/pfms-kiosk/.local/share/xorg/Xorg.8.log`. `Permission denied` or
`no screens found` there means the session didn't get the graphics device;
`loginctl list-sessions` should show `pfms-kiosk` on `seat0`. Don't install
`xserver-xorg-legacy` for it, which runs X as root.

**No sound from the TV.** Check the TV's volume, and that the display isn't
muted under **Displays** on `/admin`. Then look in the log above: its
`displays:` line ends with the sound device, and `null` means no HDMI output
says it has a TV with speakers on it.

## Scoreboard TVs drop the cast

A deploy is when people look at the TV, so drops get blamed on deploys. On
the low-memory TVs described in
[TVs that drop the cast](configuration.md#google-cast), Android kills
the Cast receiver on its own schedule instead, and the frontend's reconnect
and version reload work. Check the TV's own exit records, which persist
(logcat is a small ring buffer):

```bash
adb connect <tv>:5555
adb shell dumpsys activity exit-info com.google.android.apps.mediashell
```

Line their timestamps up with the `/ws/scores` session ends in Caddy's log
(start times as above). A high load average on such a TV is D-state driver
threads, not CPU.
