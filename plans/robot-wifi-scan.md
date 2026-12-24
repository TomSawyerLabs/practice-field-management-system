# Robot Wi-Fi scan — see a team's robot before it joins the field

## Goal

Teams get their robot's SSID or passphrase slightly wrong (usually
capitalization) and the field never connects, with no hint why. The robot
radio (VH-109, `TEAM_ROBOT_RADIO` mode) also broadcasts a 2.4 GHz network
named `FRC-<team>` or `FRC-<team>-<suffix>`. If pFMS can hear that, it can
tell the team — and the CSA — what the robot is actually called, and even
whether the passphrase they typed works.

Asked for (2026-09-28), in order:

1. Scan for SSIDs of the form `FRC-###[-suffix]`.
2. Report on the team page, and per team on the CSA page, when one is seen.
3. Check whether it matches one of the team's saved robots.
4. Stronger warning when it only matches case-insensitively.
5. Optional: try joining it with the saved passphrase (first time seen) to
   check the passphrase.

Same request, small UI items: "Save for Later" goes away; the primary
button is **Enable Robot** (was "Enable Wi-Fi"); the add-robot form reminds
teams that capitalization matters.

## Environment / context

- Repo `C:\Users\camer\git\practice-field-configurator`, `master`, shared
  working tree — other threads have uncommitted work (notably `src/index.ts`,
  `src/utils.ts`); stage only own hunks.
- **field server hardware (read-only check 2026-09-28):** Intel Wireless-AC
  9560 (CNVi, `iwlwifi`, firmware 46 loads fine), interface `wlp0s20f3`,
  **DOWN and unused** — no netplan / networkd config for it,
  NetworkManager inactive. `wpa_supplicant` 2.x and `wpa_cli` installed;
  the system `wpa_supplicant` runs D-Bus only (`-u -s -O DIR=/run/wpa_supplicant`)
  with no interface bound. `iw` and `rfkill` are **not** installed.
  Regulatory domain `00` (world): 2.4 GHz ch 1–11 active scan.
- pFMS service `practice-field-management-system` runs as **root** (no
  `User=`), `node dist`, env `/etc/pfms/environment`.
- The field AP's own `/scan` API reports only per-channel aggregates — no
  SSIDs — so it cannot do this.

## Decisions already made (don't re-ask)

- **pFMS runs its own `wpa_supplicant` on the chosen interface** (foreground
  child, private control dir `/run/pfms-wifi`), and drives it with
  `wpa_cli`. One tool does both the scan and the passphrase test, no new
  packages. The child dies with the service (systemd control group).
- **Off unless an interface is chosen.** New setting `robotWifiInterface`
  (admin page picker listing the host's wireless interfaces, env fallback
  `ROBOT_WIFI_INTERFACE`). Bringing a radio up on a host is not something to
  do by surprise. Enabling it on the field server is the user's call after deploy.
- **Scan 2.4 GHz only** (`scan freq=2412…2472,2484`), every 20 s. Entries
  expire 90 s after last seen.
- **Matching:** strip `FRC-`, compare to the team's saved robot SSIDs
  (`1234`, `1234-Comp`). Exact → OK. Equal ignoring case → **critical**
  ("the field will never connect"). Team number matches but no saved
  robot does → info, offer to add it with the suffix prefilled.
- **Passphrase test — superseded 2026-09-29 (round 2, below).** Was: only
  for a broadcast that matches a saved robot (exact or case-only), once per
  (broadcast SSID, saved-key hash), the first time it is heard.
- **Passphrase test, round 2 (user, 2026-09-29):** "the test joining for
  FRC-### should be automatic - it only tries to join when a team tries to
  connect to their robot and it's taking a while to connect (if the AP is
  configured for that team, and the matching team FRC-### SSID is seen,
  warn and offer a test connection button that reports passphrase is
  correct or not)". So:
  - A **stalled connection** = a station's active config is the team's
    robot, the radio is ACTIVE, the robot radio is not linked, and it has
    not been for `STALL_MS` = 60 s — counted from the latest of: the team
    taking the station, the radio going ACTIVE, the robot last being
    linked — **and** the team's `FRC-<team>…` network is heard.
  - What is tested: the **field's** passphrase (the station's active
    config key — what the field is actually using) against the heard
    network. Keyed (broadcast SSID, sha256 of that key).
  - **Automatic** once per stalled connection when the heard name equals
    the field's SSID, exactly or ignoring capitals. A heard name that
    differs otherwise (other suffix) warns, and tests only on the button.
  - **Test connection** button on the team page for a stall: re-runs it,
    at most every 30 s per station. Replaces "Check again".
  - No more testing just because a robot was heard. **(Reversed in round 4,
    below.)**
    One test at a time. The network is removed right after — no retries, no
    DHCP, no IP.
    Results: `ok` / `wrongKey` / `unreachable`. Wording must say the check
    used the robot's **2.4 GHz** network: a team who set a separate 2.4 GHz
    passphrase will see `wrongKey` even though the field (6 GHz) key is fine.
- **Round 4 (user, 2026-10-08): "c. definitely just try it automatically
  if you can. nothing hurts if the robot briefly sees a connect. we can even
  prevent the 30s reconfigure wait".** A saved robot heard (exact or
  capitals-only) and not on the field gets its **saved** passphrase tried
  automatically, once per (heard SSID, saved-key hash). Same cache as the
  stall check, so a later stall reuses the answer. Queue order: asked
  stalls, auto stalls, then saved robots. Wrong → the row's main button is
  **Fix passphrase** (form: name locked, **Save** = save only, then pFMS
  checks right away via the saved-team listener; **Save and enable**), with
  **Enable anyway** (the 2.4 GHz-own-passphrase case).
- Never send a passphrase to clients; results are keyed by SSID only.
- Full field: the add form's single button saves the robot ("Add robot")
  instead of a second "Save for Later" choice.

## Plan / steps

1. UI wording: Enable Robot, drop Save for Later, capitalization hints. Commit.
2. `src/robotWifiScan.ts` — pure helpers (parse `scan_results`, classify a
   broadcast against saved robots, parse wpa_supplicant event lines) + a
   `RobotWifiScanner` class over an injectable command runner. Tests.
3. Types: `RobotWifiScanState` message, setting + validator.
4. Wiring in `index.ts` (start/stop on setting change, saved-team lookups,
   broadcast) and `websocketServer.ts` (initial state).
5. Frontend: `useRobotWifiScan` hook; team page card + row chip + "add this
   robot" prefill; CSA issues in `fieldIssues.ts` (+ tests); admin card.
6. Docs: `docs/robot-tester.md` or `docs/network.md` section, configuration
   table.
7. Checks, commit.

Current step: **deployed and ON at the field server (2026-09-29 14:31, `ade56ed`, card `wlp0s20f3`); waiting for a real robot to verify against.**
Round 1 was deployed in `58d91a8`; the scan is still off on the field server.

## Findings / gotchas

- **Not yet proven on real hardware.** Everything above the runner is unit
  tested; the runner itself (spawning wpa_supplicant under stdbuf, wpa_cli
  output, the event lines) is written from wpa_supplicant's documented
  behaviour and has not run on the field server. First things to watch on deploy:
  "Robot Wi-Fi scan starting on wlp0s20f3" then the status chip reading
  Listening; `journalctl -u practice-field-management-system | grep "Robot Wi-Fi"`.
- Unverified assumption: the robot radio's 2.4 GHz SSID carries the same
  suffix as the 6 GHz one (`FRC-1234-Comp` ↔ `1234-Comp`). If it turns out
  to be `FRC-1234` only, matching needs to fall back to team number.
- Bun on Windows resolves `/tmp` to a different place than Git Bash does;
  scratch files for bun scripts go in `.git/pfms-scratch/`.
- Committing index.ts from the shared tree: a hunk patch would not apply
  around another thread's reorders. Built the blob as HEAD + my edits,
  `git hash-object -w` + `update-index --cacheinfo` in a temporary index,
  then `git reset -- <paths>` on the real index.

- `wpa_supplicant` in the foreground prints `CTRL-EVENT-*` lines to stdout;
  through a pipe glibc block-buffers them, so spawn under `stdbuf -oL`.
- Wrong key shows as `CTRL-EVENT-SSID-TEMP-DISABLED … reason=WRONG_KEY`
  (and "4-Way Handshake failed - pre-shared key may be incorrect"); success
  is `CTRL-EVENT-CONNECTED`.

## Progress log

- [x] 1 wording — `8141ea0`
- [x] 2 scanner + tests (`src/robotWifiScan.ts`, 15 tests with a scripted
      fake wpa_supplicant)
- [x] 3 types (`RobotWifiScanState`, `robotWifiRecheck`, setting)
- [x] 4 wiring (index.ts, websocketServer.ts)
- [x] 5 frontend: team page card in the robot list with "Add as …" and
      "Check again"; CSA issues via `frontend/src/utils/robotWifi.ts`;
      admin "Robot Wi-Fi scan" card with interface picker and heard list
- [x] 6 docs (`docs/robot-tester.md#robot-wi-fi-scan`, configuration table)
- [x] 7 typecheck, prettier, full suite 686/686 — `f47d00f`
- [x] Round 2 (2026-09-29): passphrase test only for a stalled connection
      (`findStalls`, `STALL_MS` 60 s, field's key, auto when names match,
      "Test connection" `robotWifiTest {station}` replaces "Check again");
      team page, CSA issues, admin column, docs. Tests: scanner 21, wording
      43; mutation-checked (ignoring `linked` fails a test). Team page
      checked in a browser with injected stalls.
- [x] Deployed `ade56ed` (user: "go ahead. I don't think that wifi is
      being used right now", 2026-09-29). Checked the card was free first
      (DOWN, no address, not the default route, rfkill off, networkd
      "unmanaged", system wpa_supplicant's socket dir empty, no netplan
      wifis). Turned on by adding `"robotWifiInterface": "wlp0s20f3"` to
      the field server's `setup-config.json` (backup
      `setup-config.json.bak-20260929-143106`) just before `update.sh`, so
      one reload picked up both. Result: status Listening, card shown as
      Robot scan, still no address; pFMS's own wpa_supplicant (`scan_results`) hears 29 networks (building Wi-Fi, `FRC-VH-COMPETITION`
      — not `FRC-<number>`, correctly ignored). No robot radios on at the
      time.
- [x] Round 3 (user, 2026-10-08: "working great… if an existing config is
      detected, the matching row needs to be indicated somehow (not by
      matching the text)"). `robotRowWifi` in `frontend/src/utils/robotWifi.ts`
      → the heard robot's row: green tint + bar, **Radio on** chip, "We can
      hear it as FRC-… (−52 dBm)"; other off-field rows' Enable goes
      outlined. Capitals-only → **Name differs** chip on the saved row (the
      alert with Add as … stays). Stalled robot on the field → **Passphrase
      OK / wrong / Checking…** chip on its row. The green "matches your saved
      robot" alert is gone (the row says it). No hover tooltips (user rule):
      the "Passphrase verified" tooltip icon became a visible chip. Checked
      in a browser (local DRY_RUN backend + injected scan); the stall chips
      are unit-tested only.
- [x] Round 4 (2026-10-08): saved passphrase tried automatically before
      Enable (`savedRobots` option replaces `savedSsids`; `keyCheck` on
      `RobotWifiBroadcast`); Fix passphrase / Enable anyway on the row; CSA
      warning; admin column shows it; docs. Scanner tests 29, wording tests 25. Checked in a browser (injected scan): chips, buttons, fix form,
      Save writes the new key. The real join on a real robot is unverified.
- [ ] Verify against a real robot: its `FRC-<team>` network listed on
      /admin; a stalled connection warns on the team page and tests.

## Open questions for the user

None open. (Turning the scan on at the field server: done 2026-09-29. Passphrase
before Enable: answered (c), round 4.)

## Things not to do

- Don't install `iw` or other packages on the field server without approval.
- Don't let the scanner touch any interface other than the chosen one.
- Don't retry a passphrase test in a loop — robot radios may rate-limit or
  log it; once per key is the rule (per heard SSID + key hash, for both the
  field's and the saved passphrase).
