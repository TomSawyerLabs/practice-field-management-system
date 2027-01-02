# Setup & Deployment

## Requirements

Works with [`PRACTICE` or `OFFSEASON` firmware](https://frc-radio.vivid-hosting.net/access-points/fms-ap-firmware-releases)
on the VH-113 AP (or VH-109). `PRACTICE` is recommended: `OFFSEASON`'s
firewalls stop most teams from uploading code to their robots.

Currently, only Linux is supported for network management due to
dependencies on `iptables` and `iputils-arping`. The app must run with
root privileges to manage VLAN interfaces and routing rules.

Starting pFMS on a non-Linux host **exits immediately with code 78** and
an explanation — there is no Windows or macOS networking layer yet.
Development on any OS still works with
[`DRY_RUN`](internals.md#dry-run-mode), which changes nothing outside the
machine: writes are logged instead of performed.

For how to keep pFMS running across reboots — systemd or Docker — see
[deployment.md](deployment.md).

## Install

1. System dependencies (Linux, for VLAN/routing):

   ```bash
   sudo apt install iptables iputils-arping fping dnsmasq-base conntrack tcpdump
   ```

   **All six are required to run the field network**, regardless of which
   AP firmware you run. If any is missing, pFMS still starts (so the setup
   wizard can say which) but doesn't set up the field network, and retries
   every 30 seconds — installing the tools is enough, no restart. See
   `bringUpTrunk` in `src/trunkInterface.ts`.
   - `iptables` — MASQUERADE rules for site network ↔ robot routing
   - `iputils-arping` — duplicate address detection (used in OFFSEASON
     firmware mode)
   - `fping` — fast parallel pinging for the subnet scanner (device
     discovery on team VLANs)
   - `dnsmasq-base` — per-VLAN DHCP serving (used in OFFSEASON mode)
   - `conntrack` — connection-tracking cleanup for DS↔RIO NAT
   - `tcpdump` — robot telemetry packet capture on UDP 1150

   Also useful, but not startup-checked (they degrade silently if
   missing):

   ```bash
   sudo apt install alsa-utils dhcpcd5 curl
   ```

   `curl` carries the radio and roboRIO checks out of each station's
   bridge, and everything the robot tester sends out of its port; most
   hosts already have it.
   - `alsa-utils` — provides `aplay` for field match audio. Without an
     audio player (`aplay`, `paplay`, `ffplay`, `mpv`, `play`), the field
     speaker stays silent. You also need a real sound device.
   - `dhcpcd5` — required by the [robot tester](robot-tester.md) to lease
     an address on `TEST_INTERFACE`.

2. [bun](https://bun.sh) builds pFMS, runs the dev servers, and is the
   default runtime for the service (`bun src/index.ts`). Node also runs
   it, from the compiled `dist/` (`node dist`, or `bun run start:node`).

3. JavaScript dependencies (the project uses [bun](https://bun.sh)):

   ```bash
   bun install
   ```

## Production Deployment

1. `bun run build` — type-checks and compiles the backend to `dist/` (for
   Node; bun runs the TypeScript directly) and builds the frontend to
   `frontend/dist/`
2. `bun run start` (or `bun src/index.ts`) — starts the backend on bun;
   `bun run start:node` (or `node dist`) on Node
3. Configure a web server to serve the static frontend and proxy `/ws` and
   `/api/*` to the backend (examples below)

### Update Script

`./update.sh` pulls, builds, deploys static assets, and reloads the
service. If a match is running, or anything is e-stopped in any phase, it
waits (up to 10 minutes) for the field to free up before reloading;
`./update.sh force` reloads immediately. E-stops stay in force through a
reload either way. It uses the backend's `/health` endpoint (which reports the
current match phase and whether anything is e-stopped) to decide. On startup after a deploy, commit subjects since the
last deployed version are posted to the support Slack channel.

### Systemd Service

```service
[Unit]
Description=Practice Field Management System Backend
After=network.target

[Service]
EnvironmentFile=/etc/pfms/environment
WorkingDirectory=/path/to/practice-field-configurator
# bun's absolute path (`command -v bun`); --no-env-file: never read a stray .env
ExecStart=/usr/local/bin/bun --no-env-file src/index.ts
# Graceful reload: preserve network rules across restarts
ExecReload=/bin/sh -c 'touch /run/pfms-keep-network && kill -HUP $MAINPID'
Restart=always

[Install]
WantedBy=multi-user.target
```

Environment variables live in `/etc/pfms/environment` (one `KEY=value`
per line — see the [configuration reference](configuration.md)). Changes
take effect on service restart without `systemctl daemon-reload`.

`systemctl reload` preserves iptables rules, route tables, and route
preferences across restarts — robots stay connected and laptops keep
their routing preferences. `systemctl restart` performs a full cleanup.
See [Graceful Reload](internals.md#graceful-reload).

With a [TV plugged into this computer](configuration.md#a-tv-plugged-into-the-pfms-computer)
there is a second service, `pfms-kiosk`. pFMS installs it and keeps it up to
date; neither `reload` nor `restart` of pFMS touches the picture.

### Reverse Proxy _(optional)_

**The backend serves the built frontend and `sounds/` itself**, so
`http://<host>:<WEBSOCKET_PORT>` is a working field with no proxy at all.
It applies the same URL rules described below — clean URLs get `.html`,
team-number URLs go to the team control page — so both paths behave
identically.

Add a proxy for TLS (Google Cast needs a secure origin), a friendly hostname,
or the internal/external split. Set `WEB_ROOT` to override where the
backend looks for the built frontend, or point it at a directory that
doesn't exist to disable static serving entirely.

The frontend is a multi-page Vite build: each page is its own HTML file
(`admin.html`, `scores.html`, …), so a proxy serving the files directly
maps clean URLs with `try_files {path} {path}.html`, and team-number URLs
(`/1234`, `/1234-Bot`) rewrite to `control.html`. `/ws` and `/api/*`
proxy to the backend port (`WEBSOCKET_PORT`, `9005` in the examples
below).

#### Caddy

```Caddyfile
practice.example.com {
    @teamNumber path_regexp ^/\d

    route {
        rewrite @teamNumber /control.html

        reverse_proxy /ws localhost:9005
        reverse_proxy /ws/scores localhost:9005
        reverse_proxy /api/* localhost:9005
        reverse_proxy /admin/auth/* localhost:9005

        root * /path/to/frontend/dist
        try_files {path} {path}.html
        file_server
    }

    handle_errors {
        @404 expression `{err.status_code} == 404`
        rewrite @404 /404.html
        root * /path/to/frontend/dist
        file_server
    }
}
```

The reference deployment additionally splits internal and external
audiences — external visitors get a public-only page unless they carry a
valid access cookie (checked via `forward_auth` against
`/api/auth/check`), with `/scores` and `/admin` always reachable. See
[External Access](#external-access).

That split keys off the client's address, which has a trap: a device on the
field network that connects over IPv6 arrives from a global (ISP-delegated)
address, fails a `private_ranges` test, and would get the public page. That
happened to the reference field in August 2026 when the LAN name gained an
AAAA record. So the backend answers the proxy's `/api/auth/check` with `200`
not only for a valid access cookie but also for any client whose address is
inside a prefix on the host's **own interfaces** (read live from the OS —
nothing to configure, nothing that rots when the ISP renumbers). The proxy
must pass the client address in `X-Forwarded-For` (Caddy's `reverse_proxy`
does by default) and the proxy must be listed in `TRUSTED_PROXIES`, or the
backend ignores the header. Publish the backend's `/health/site` as
`/health` ahead of the access check with `LAN_URL` set, so uptime monitoring
goes red if LAN devices are ever shut out again:

```Caddyfile
        rewrite /health /health/site
        reverse_proxy /health/site localhost:9005
```

#### Nginx

```conf
server {
    listen 80;
    server_name practice.example.com;
    root /path/to/frontend/dist;

    # Clean URLs: /admin → /admin.html, /scores → /scores.html, etc.
    location / {
        try_files $uri $uri.html $uri/ =404;
    }

    # Team control pages: /1234, /1234-Bot → /control.html
    location ~ ^/\d {
        rewrite ^ /control.html break;
    }

    location /api/ {
        proxy_pass http://localhost:9005;
        proxy_set_header Host $host;
        client_max_body_size 100m;  # firmware uploads
    }

    location /ws {
        proxy_pass http://localhost:9005;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Set [`TRUSTED_PROXIES`](configuration.md#trusted-proxies) so the backend
logs real client IPs instead of the proxy's.

## External Access

External access tokens grant trusted users the full internal UI from
outside the local network. Tokens are managed from the admin page —
create, view, and revoke as needed.

When an admin logs in, a token is automatically created and the browser
cookie is set. Tokens can also be created manually and shared as URLs
(`/admin/auth/<token>`). Visiting the URL sets an `HttpOnly` cookie
(365 days, refreshed on every page load). On subsequent requests from
external IPs, the reverse proxy uses `forward_auth` to ask the backend
whether the cookie is valid — the backend returns `200` (serve internal
UI) or `401` (serve public page). Revoking a token in the admin UI
invalidates it immediately.

The same check also answers `200` (no cookie needed) when the client's
address is on one of the host's own networks — how devices on the field
network that reach pFMS over IPv6 get the internal UI even though the proxy
does not consider their address private. Devices whose traffic arrives via a
VPN or a private-DNS service such as Cloudflare WARP are external from the
network's point of view and need the access link like anyone else.

Keep `/ws` exempt from the proxy's access check: the external login flow
uses it before the visitor has a cookie. The backend does its own check, and
a connection from outside can't send field commands until it has a credential.
See [From the internet](support.md#from-the-internet).

To let teams open [the match queue](match-system.md#the-teams-page) from
outside, exempt `/line` too. Until staff turn on **Teams can open the queue
over the internet**, the page only says to join the field Wi-Fi.

Some traps worth knowing before you change any of this:

- **Don't trust the `Host` header to mean "internal."** The IPv4
  port-forward means anyone on the internet can send `Host: pfms.example`. The
  on-link check is address-based for that reason.
- **Relay `Set-Cookie` only when it's present.** With Caddy's `forward_auth`
  plus `handle_response`, an unconditional relay of
  `{http.reverse_proxy.header.Set-Cookie}` sends the browser that
  placeholder literally when the auth reply carries no cookie — which is
  exactly the on-link `200` path.
- **Never "fix" this by turning IPv6 off.** Also, `default_bind 0.0.0.0`
  doesn't do what it looks like: Go binds dual-stack anyway (`ss` still
  shows `*:80`).
- **Split horizon is easy to get half-right.** A local resolver may answer
  the internal A record for the public name while forwarding the AAAA query
  upstream, so dual-stack clients on the LAN come back through the public
  path and still look external.
