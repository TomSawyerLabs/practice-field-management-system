# Robot Network Tester

The robot network tester (`/test`) is a CSA diagnostic tool for verifying individual robot network configurations. It runs on a dedicated network interface, detects connected radios and roboRIOs, and checks their configuration against FRC requirements. It can also program radios and update firmware.

## Setup

Set the `TEST_INTERFACE` environment variable to a dedicated network interface:

```sh
TEST_INTERFACE=eth1       # Dedicated NIC (USB Ethernet adapter, etc.)
TEST_INTERFACE=eno1.10    # VLAN sub-interface on the trunk
```

The interface should **not** be managed by NetworkManager or have any existing IP configuration — the tester manages it entirely.

### Dedicated NIC vs VLAN

- **Dedicated NIC** — a separate physical port. Plug the robot's radio directly into it via Ethernet cable. The tester monitors carrier state to detect when a robot is plugged in/unplugged.
- **VLAN sub-interface** — useful when the robot is connected through the field AP. The VLAN ID must match the station (10 = slot 1 … 60 = slot 6). Link detection is skipped (VLAN link state mirrors the parent and is meaningless), so the tester treats the link as always up and relies on DHCP timeouts and device reachability to detect connections. To create one on the trunk — e.g. for a robot on slot 1 (VLAN 10):

  ```sh
  ip link add link eno1 name eno1.10 type vlan id 10
  ip link set eno1.10 up
  ```

  Then set `TEST_INTERFACE=eno1.10`.

### Traffic stays on the tester's interface

Everything the tester sends is pinned to its interface: the checks, the factory probe, radio configuration, firmware updates and the passphrase check. The HTTP goes through `curl --interface`, and the mDNS and SystemCore queries through the `mdns-socket` addon. Plain requests would follow the routing table instead, and `dhcpcd` installs its route at metric 1000 plus the interface index, which loses to a station bridge's metric 0. So with a team on a station and on the tester, an unpinned request reaches the robot on the field, and a configure or firmware update would write to a radio the team may be driving. Pinning also lets two test sessions run at once, each reaching its own radio at `192.168.69.1`.

`curl` is therefore needed for the tester, and without it every check fails. A port that disappears mid-operation gives "Network interface … is not available" rather than reaching anything else.

The replies have to get through too, so the interface can't use strict reverse-path filtering (`rp_filter=1`), which drops a reply whose source the routing table would send elsewhere. A pinned request then times out; it doesn't reach the wrong robot. Loose (`2`), the usual default, is fine.

## State Machine

The tester progresses through these phases:

```
disabled ─► link_down ─► link_up ─► dhcp_requesting ─► ready ─► checking ─► complete
                ▲            │                              │         │          │
                └────────────┘ (cable unplugged)            │         └──────────┘
                                                            │         (re-check every 1.5s)
                                                            │
                                                    (VLAN: all devices
                                                     unreachable → reset
                                                     to dhcp_requesting)
```

| Phase             | Description                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `disabled`        | `TEST_INTERFACE` not set                                                                                  |
| `link_down`       | Polling carrier state at 5 Hz, waiting for a cable                                                        |
| `link_up`         | Cable detected. Adds `192.168.69.8/24` secondary IP for factory radio detection, starts DHCP              |
| `dhcp_requesting` | Running `dhcpcd --oneshot` to obtain a lease. Retries until it gets one. Rejects link-local (169.254.x.x) |
| `ready`           | DHCP lease obtained. Team number derived from IP (`10.TE.AM.x` → team TE×100+AM)                          |
| `checking`        | Running diagnostic checks against the radio and roboRIO                                                   |
| `complete`        | Checks finished. Re-checks every 1.5 seconds while clients are connected                                  |

Each `dhcpcd` attempt gets 15 seconds, enough for a fresh lease (about 7 seconds, most of it probing that the address is free). If nothing answers, the tester stops that `dhcpcd` and starts another 5 seconds later, so with no robot plugged in `dhcpcd` comes and goes rather than staying up, and a newly connected robot is found within about 25 seconds. A factory-default radio appearing at 192.168.69.1 skips the wait between attempts. `dhcpcd`'s own `--timeout` is not used, because it does nothing under `--nobackground`.

`dhcpcd` runs with `--reboot 2`, so a saved lease gets 2 seconds before a fresh discover, which is all a radio that changed subnet can cost. It can't be 0 or 1: on `dhcpcd` 10.0.x the same value is how long a server gets to answer a REQUEST, so 0 fails every offer, at thousands of log lines a second, and 1 fails any answer slower than a second. This was checked on 10.0.6, 10.1.0 and 10.5.2.

`dhcpcd` runs with the `resolv.conf` and `hostname` hooks disabled: the tester only needs the leased IP (to derive the team number), so DNS servers and hostnames offered by the lease are never applied to the host. Whenever the tester releases the lease it also runs `resolvectl revert` on the interface, clearing any per-link DNS state left behind by leases acquired before this isolation existed.

### VLAN Reset

On a VLAN interface, if both the radio and roboRIO are unreachable and no factory-default radio is detected, the tester assumes the robot disconnected. It releases the DHCP lease, clears team state, and returns to `link_up` to await the next robot.

## Diagnostic Checks

When a team number is detected via DHCP, the tester runs three groups of checks every 1.5 seconds. The robot controller is identified first (roboRIO or SystemCore), because the radio's SystemCore mode is judged against it:

### Radio Checks

Fetches `GET http://10.TE.AM.1/status` and verifies:

| Check                  | What it verifies                                                                                             | Pass condition                                                                                                                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Radio Firmware**     | Firmware version string                                                                                      | Version starts with `2.0.1` (2026 season)                                                                                                                                                                                                                                                               |
| **Radio SystemCore**   | SystemCore mode                                                                                              | `systemcoreEnabled` matches the controller found: `true` for a SystemCore, `false` for a roboRIO; reported without judgement when no controller was found (skipped if firmware outdated)                                                                                                                |
| **Radio QoS BW Limit** | "Enable QoS BW Limit" checkbox (`qosEnabled`) and the robot's current `bandwidthUsedMbps` on its linked band | The checkbox is reported, never judged — both settings pass. The **warn** comes from the bandwidth: limiter on, from 90% of the ~4 Mbps cap (the robot is being throttled now, the cause of lag/dropouts); limiter off, only once usage is over the cap (nothing throttles it here, but an event will). |
| **Radio Team**         | Team number reported by radio                                                                                | Matches DHCP-derived team number                                                                                                                                                                                                                                                                        |
| **Radio mDNS**         | `radio.local` resolves via multicast DNS                                                                     | Resolves to `10.TE.AM.1`                                                                                                                                                                                                                                                                                |

### Robot Controller Checks

Probes the NI SysAPI endpoint at `http://10.TE.AM.2/nisysapi/server` (POST request) for a roboRIO. If nothing answers, the same addresses get a **unicast** mDNS query for `_SystemCore._tcp` — a SystemCore answers with an SRV record (`robot.local`, port 1740) and its A record. Unicast matters: a robot behind its radio does not reliably receive multicast from the wired side.

For a **SystemCore**:

| Check                | What it verifies                        | Pass condition                                                      |
| -------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| **Robot Controller** | A SystemCore answered the service probe | Always pass when found (reports hostname and port)                  |
| **SystemCore IP**    | Address the SRV/A records point at      | Equals `10.TE.AM.2` (the static IP WPILib recommends for field use) |
| **SystemCore mDNS**  | Its hostname resolves via multicast DNS | Resolves to the SystemCore's IP                                     |

If neither answers, a single **Robot Controller** error is reported.

For a **roboRIO**, the XML response is parsed to extract system properties:

| Check                | What it verifies                                    | Pass condition                   |
| -------------------- | --------------------------------------------------- | -------------------------------- |
| **roboRIO Hostname** | `TAG_HOSTNAME` (101F000) property                   | Matches `roboRIO-TEAM-FRC`       |
| **roboRIO IP**       | `TAG_IP_ADDRESS` (D107000) from eth0 bag            | Equals `10.TE.AM.2`              |
| **roboRIO Image**    | `TAG_IMAGE_VERSION` (D15C000) property              | Contains `2026`                  |
| **roboRIO Team**     | Team number extracted from hostname                 | Matches DHCP-derived team number |
| **roboRIO mDNS**     | `roboRIO-TEAM-FRC.local` resolves via multicast DNS | Resolves to `10.TE.AM.2`         |

The roboRIO probe has a longer timeout (3s vs 1.5s) because the NI SysAPI is slower than the radio's HTTP server.

### Control System Policy (optional)

A field can state which robot control system it wants, from **Admin → Robot
control system**. Default is **No preference**, which adds nothing to the
checks. The other modes add a **Control System Policy** check:

| Mode                    | roboRIO robot                                                  | SystemCore robot                   |
| ----------------------- | -------------------------------------------------------------- | ---------------------------------- |
| No preference (default) | no check                                                       | no check                           |
| Encourage SystemCore    | **warn** — allowed, but told the field is moving to SystemCore | pass                               |
| SystemCore only         | **fail** — told to see field staff                             | pass                               |
| No SystemCore           | pass                                                           | **fail** — told to see field staff |

The two block modes are enforced, not just reported: pFMS refuses to enable a
blocked robot **in a match and out of one**. In a match the enable gate skips
it; out of a match the field keeps its Driver Station under field control and
streams disabled packets, so the team cannot enable locally either. The
station page shows the reason.

Only a **positively identified** control system is blocked. If no controller
answered, nothing is blocked and no policy check is added — a dropped mDNS
probe must never strand a legitimate robot.

### Factory Default Check

Probes `http://192.168.69.1/status` in parallel with the team-IP checks. If the radio responds at the factory IP but **not** at the team IP, the radio hasn't been configured — this produces a **fail** result prompting configuration. If both respond, it's normal (the radio always keeps the factory IP alive as a recovery fallback).

## Handy Addresses

Once a team number is known, the page lists the addresses a mentor reaches for, as links: the radio config page (`http://10.TE.AM.1`, also `http://radio.local` from the robot's network or `http://192.168.69.1` on a factory-fresh radio), the roboRIO web config (`http://10.TE.AM.2`, also `http://roborio-TEAM-frc.local`) or the SystemCore dashboard (`http://10.TE.AM.2/configure`, also `http://robot.local/configure`) depending on which controller answered — both while none has — and the Driver Station's static IP (`10.TE.AM.5`, mask `255.0.0.0`).

The links only answer from the robot's own subnet. A laptop on the guest Wi-Fi gets there while driving that station from its station page (route preference), on a physical field port, or wired straight to the radio; from anywhere else they are a reference to copy, not a click.

## Robot Wi-Fi scan

Separate from `/test`, pFMS can listen for the network every robot radio
broadcasts on 2.4 GHz — `FRC-1234` or `FRC-1234-Suffix` — and compare it
with the robots each team has saved. It listens on 5 GHz and 6 GHz too,
where the card has them, in case a radio broadcasts there; `/admin` shows
the band and channel each one was heard on. The field joins the robot on 6 GHz as
`1234-Suffix`, the same name without `FRC-`, so this is the quickest way to
catch a name typed with the wrong capitals, which otherwise just never
connects.

**Setup:** on `/admin` → _Robot Wi-Fi scan_, pick a spare wireless card
with 2.4 GHz (or set `ROBOT_WIFI_INTERFACE`). It can be the
[6 GHz watch](#6-ghz-watch)'s card — one tri-band card can do both (see
[One card or two](#one-card-or-two)). pFMS runs its own `wpa_supplicant` on
that card, controlled from `/run/pfms-wifi` with `wpa_cli`, and scans every
band it has, resting 10 seconds between scans. Nothing else on the host is
touched, and the host must not use the card for anything else. A card
without 2.4 GHz is reported on `/admin` and the scan stays off it. Linux
only.

**What teams see** on their page, per robot network heard for their team:

- **Matches a saved robot** — that robot's row in the list lights up green
  with **Radio on** and the signal heard, and the other rows' **Enable
  Robot** buttons step back to outlined, so the one to press stands out.
  (Not shown once that robot is on the field.)
- **Differs only in capitals** — an error saying the field will never
  connect, with **Add as 1234-Suffix** to save it under the right name; the
  saved robot's row is marked **Name differs**.
- **Not saved** — a note with the same **Add as …** button.

**The saved passphrase, before Enable.** When a saved robot that isn't on
the field is heard (by its exact name, or with only the capitals
different), pFMS tries its saved passphrase on the robot's network once, by
itself — and again whenever the team changes it. The row shows
**Passphrase OK**, **Passphrase wrong** or **Checking passphrase…**. When
it's wrong, the row's main button becomes **Fix passphrase** (re-enter it;
**Save** has pFMS try the new one right away, before anything changes on
the field) with **Enable anyway** beside it — so a typo doesn't cost a
field reconfiguration to find out.

A robot on the field whose connection stalled (below) gets the same chips
for the field's passphrase.

**Connecting by itself.** A saved robot heard while it isn't on the field,
whose saved passphrase checks out on its network, is put on the field
automatically — as if the team had pressed **Enable Robot**: a free
station, or in line when the field is full. Arrive, turn the robot on, and
it joins. The rules:

- **Once per arrival.** It happens the first time the robot is heard after
  being off the air (about 90 seconds unheard). A robot that leaves the
  field while still on — the team's **Release**, the idle release, the
  release after a match — is not put back; power-cycling it is a new
  arrival. A robot already on the field when first heard counts as
  connected.
- **Not while a match is set up, running or just over.** It waits until the
  field is idle, so it never lands on the match admin's pending list.
- **Per robot opt-out.** Each robot's row says _Connects by itself when
  turned on_ with **Turn off** (stored as `autoConnect: false` in
  `saved-teams.json`). Shown only while the scan is listening.
- Each arrival re-checks the passphrase (results are forgotten when the
  network drops off), so a radio reconfigured since last time is caught.
- **One reconfiguration for robots that arrive together.** Every
  reconfiguration drops all robots for ~30 seconds, so a robot that
  connects by itself waits 5 seconds for others, and longer — up to a minute
  in all — while another robot heard is still having its passphrase
  checked. Then they all go on in one radio change. That change still waits
  for enabled robots to be disabled, and for **Apply now** when Wi-Fi
  changes are held.
- **The scoreboard says so.** A strip along its bottom edge counts down
  ("Field Wi-Fi reconfiguration in 4 s, once robots are disabled"), names
  the robots, and any robot still being waited for. It also shows a
  reconfiguration waiting for robots to be disabled, and Wi-Fi changes held
  by the admin, a match, or waiting for staff.
- **The CSA page shows what happened.** Its **Robot Wi-Fi: connecting by
  themselves** panel lists what is under way (passphrase checks, searches,
  a robot that didn't answer and when it is tried again, team requests, a
  reconfiguration coming up) and, newest first, what the scan did over the
  last few hours: robots heard and gone quiet, each check's result, a
  search started, found or exhausted, why a robot isn't joining by itself
  (opted out, a match on), and whether its reconfiguration went ahead or is
  held. In memory only (`src/robotWifiActivity.ts`).

**Forgotten passphrases.** When a robot's saved passphrase (or, for a
stalled robot, the field's) doesn't open its network, pFMS tries the
others it has for that team, one at a time: the passphrases of the team's
other saved robots, then every passphrase the team has ever used here
(newest first), then the team number twice (`12341234`). Every passphrase a
team uses is kept for good in `team-passphrases.json` (server-side only,
`TEAM_PASSPHRASES_FILE`) — removing a robot or changing its passphrase
forgets none, and teams reuse them from year to year; the first run seeds
it from the saved robots. The row shows **Trying other passphrases…**.
One that works is saved on the robot (the row says so), and the robot then
connects by itself as above; a stalled robot on the field is switched to it.
A heard name the team never saved (another suffix), or one that differs
only in capitals, is tried the same way, and one that opens it is saved as
a new robot under the name the radio broadcasts — so a capitals mistake
fixes itself. It inherits the opt-out from the capitals-only match; a new
suffix starts opted out if any of the team's robots is. A robot that
doesn't answer a check is tried again after 2 minutes.

**A new passphrase is checked before the field changes.** While the scan is
listening, a team adding a robot (or re-entering a passphrase with **Save
and enable**) whose name and passphrase pFMS hasn't saved together, for a
robot not on the field, no longer reconfigures the field to find out: the
robot is saved, its row says **Waiting for robot** ("turn it on"), and the
field switches only once the passphrase opens the robot's network. A wrong
one leaves the field alone and the row offers **Fix passphrase** (and the
search above runs). **Enable anyway** on the row skips the check. The wait
lasts 30 minutes, after which an opted-out robot needs **Enable Robot**
again. With the scan off, the field is reconfigured straight away as before.

**A robot taking too long to join.** When a station is set up for a team's
robot, the radio is up, and the robot still hasn't linked after **60
seconds** (counted from the latest of: the team taking the station, the
radio coming up, the robot last being linked) — and pFMS can hear the
team's `FRC-…` network — the team's page warns that the robot hasn't
joined, and says what pFMS hears:

- **The name the field is set up for** (exactly, or only the capitals
  differ): pFMS tries the passphrase the field is using on the robot's
  network once, by itself, and reports **correct** (so look at the radio:
  still starting, out of range — power-cycle it; and, unless the
  [6 GHz watch](#6-ghz-watch) is listening, is the team's own access point
  on, with the robot joined to it?), **wrong**, or that it couldn't finish. A capitals-only difference is an error on its own: the
  field will never connect, and **Add as …** fixes it.
- **Another name from the team** (e.g. set up for `1234-Comp`, hearing
  `FRC-1234`): a warning with **Add as …**, and no test until the team
  asks.

**Test connection** runs the test again, or for the first time when the
names differ — at most once every 30 seconds per station. A test joins the
robot's network once and leaves straight away: no DHCP, no address, no
retries. The test uses the
field's own passphrase (the station's set-up, which is what the field is
failing with) on the robot's **2.4 GHz** network, which can be given its
own passphrase when the radio is configured. A team that did that sees
"wrong" even though the field's 6 GHz passphrase may be fine; the wording
says so. The same goes for the saved-passphrase check above, which is why
**Enable anyway** stays. (No team has been seen doing this.) A result is
kept per (network heard, passphrase) while the network stays on the air,
so a stall on a robot already checked before Enable reuses that answer.

**What CSAs see:** `/csa` lists a robot taking too long to join — critical
when the passphrase is wrong or only the capitals differ, a warning
otherwise, with what to try — as well as a capitals mismatch on any robot
heard (critical), a saved passphrase that doesn't open its robot (a
warning), and a robot on the air that its team has not saved (a note).
`/admin` shows every robot network heard, with its signal, what it is saved
as, and the passphrase result when there is one (the field's, for a
stalled robot; otherwise the saved one).

### Wireless cards and test joins

`/admin` → _Wireless cards_ lists every Wi-Fi card on the pFMS host with
its driver and MAC, and what it is doing:

| Status                           | Meaning                                                                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Free                             | Nothing uses it. It can be picked for the robot scan or the 6 GHz watch, or test-join a network.                                                                 |
| Robot scan, 6 GHz watch, or both | pFMS runs it for that job, or both. Test joins go through its own `wpa_supplicant` (scans pause for them).                                                       |
| Testing                          | A test join is running on it.                                                                                                                                    |
| In use by host                   | Another `wpa_supplicant` or `hostapd` controls it, it has an address (other than link-local), or the host's default route goes through it. pFMS leaves it alone. |
| Blocked                          | rfkill (software or the hardware switch) has its radio off.                                                                                                      |

Once pFMS has run a card it also shows the card's bands (e.g. `2.4/5 GHz
(no 6 GHz)`). The robot-scan and 6 GHz watch pickers show the same status
per card and won't let you pick one the host is using, or one missing the
job's band — 2.4 GHz for the robot scan, 6 GHz for the watch. A card pFMS
hasn't run yet can be picked for either; if it lacks the band, the job says
so. A card already picked stays selectable, so it can be switched off. The
list refreshes every 10 seconds.

**Test join** (Free cards, or any card pFMS runs; admins only, not during a match,
one at a time): enter an SSID — robot networks already heard are suggested
— and a passphrase if it needs one. pFMS scans every band for it, joins its
strongest access point once, and leaves: association only, no DHCP, no
address, no routes, so the host's networking is untouched. It disconnects
the instant `wpa_supplicant` says the join succeeded or was refused, and the
result says how long that answer took. While pFMS has a card (for a job
or a test) it keeps the card's IPv6 autoconfiguration (`accept_ra`,
`autoconf`) off, and puts it back when it lets go, so a router advertisement
heard in that moment can't leave the card with an address or a route. On a
free card it starts a `wpa_supplicant` just for the test and stops it
afterwards. The
result lists as **Joined**, **Wrong passphrase**, **Not heard**, **Needs a
passphrase**, **No answer** or **Failed** (with wpa_supplicant's reason),
alongside the band and channel, signal, WPA2/WPA3, access point and time
taken. The last ten are kept until pFMS restarts.

The passphrase is used for that one test and never stored, logged or sent
to any page. It reaches `wpa_cli` as the derived WPA2 key in hex, and the
SSID as hex, so no name or passphrase can break the command. WPA3 (SAE)
needs the passphrase itself, so there it cannot contain `"` or `\`.

## 6 GHz watch

Teams sometimes bring their own access point — a home VH-113, or a spare
radio — as a backup, and leave it on. Set up with the same network name and
passphrase as the field, it competes with the field for the robot: the
robot radio joins whichever it finds first, and when that is the team's
own, the robot never shows up on the field. The field announces team
networks only on 6 GHz, so this needs a card that can hear 6 GHz (an Intel
AC 9560 can't).

**Setup:** on `/admin` → _6 GHz watch_, pick a 6 GHz-capable wireless card
(or set `SIX_GHZ_WATCH_INTERFACE`). It can be the robot scan's card (see
[One card or two](#one-card-or-two)). The watch only listens — it never
joins anything itself. Every scan covers every 6 GHz channel the card
allows (including channels with no 2.4/5 GHz access point pointing at
them). 6 GHz needs a Wi-Fi country: pFMS sets the host's regulatory domain
from _Wi-Fi country_ (`wifiCountry`, `WIFI_COUNTRY`, default `US`) on every
card it runs. The kernel keeps one for the whole host, so it applies to
every card, and it stays set after pFMS lets go of the card. Linux only.

**What it looks for** — names match exactly, capitals included, as the
robot radio's do:

- **Competing** — a network name the field is serving right now, from an
  access point that isn't the field. The field AP broadcasts `no-team-1` …
  `no-team-6` on station slots with no team, from addresses that differ only
  in the last byte; the watch learns the field's addresses from those (and
  keeps them, for when every slot has a team), so a copy is caught even on
  the field's own channel and louder than the field. Until it has learned
  them: an access point off the field's channel (the AP's own channel and
  width) is never the field, and on it the strongest is taken to be the
  field and any more compete with it. The team's page shows an error ("Another access point is
  broadcasting your robot's network … switch it off"), and `/csa` shows a
  critical issue on that team's station.
- **Team's own AP** — a team's saved robot name while the field isn't
  serving it. Most likely the team's own access point, before they take a
  station: a warning on their page and on `/csa`, to switch it off before
  connecting.

`/admin` lists everything heard on 6 GHz — name (or _hidden_), access
point, channel, signal, and what pFMS made of it — plus how many channels
the card can scan and the field's channel. A card that offers no 6 GHz
channels (it doesn't do 6 GHz, or the country doesn't allow it) is reported
there and on `/csa`. Access points not heard for two minutes drop off.

### One card or two

Both jobs can run on one tri-band card (2.4, 5 and 6 GHz — e.g. a MediaTek
MT7921AU USB adapter): pick it in both pickers. pFMS runs one
`wpa_supplicant` and one scan loop per card. Each scan covers every band
the card's jobs want, and both jobs read it: the robot scan wants 2.4, 5
and 6 GHz, the watch 6 GHz. A join (a passphrase check or a staff test join)
borrows the radio for its few seconds, and scans wait for it, so the watch
is deaf for that moment. A scan of a tri-band card's ~100 channels takes
about 20 seconds (pFMS allows 200 ms per channel, at least 5 seconds), then
it rests 10. Two cards work the same way, each with its own loop: e.g. the
robot scan on a built-in 2.4/5 GHz card and the watch on a 6 GHz adapter.
The journal logs each card's channels as `Wi-Fi card <iface>: N channels
(2.4 GHz: a, 5 GHz: b, 6 GHz: c) at country US`.

## Factory Default Radio Detection

A background probe runs every 2 seconds, fetching `http://192.168.69.1/status`. This works because the tester adds `192.168.69.8/24` as a secondary IP on the test interface at link-up, giving it a route to the `192.168.69.0/24` subnet.

When a factory-default radio is detected:

- If no DHCP lease exists yet: shows a "Radio Detected" check result with the radio's firmware version and (if present) team number
- If a configured team number is already detected: the full `checkFactoryDefault()` in the periodic check cycle handles it
- If the radio has a team number but isn't providing DHCP: shows a warning suggesting a network path issue

The factory probe also triggers an immediate DHCP retry if the tester is waiting for a lease — this helps when the radio is slow to start its DHCP server after being plugged in.

## Radio Configuration

The test page can program a radio in `TEAM_ROBOT_RADIO` mode without being on the field management VLAN.

### Flow

1. **Detection** — The tester detects the radio via factory probe (`192.168.69.1`) or DHCP (team IP)
2. **User input** — User clicks "Configure Radio" and enters:
   - Team number (1–25599)
   - 6 GHz WPA passphrase (minimum 8 characters)
   - Optional: 2.4 GHz WPA passphrase (defaults to the 6 GHz key)
   - Optional: SSID suffix (e.g., team number 1234 with suffix "Bot" → SSID `1234_Bot`)
3. **Send** — POST to `http://<radioIp>/configuration` with:
   ```json
   {
     "mode": "TEAM_ROBOT_RADIO",
     "teamNumber": 1234,
     "ssidSuffix": "Bot",
     "wpaKey6": "password123",
     "wpaKey24": "password123",
     "channel": 0
   }
   ```
4. **Reboot wait** — The radio reboots. The tester polls `http://192.168.69.1/status` every 2 seconds (up to 2 minutes), waiting until the radio reports the new team number.
5. **Reset** — On success, the tester kills DHCP, clears all team state, restarts the factory probe and DHCP to pick up the newly configured radio.

### Mutual Exclusion

Radio configuration is mutually exclusive with firmware updates — only one can run at a time. Both stop the periodic health checks and factory probe during their operation and restart them afterward, whether it worked or not. A check already running when the operation starts is abandoned, because its results would describe a radio on its way into a reboot. The phase shows `ready` until checks resume, with the team number kept. An operation still running when the tester stops carries on, but restarts nothing when it ends.

### Error Recovery

If a configuration or firmware update fails at any point, the tester:

- Sends an error progress message to the frontend
- Clears the `radioConfiguring` or `firmwareUpdating` flag
- Restarts the factory probe
- Restarts health checks (if a team number is known)

## Firmware Updates

When the radio firmware check fails, the tester can update firmware in-place.

### Flow

1. **Verify** — Confirm radio is reachable, verify WPA key matches current config (SHA-256 hash comparison)
2. **Get firmware** — Retrieve binary from the firmware store (auto-downloads in background when outdated firmware is first detected)
3. **Upload** — POST firmware binary to `http://10.TE.AM.1/firmware`, as a multipart form, with 60 seconds to finish
4. **Wait** — Poll for radio to reboot and come back online
5. **Reconfigure** — Re-apply team configuration (unless "skip reconfigure" was checked)
6. **Verify** — Confirm radio comes back with correct firmware and config

## Testing On A Field Port

With `FIELD_PORTS` set, `/test` can also run the tester on one of the field's
own ports. Under **Test on a field port**, pick the port the robot is plugged
into and its team, then press **Start test**. The port is cut off from the
field while the test runs, and a port a team is using can't be picked. Several
ports can test at once, and this works without a dedicated test port
(`TEST_INTERFACE`).

Picking the team compares the radio's passphrases with that team's settings on
the field, and **Fix** writes the right ones. **Not on the field** skips that
comparison.

When the **Radio Firmware** check fails, the panel offers **Update Firmware**;
a passphrase left blank comes from the team's settings on the field. A radio
configure or firmware update started there shows each step in that panel. The
step travels inside the `stationTestState` message (`progress`), so a browser
that opens mid-update sees it, and it stays out of the bars for the dedicated
test port. A finished step stays up until the network has settled; an error
stays until the next attempt or until the test is stopped. A test stops by
itself after 5 minutes without activity. Each step counts as activity, so that
can't end a test during an update.

## WebSocket Messages

### Server → Client

| Message type             | Description                                                          |
| ------------------------ | -------------------------------------------------------------------- |
| `robotTestState`         | Full tester state: phase, link status, team number, IP, checks array |
| `firmwareUpdateProgress` | Firmware update step, message, progress percentage, elapsed time     |
| `radioConfigureProgress` | Radio configure step, message, progress percentage, elapsed time     |

### Client → Server

| Message type            | Description                                                              |
| ----------------------- | ------------------------------------------------------------------------ |
| `firmwareUpdateRequest` | Start firmware update (includes WPA key, optional skip-reconfigure flag) |
| `radioConfigureRequest` | Start radio configuration (team number, WPA keys, optional SSID suffix)  |

## Architecture

```
TestPage.tsx (React)
    │
    │ WebSocket
    ▼
websocketServer.ts ──► robotTestMonitor.ts (state machine)
                           │
                           ├─► teamChecker.ts (diagnostic checks)
                           │     ├─ checkRadio()        → GET 10.TE.AM.1/status
                           │     ├─ checkRoboRIO()      → POST 10.TE.AM.2/nisysapi/server
                           │     ├─ checkFactoryDefault()→ GET 192.168.69.1/status
                           │     └─ checkMdns()         → raw mDNS multicast query
                           │
                           ├─► firmwareUpdater.ts (firmware update flow)
                           │     └─ POST 10.TE.AM.1/firmware
                           │
                           └─► configureTeamRadio() (radio programming)
                                 └─ POST <radioIp>/configuration
```

### Key Files

| File                                   | Purpose                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `src/robotTestMonitor.ts`              | Core state machine: link detection, DHCP, factory probe, check scheduling, firmware update, radio configure |
| `src/teamChecker.ts`                   | Standalone check functions: radio status, roboRIO NI SysAPI, factory default detection, mDNS resolution     |
| `src/firmwareUpdater.ts`               | Firmware update flow: verify, upload, reboot wait, reconfigure                                              |
| `src/firmwareStore.ts`                 | Firmware binary storage and background download                                                             |
| `src/interfaceFetch.ts`                | HTTP pinned to one interface, with `curl --interface`                                                       |
| `src/types.ts`                         | Type definitions: `RobotTestState`, `CheckResult`, `FirmwareUpdateProgress`, `RadioConfigureProgress`       |
| `frontend/src/components/TestPage.tsx` | React UI: stepper, check results, firmware update dialog, radio configure dialog                            |
| `frontend/src/hooks/useBackend.ts`     | WebSocket hooks: `useRobotTestState()`, `useFirmwareUpdateProgress()`, `useRadioConfigureProgress()`        |
