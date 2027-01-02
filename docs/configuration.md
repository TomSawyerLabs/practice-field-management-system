# Configuration Reference

All configuration is via environment variables. In production they live in
`/etc/pfms/environment` (one `KEY=value` per line) and take effect on
service restart — no `systemctl daemon-reload` needed.

> **`.env` is development-only.** A `.env` file in the repo root is picked
> up by `bun run dev`/`bun run start` because bun loads it automatically.
> The production systemd unit runs `bun --no-env-file src/index.ts`, which
> does **not** read `.env`. Anything you need in
> production (including `FIRST_API_USERNAME` / `FIRST_API_AUTH_TOKEN`)
> must go in `/etc/pfms/environment`, or there are no team avatars.

A value pFMS can't use doesn't stop it: it carries on without the setting, and
shows admins which one it is and what it does instead.

## Core

| Variable         | Default             | Description                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WEBSOCKET_PORT` | `3000`              | Port for the WebSocket + HTTP server. The reference deployment runs on `9005`.                                                                                                                                                                                                                                                                 |
| `RADIO_URL`      | `http://10.0.100.2` | URL for the radio management API                                                                                                                                                                                                                                                                                                               |
| `WEB_ROOT`       | `frontend/dist`     | Built frontend the backend serves itself. Point elsewhere, or at a missing directory, to disable static serving and let a proxy handle it.                                                                                                                                                                                                     |
| `DRY_RUN`        | _(unset)_           | Set to any value to change nothing outside this machine: network, radio, Driver Station, Wi-Fi card, Slack and push writes are logged instead of performed; reads stay live (development mode)                                                                                                                                                 |
| `LAN_URL`        | _(none)_            | URL devices on the field network use to open pFMS, e.g. `http://pfms.example/`. When set, `/health/site` fetches it on every address the name resolves to and returns 503 if any of them serves the public-only page — the check behind uptime monitoring. The [team network lock](network.md#team-network-lock) sends laptops here to log in. |

## Networking

| Variable                  | Default              | Description                                                                                                                                                           |
| ------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VLAN_INTERFACE`          | _(none)_             | Physical network interface for VLAN configuration (e.g., `eno1`). Required for routing.                                                                               |
| `FIELD_CONTROL_INTERFACE` | _(none)_             | Where field control (`10.0.100.5/24`) lives when it isn't the trunk's untagged VLAN: `eno1.100` (created if missing) or a separate NIC. Unset: the trunk interface.   |
| `VLAN_HOST_OCTET`         | `254`                | Host octet for the pFMS host's IP on each team VLAN (range: 220–254)                                                                                                  |
| `FIELD_PORTS`             | _(none)_             | Physical port bridging config: `VLANID:Name,...` (e.g., `201:Port A,202:Port B`). Requires `VLAN_INTERFACE`.                                                          |
| `IPTABLES_COMMENT_PREFIX` | `pfms-`              | Prefix for iptables rule comments (used to identify and flush rules)                                                                                                  |
| `TEAM_PORTAL_PORT`        | `8180`               | Port of the [team network lock](network.md#team-network-lock)'s login portal, which plain HTTP to a locked team's robots is redirected to. Requires `VLAN_INTERFACE`. |
| `KEEP_NETWORK`            | `false`              | Set to `true` to skip the startup network flush (same effect as the `/run/pfms-keep-network` flag file written by `systemctl reload`)                                 |
| `MDNS_REFLECTOR`          | `false`              | Set to `true` to enable the mDNS reflector (bridges `.local` queries between main network and team VLANs). Requires `VLAN_INTERFACE`.                                 |
| `ROBOT_WIFI_INTERFACE`    | _(none)_             | Spare wireless card for the robot Wi-Fi scan (see [robot-tester.md](robot-tester.md#robot-wi-fi-scan)). May be the 6 GHz watch's card. The admin page setting wins.   |
| `SIX_GHZ_WATCH_INTERFACE` | _(none)_             | 6 GHz-capable card for the 6 GHz watch (see [robot-tester.md](robot-tester.md#6-ghz-watch)). May be the robot scan's card. The admin page setting wins.               |
| `WIFI_COUNTRY`            | `US`                 | Wi-Fi country pFMS sets as the host's regulatory domain on every card it runs (6 GHz needs one). The admin page setting wins.                                         |
| `MDNS_EXCLUDE_REQUESTERS` | _(none)_             | Requester IPs excluded from mDNS reflection                                                                                                                           |
| `MDNS_LISTEN_INTERFACES`  | _(none)_             | Extra interfaces the mDNS reflector listens on (comma/space separated)                                                                                                |
| `MDNS_LOOKUP_LOG`         | `mdns-lookups.jsonl` | Where the reflector logs each lookup and what became of it (rotated at 2 MB, one old copy kept as `.1`)                                                               |
| `TRUSTED_PROXIES`         | loopback             | Comma-separated trusted proxy IPs/CIDRs for real client IP detection (see below)                                                                                      |

## FMS Protocol

| Variable                 | Default   | Description                                                                                                                                                               |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FMS_TCP_REPLY_STATIONS` | _(none)_  | Testing only: stations whose DS gets the station-assignment reply outside a match (`slot1,slot2` or `all`). An assignment hides the DS's Enable button (docs/network.md). |
| `FMS_LOG_DS_MESSAGES`    | _(unset)_ | Set to log verbose per-message DS TCP/UDP hex dumps (debugging)                                                                                                           |
| `SYSLOG_ENDPOINT`        | `false`   | Set to `true` to enable the syslog server (radio log collection)                                                                                                          |

## Robot Tester

| Variable         | Default  | Description                                                                                             |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `TEST_INTERFACE` | _(none)_ | Network interface for the robot tester CSA tool (e.g., `eth1`). See [robot-tester.md](robot-tester.md). |

## Scheduling

| Variable               | Default  | Description                                                              |
| ---------------------- | -------- | ------------------------------------------------------------------------ |
| `RADIO_CLEAR_SCHEDULE` | _(none)_ | Cron expression for scheduled configuration clearing (e.g., `0 6 * * *`) |
| `RADIO_CLEAR_TIMEZONE` | _(none)_ | Timezone for scheduled clearing (e.g., `America/Los_Angeles`)            |

The host team's robots stay configured through a scheduled clear, unless the
match queue is in use. See [Host team](match-system.md#host-team).

## Scoring & Scoreboard

| Variable                         | Default                             | Description                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SCORING_AUTO_REGISTER_LIMIT`    | `1`                                 | Max scoring elements auto-registered from incoming events. Set to `0` to require explicit configuration via the API.                                                                                                                                                                                                                                                                                |
| `SCORING_REQUIRE_KEY`            | `false`                             | Set to `true` to refuse unauthenticated scoring writes even before any API key exists. Without it, the scoring API is open until you create your first key — see [scoring.md](scoring.md#authentication).                                                                                                                                                                                           |
| `CAST_RECEIVER_APP_ID`           | `260A23F5`                          | Google Cast receiver app ID for the scoreboard. The default is registered against **this project's** scoreboard URL, so casting won't work elsewhere until you register your own — see [Google Cast](#google-cast).                                                                                                                                                                                 |
| `CAST_NAMESPACE`                 | `urn:x-cast:com.tomsawyerlabs.pfms` | Cast custom-message namespace. Only change it if you also change it on your receiver.                                                                                                                                                                                                                                                                                                               |
| `VIDEO_PROXY_TARGET`             | _(none)_                            | Base URL of a WHEP/WebRTC stream server (e.g. MediaMTX, `http://10.20.0.20:8889`). Enables `/api/video-proxy/*` so the scoreboard's video view can play `whep:<stream>` sources over HTTPS. Only signaling is proxied; media flows directly over UDP, so internet viewers also need a UDP port-forward to MediaMTX's `webrtcLocalUDPAddress` and `webrtcAdditionalHosts` set to the public address. |
| `MATCH_RECORDING_STREAMS`        | _(none)_                            | Seed for the match video recorder: `name=url,name=url` (e.g. `all-field=rtsp://10.20.0.20:8554/all-field`). Streams saved in the admin panel take precedence. See [match video recording](match-system.md#match-video-recording).                                                                                                                                                                   |
| `MATCH_RECORDINGS_DIR`           | `recordings`                        | Where recorded matches and practice runs are stored (one directory per match id / run id; the practice ring buffer lives in `.practice-buffer/` underneath, and the long-term timelapse in `.timelapse/`).                                                                                                                                                                                          |
| `PRACTICE_RECORDINGS_FILE`       | `practice-recordings.json`          | Index for "record while enabled": which teams opted out, the recorded runs, and the per-team per-day share tokens. See [record while enabled](match-system.md#record-while-enabled-practice-runs).                                                                                                                                                                                                  |
| `MATCH_RECORDING_RETENTION_DAYS` | `30`                                | Match videos older than this are deleted by an hourly sweep. The admin panel value wins. Teams' practice clips have their own, shorter window (7 days) and there is a free-space floor; both are admin-panel settings — see [how long things are kept](match-system.md#how-long-things-are-kept-and-what-happens-when-the-disk-fills).                                                              |
| `FFMPEG_PATH` / `FFPROBE_PATH`   | `ffmpeg` / `ffprobe`                | Binaries used by the recorder. Recording is disabled (and says so in the admin panel) when ffmpeg can't be run.                                                                                                                                                                                                                                                                                     |
| `PUBLIC_URL`                     | _(page's own origin)_               | Address the field is reachable at from anywhere, e.g. `https://pfms.example.org`. Used for the post-match QR code and share links (`/matches/<token>`, `/practice/<token>`). The setup UI value wins.                                                                                                                                                                                               |

## Integrations

| Variable               | Default  | Description                                                                   |
| ---------------------- | -------- | ----------------------------------------------------------------------------- |
| `FIRST_API_USERNAME`   | _(none)_ | FIRST Events API username, for fetching team avatars (usually set via `.env`) |
| `FIRST_API_AUTH_TOKEN` | _(none)_ | FIRST Events API auth token                                                   |

Slack integration is configured through the admin UI, not environment
variables — see [support.md](support.md#slack-integration).

## Persistence Files

State files are JSON, written to the working directory by default:

| Variable                | Default                 | Holds                                                                                                                                                        |
| ----------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ACTIVE_CONFIG_FILE`    | `active-config.json`    | Active radio/station configuration                                                                                                                           |
| `STAGED_CONFIG_FILE`    | `staged-config.json`    | The pending list — Wi-Fi changes (enable/release, named by robot) waiting for staff to apply them; a release per robot is queued when a match ends           |
| `MATCH_QUEUE_FILE`      | `match-queue.json`      | The match queue: upcoming matches, the fill line, and the queue manager's settings                                                                           |
| `TEAM_PREFS_FILE`       | `team-prefs.json`       | Per-team nudge preferences (Slack, push) and subscribed push devices                                                                                         |
| `PUSH_KEYS_FILE`        | `push-keys.json`        | Web push (VAPID) key pair, generated on first run — keep it, every subscribed device is bound to the public key                                              |
| `ESTOP_STATE_FILE`      | `estop-state.json`      | The field E-Stop, each station's e-stop and team Stops in force, restored at startup so a restart lifts none of them                                         |
| `SAVED_TEAMS_FILE`      | `saved-teams.json`      | Saved team WiFi configs (auto-saved on configure)                                                                                                            |
| `TEAM_PASSPHRASES_FILE` | `team-passphrases.json` | Every Wi-Fi passphrase each team has used, kept for good; tried on a robot whose saved one doesn't open it                                                   |
| `API_KEYS_FILE`         | `api-keys.json`         | Scoring API keys                                                                                                                                             |
| `ADMIN_AUTH_FILE`       | `admin-auth.json`       | Admin passphrase hash (scrypt; an older SHA-256 file is upgraded at its next login, one way) + session tokens                                                |
| `OPERATOR_AUTH_FILE`    | `operator-auth.json`    | Operator code hash + remembered devices                                                                                                                      |
| `TEAM_AUTH_FILE`        | `team-auth.json`        | [Team passwords](support.md#team-passwords) (scrypt hashes), each team's logged-in devices and their current addresses, and network locks                    |
| `ADMIN_PUSH_FILE`       | `admin-push.json`       | Admin devices that get a push notification when a team forgets its password                                                                                  |
| `EXTERNAL_ACCESS_FILE`  | `external-access.json`  | External access tokens                                                                                                                                       |
| `SUPPORT_ISSUES_FILE`   | `support-issues.json`   | Support issue reports                                                                                                                                        |
| `SUPPORT_CHATS_FILE`    | `support-chats.json`    | Support chat sessions                                                                                                                                        |
| `SLACK_CONFIG_FILE`     | `slack-config.json`     | Slack integration configuration                                                                                                                              |
| `DEPLOY_ANNOUNCE_FILE`  | `deploy-announced.json` | Last version announced to Slack. On startup with a new git version, commit subjects since then are posted to the support channel, grouped by kind of change. |

Not configurable: `match-history.json`, `usage-data.json`,
`audio-config.json`, `kiosk.json` (fixed names in the working directory).

| Variable    | Default                             | Holds                                                                                               |
| ----------- | ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GAMES_DIR` | `games/` beside `SETUP_CONFIG_FILE` | Custom [games](games.md): `*.json` definitions (uploadable from `/admin`) and `*.js`/`*.ts` plugins |

## The scoreboard on a TV

Three ways. They can be used side by side, on one TV or several. pFMS doesn't
switch a TV between them. Use the TV's own input button.

### A TV plugged into the pFMS computer

Turn on **Wired display** in the setup wizard's Scoreboard step, or on
`/admin` under **Scoring & integrations**. pFMS shows what it will install,
installs it, and puts the scoreboard on the TV, full screen. Nothing to
register, and no HTTPS. From then on it looks after itself: the scoreboard
comes back after a reboot, a crash, or the cable being unplugged, and stays up
while pFMS restarts or updates.

- **What you need.** pFMS running directly on Linux as a service (not in
  Docker), and an HDMI or DisplayPort output. Installing needs internet on a
  Debian or Ubuntu system. Elsewhere, install the programs it names yourself.
- **The browser.** Chromium or Google Chrome. Ubuntu's own Chromium is a snap,
  which can't run this way, so pFMS installs Chrome from Google there.
- **The account.** The browser runs as an account of its own, `pfms-kiosk`
  unless you choose another name. pFMS makes it, and never uses one that was
  already there. The browser can open only pFMS's own pages.
- **The picture** is 1920x1080 if the TV has that, and its own resolution
  otherwise. A second display plugged into the computer shows the same.
- **Sound** comes from the TV. Mute it in the list of displays, as for any
  other. The browser never uses the field speaker's sound card.
- **The keyboard** still works: Ctrl+Alt+F1 gets you the computer's login
  prompt (or its desktop, which can also be on F2), and Ctrl+Alt+F8 the
  scoreboard again.
- **The TV's power.** pFMS can't turn the TV on or off, and can't tell whether
  it's on or on the right input. Turn off its sleep timer and screensaver.
- **Turning it off** removes the account and the service. The installed
  programs stay, and the page shows the command that removes them.

It's listed under **Displays** on `/admin` with the cast ones, with the same
swap, sound, checks, and view buttons. If it isn't showing, the card says why,
and [troubleshooting](troubleshooting.md#the-wired-display-shows-nothing) has
more.

### Any browser

Any smart TV, browser, or cheap HDMI stick on the field network can display
`http://<host>:<port>/scores`. Nothing to register, no HTTPS required. The
setup screen shows the exact address to type.

### Google Cast

Casting requires a Cast _receiver application_, which
Google registers against one specific HTTPS URL. The built-in ID
(`260A23F5`) is registered against this project's own scoreboard, so it
will not serve yours — casting from another field silently does nothing
useful until you register your own:

1. Serve `/scores` over HTTPS on a real hostname (Cast refuses insecure
   origins).
2. Register a **Custom Receiver** at the
   [Google Cast Developer Console](https://cast.google.com/publish),
   pointing at `https://<your-host>/scores`.
3. Set `CAST_RECEIVER_APP_ID` to the ID you're issued and restart.

The backend serves these values at `/cast-config.js`, so no rebuild is
needed. If a reverse proxy serves the built frontend as static files (the
Caddy setup in `docs/network.md`), it must forward `/cast-config.js` to the
backend alongside `/ws` and `/api/*` — otherwise the scoreboard silently
falls back to the built-in IDs.

**TVs that drop the cast.** Low-memory Android/Google TVs kill the Cast
receiver once the screensaver or sleep timer sends it to the background (the
TV log shows `Killing …mediashell… Sync transaction while in frozen state`).
The scoreboard disappears and the TV drops out of the Cast list until its
Cast service restarts. Turn the TV's screensaver and sleep timers off (over
adb: `settings put secure screensaver_enabled 0`, and the longest
`screen_off_timeout`/`sleep_timeout`). Lite mode (`?lite=1`) lowers memory
use but doesn't prevent this. To check whether a TV's Cast service is up,
test TCP port 8009 — the TV doesn't answer unicast `_googlecast` mDNS
queries. `scripts/tv-cast-monitor.py` logs this over time. To tell these
drops from pFMS problems, see
[Scoreboard TVs drop the cast](troubleshooting.md#scoreboard-tvs-drop-the-cast).

## Setup Wizard

| Variable            | Default             | Description                                                               |
| ------------------- | ------------------- | ------------------------------------------------------------------------- |
| `SETUP_CONFIG_FILE` | `setup-config.json` | Wizard progress and any settings saved from the web UI (see caveat below) |

Settings saved through the setup UI are written to this file and **take
precedence over the matching environment variable**. Environment variables
remain the seed for a fresh install and still own everything the wizard
doesn't manage, so an existing deployment is unaffected until someone uses
the wizard. The UI shows which source a value came from.

Changes made in the setup UI take effect as soon as they are saved — no
restart. A new radio URL switches the radio pFMS polls and configures; a new
trunk interface (`VLAN_INTERFACE`) or field-control interface
(`FIELD_CONTROL_INTERFACE`) rebuilds the field network (src/trunkInterface.ts), which drops every robot's network for a moment, so
during a match it waits for the match to end.

**Changing a setting from the shell.** There is no CLI for settings, and the
web UI needs an admin login. Without one, edit the file on the host: back it
up first (`setup-config.json.bak-YYYYMMDD-HHMMSS`), change the one key under
`settings`, check the diff, and reload straight away. pFMS writes the file
only when a setting is changed through the app, so the edit survives as long
as nobody changes a setting before the reload. `./update.sh` skips the reload
when the backend already runs the current commit, so use `./update.sh force`,
which also skips the wait for a live match: check that `/health` shows the
field idle and nothing e-stopped first.

Note that pFMS configures the host's networking itself — it brings the trunk
interface up and assigns the field-control address (to the trunk, or to the
field-control interface, creating a `<nic>.<VLAN ID>` one if needed), and creates every
VLAN sub-interface and bridge when a station config is committed. The
setup UI reports on that rather than duplicating it, so there is nothing
to apply by hand.

To start setup over:

```bash
sudo systemctl stop practice-field-management-system
bun src/cli.ts --clear-config            # add --all to also erase admin/API/Slack config
```

It refuses (exit code 1) if anything is still answering `/health`, so it
can't pull config out from under a running field. `--force` overrides that
check. Run `bun src/cli.ts --help` for the full list.

## Misc / Debug

| Variable                      | Default  | Description                                                                                        |
| ----------------------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `RADIO_HISTORY_DURATION_MS`   | `60000`  | Radio status history retention window (ms)                                                         |
| `RADIO_RECONCILE_DEBOUNCE_MS` | `15000`  | How long the radio's config must stay out of sync before pFMS pushes it again (ms)                 |
| `RADIO_RECONCILE_MAX_WAIT_MS` | `600000` | Cap on the wait between repeated pushes; they back off 1, 2, 4, 8… min until the radio agrees (ms) |

## Trusted Proxies

When running behind a reverse proxy (like Caddy), set `TRUSTED_PROXIES`
to enable real client IP detection. A proxy on the same host is trusted
without it:

```bash
# For Caddy running on localhost (the default)
TRUSTED_PROXIES=127.0.0.1,::1

# For Caddy on a specific network
TRUSTED_PROXIES=10.0.0.0/8

# Multiple proxies
TRUSTED_PROXIES=127.0.0.1,::1,10.0.0.0/8,192.168.1.0/24
```

This allows the application to read the `X-Forwarded-For` header from
trusted proxies to log the real client IP instead of the proxy's IP. The
client address also decides what a connection may do, so **list every proxy
in front of pFMS, and nothing a stranger can reach**: a proxy on another host
that isn't listed makes everyone behind it look like that proxy, which is on
site.

The header is read from the right, and the answer is the first address that
isn't a trusted proxy. Anything further left was sent by that address and
can't be believed. Behind a CDN that isn't listed here, such as Cloudflare,
the address pFMS sees is therefore the CDN's. It is still correctly off site;
only the logs lose the visitor. To get it back, have the proxy pass its own
verdict (Caddy: `header_up X-Forwarded-For {client_ip}`).
