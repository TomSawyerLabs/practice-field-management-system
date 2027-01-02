# Problems show up in the UI, with the fix

**Status: in progress (2027-01-01), worktree branch `problems-in-ui`. Merge into local master when checks pass. Not pushed, not deployed: each needs the user's yes.**

## Goal

While pFMS is running, anything wrong that someone could fix is shown in the UI, to the person who can fix it, with how to fix it. Nobody has to read a log. Log-only is fine for a crash, or for anything that stops pFMS from serving its pages.

The user, 2027-01-01: "a 'misconfigutation' is a broken config. don't be like Internet Explorer. Make them fix it. … If UI can run and backend can recover from transient network issues, it should show modals with fix instructions for users/admins. Don't make people go dig into logs. … running, errors should be directed to the best UI so they get fixed and ignored and not missed entierly." (Read as: fixed, and not ignored or missed.)

## Design

- **One backend list**, `src/problems.ts`: `problems.raise(id, …)`, `problems.clear(id)`. Whoever knows about a fault raises and clears it. `after` holds a fault back until it has lasted that long, so a blip shows nothing. Each has a severity, a title, what it breaks, steps, and optionally a command, a button, and a feature it belongs to.
- **Who gets what** (`problemsFor` in `src/problemAccess.ts`): an admin, or anyone on site while the field has no passphrase, gets everything. Everyone else on the field network gets what is marked `staff` (without `adminDetail`: raw errors, paths, addresses), the title and `teams` line of what a team should know, and how many more there are. Pages teams and staff share (`/`, `/queue`, `/recordings`, `/route`, `/timelapse`, `/usage`) show the list to admins only. Visitors from the internet and the TVs' socket get nothing.
- **Modal** (`frontend/src/components/Problems.tsx`, mounted by `roots/wrap.tsx`): opens by itself for whoever gets the full list, on every page except `/csa` and `/setup` (those two show the same list in the page) and, for anyone but an admin, team and shared pages. "Not now" hides what it shows on that browser for an hour (serious) or a day (the rest).
- **Never in the way:** the server sends `hold` while a match is set up, running, or just over, or any robot may be enabled. The modal doesn't open then, and closes if it's open. A chip in the status bar stays, and during a hold it opens a panel in the page's flow instead of covering it. On pages with the field E-Stop, the modal and the panel have that button too. The modal also waits while someone is typing or another dialog is open.
- **Optional features** have no setting of their own. A part nobody set up raises nothing; the one that is missing by default, the field speaker, has "This field has no speaker", which skips the wizard's audio step. Slack has "Stop using Slack". Cameras are turned off where they are set up.
- **The setup checks feed the list** (`src/setupProblems.ts`): they now run at startup and every 30 s. Only the first broken link in host → trunk → field control → radio is raised, since the later ones follow from it. A field with no trunk and no passphrase gets one problem, "This field isn't set up yet".
- **Stores** (`src/storeFiles.ts`): a file that can't be parsed is renamed to `<file>.unreadable`, where before the next save overwrote it. It's shown until someone deletes it or presses the button. A failed save is retried every 30 s, and all failing stores are one problem.
- **Refused clicks:** the match engine's "Cannot …" warnings went only to the log. The reason now goes back to whoever pressed the button (`appRefuse`).

## Steps

- [x] `src/problems.ts`, `src/storeFiles.ts`, `src/setupProblems.ts`, types, tests
- [x] Every store uses `loadStore` / `saveStore` (`292e4c1`)
- [x] Faults raised where they happen (list below) (`c07d6ab`)
- [x] Server: who gets what, hold, actions; tests (`c07d6ab`, refused clicks `ecb63ef`)
- [x] Frontend: modal, chip, team line, `/csa`, `/setup` (`c07d6ab`)
- [x] Caused and then fixed in the demo field (`scripts/demo-field/problems.ts`, `0759a31`): first start, missing programs, a failed install, the cable, the radio, damaged files, unsavable changes, unusable settings, a taken port, a robot enabled and a match running while the window is up. Since then also the firewall, addresses, packet capture, the syslog port, a radio that ignores its settings, DHCP, stop cuts, cameras, disk space, timelapse photos, games, Slack, and an undone update, with stand-in programs where the demo has no hardware. Not caused there: an update that fails, `lan-url` (takes 11 minutes), FIRST's login, timelapse lights, the team-portal and mDNS ports, a lost recording, Wi-Fi card faults, and `station-networks`
- [x] Docs: getting-started, troubleshooting, configuration, internals (`456a4bd`)
- [x] Gemini review of the text and the modal: what it changed is under Findings
- [x] Merge into local master

## Every warning and error, sorted

Every `console.warn`, `console.error`, `appWarn` and `appError` in `src/`, 2027-01-01. "Admin" sees it in the window on any staff page, on `/csa`, and on `/setup`. "Everyone" is everyone on site, who also get the steps.

### Shown until it's fixed

| Problem                                                                                                                                                                   | Who                            | Fix offered                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------- |
| `setup:new`, `setup:passphrase` nothing set up, no passphrase                                                                                                             | Everyone (no passphrase yet)   | Open setup, set a passphrase                       |
| `setup:host` not Linux, not root                                                                                                                                          | Admin                          | Steps                                              |
| `setup:tools`, `setup:optional-tools` missing programs (also `fping not found`, `conntrack binary not found`, dhcpcd and tcpdump failing to start)                        | Admin                          | Install button, command                            |
| `setup:trunk` no port chosen, or it's gone                                                                                                                                | Admin                          | Open setup                                         |
| `setup:link` cable unplugged (30 s)                                                                                                                                       | Everyone, and a line for teams | Steps                                              |
| `setup:network` field network didn't start                                                                                                                                | Admin, and a line for teams    | Setup, restart                                     |
| `setup:fieldControl` field control's address is missing                                                                                                                   | Admin                          | Setup                                              |
| `setup:radio` radio doesn't answer (90 s), or something else does                                                                                                         | Everyone, and a line for teams | Steps                                              |
| `setup:firmware` radio firmware pFMS can't use                                                                                                                            | Admin                          | Steps                                              |
| `setup:audio` no player, speaker or sounds                                                                                                                                | Admin                          | Install button, setup, "This field has no speaker" |
| `setup:video` the scoreboard's stream doesn't answer (2 min)                                                                                                              | Admin                          | Setup                                              |
| `setup:service` pFMS isn't a service                                                                                                                                      | Admin                          | Install button                                     |
| `config:<NAME>` a setting that can't be used: ports, numbers, switches, `FIELD_PORTS`, `MATCH_RECORDING_STREAMS`, `SCHEDULE`, `MDNS_EXCLUDE_REQUESTERS`, `TEST_INTERFACE` | Admin                          | Where to change it, restart                        |
| `store:load:*`, `store:read:*` a damaged or unreadable data file                                                                                                          | Admin                          | Steps, settle                                      |
| `store:save` changes that can't be saved (tried again every 30 s)                                                                                                         | Admin                          | Steps, try again                                   |
| `store:records` a log that can't be written                                                                                                                               | Admin                          | Steps                                              |
| `stop-cut` a stop that couldn't cut a robot off, `stop-cut-lift`                                                                                                          | Everyone                       | Steps (tried again every second)                   |
| `station-networks`, `dhcp:<station>` a station's network                                                                                                                  | Admin                          | Try again                                          |
| `radio:config` the radio keeps losing its settings                                                                                                                        | Admin                          | Steps                                              |
| `fms-server`, `team-portal`, `syslog`, `mdns:*`, `packet-capture`, `team-lock` a part that couldn't start or stopped (each tries again)                                   | Admin                          | Steps, try again                                   |
| `camera:<name>` (60 s), `recording:ffmpeg`, `recording:space`, `recording:lost`, `recording:start`                                                                        | Admin                          | Open the page, command                             |
| `timelapse:photo`, `timelapse:lights`                                                                                                                                     | Admin                          | Open the admin page, "Got it"                      |
| `games:broken`, `games:selected` a game file                                                                                                                              | Admin                          | Steps                                              |
| `slack:connect`, `slack:post`, `first-api` outside services                                                                                                               | Admin                          | Steps, stop using Slack                            |
| `update:failed`, `update:reverted`                                                                                                                                        | Admin                          | Admin page, "Got it"                               |
| `lan-url` laptops get the wrong page at the usual address (two looks)                                                                                                     | Admin                          | Steps                                              |
| `robotWifi-scan-error`, `sixGhzWatch-error`, `sixGhzWatch-problem` a Wi-Fi card                                                                                           | Admin                          | As on `/csa`                                       |

### Told to whoever asked, once

The match engine's 55 refusals, and work that fails after a click: station changes, internet access, drive sessions, route preferences, port bridges, station tests, robot radio and firmware, the passphrase, saved robots, the next match, tool and service installs, updates, timelapse films. All come back to that page as a message.

### Log only, and why

- **pFMS can't serve pages, or is on its way out:** `platformGuard.ts`, `binaryMain.ts`, errors while shutting down, `restart.ts`.
- **It comes right by itself, or already did:** radio status polls and commits that fail (the radio is compared and set again; if that doesn't help, `radio:config` or `setup:radio`), bridges and NAT rules checked at startup, stale addresses, rules and port interfaces that are cleaned up, a Driver Station let go so it returns to local control, a Driver Station or browser socket that errors, one robot packet that wasn't sent, one failed scan or check round, an auto-connect.
- **Shown elsewhere already:** robot Wi-Fi activity (a passphrase that fails), a robot still enabled after an e-stop (`/csa`), firmware downloads (the firmware list), a failed film or photo (its entry), a recording that stays in pieces (still plays), update checks (admin page).
- **About someone else, not the field:** malformed or refused messages, too many logins, a push subscription a phone dropped, a failed Wi-Fi report upload (the script says so).
- **Cosmetic or for a developer:** missing thumbnails, Slack emoji and snapshots, deploy announcements (`slack:connect` covers Slack being down), listeners that throw.

## Findings

- Exit code 78 comes only from `src/platformGuard.ts` (not Linux). Missing tools leave the field network down and pFMS running (`bringUpTrunk` in `src/trunkInterface.ts`).
- Before this, `startDHCPServer` had no `error` handler on dnsmasq's process, and nothing starts it again after it exits.
- A stop cut that fails to apply was logged and never retried: `stopCuts` already said it was in place.

- Slack's client tries about 100 times before `start()` fails, and says `close`, not `disconnected`, when a connection drops. So "Slack isn't connected" would have taken hours to show, and never for a lost connection. Now it is raised before connecting and on `close`.
- Removing a firewall rule took any failed check, such as another program holding the lock (exit 4), for "no such rule": a stop could stay in the firewall after it was cleared, with pFMS sure it was gone. Only exit 1 and 2 mean that now.
- `systemctl is-enabled` exits 1 for a disabled service, which was read as "can't tell", so a service that won't start at boot was never reported.
- Match sounds looked for a player and the sound files only at startup. Now they are picked up within 30 s of being installed.
- "Install what is missing" said "Installed" when it wasn't: apt reports success without doing anything for a package it has on record, even if the program is gone. It now reinstalls, and looks for the program before saying so.
- A page whose connection died kept its green dot and its old list for over a minute: the watchdog closed the dead socket and waited for the close to finish. It now drops the socket and reconnects at once, and says it's disconnected meanwhile.
- A damaged `admin-auth.json` left the field without a passphrase. Since the user's yes (2027-01-02) it locks admin access instead, through restarts too, until someone at the pFMS computer puts a good copy back or deletes `admin-auth.json.unreadable`. Everyone on site sees the steps, since nobody can be an admin then. Gemini reviewed the texts: taken, except "the list on this page", since `/queue` shows the same message without the list.
- **Gemini review (2027-01-02).** Taken: what teams and people without a login get (above), steps that name the real tab, section, and button, links that open the right admin tab, commands that find the program holding a port, "pFMS tries again" as a note and not a numbered step, singular and plural, E-Stop spelling, a copy icon on commands, the button above the command, the team line at the top of the page and filled, no fold on a single problem, and the CSA page's radio entry replaced by the fuller one. Not taken: sentence-case buttons (the whole app uses capitals), a `chown` of the folder to root (it goes to the user pFMS runs as), and telling people to switch off avahi-daemon or dnsmasq for good (the command shows which program it is).

## Don't

- Don't run anything that can reach the real radio, field server, or robots. Use the demo field (`scripts/demo-field/`, no network) on the build host.
- Don't add a page, a per-team mode, or "Enabled/Disabled" labels on robot switches.
