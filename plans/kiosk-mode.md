# Kiosk mode: the scoreboard on a TV plugged into the pFMS computer

## Goal

Plug a TV into the computer that runs pFMS, press a button on `/setup` or `/admin`, and the scoreboard is on it, full screen. It comes back by itself after a reboot, a crash, or the cable being pulled, and it can be taken off again cleanly. This is the "HDMI mode" of [tv-display-control.md](tv-display-control.md), which also covers turning the TV itself on and off (not part of this).

## Decisions (don't re-ask)

- It ships in pFMS, as a whole: X server, browser, account, screen blanking.
- The browser never runs as root, or as pFMS's user. Setup proposes `pfms-kiosk` and makes the account. pFMS uses and removes only accounts it made (their comment is `pFMS kiosk`).
- Rootless X through logind. No `xserver-xorg-legacy`, no desktop, no window manager.
- Casting stays first class. pFMS doesn't arbitrate, and nothing pulls the screen back after someone casts.
- The wired display is listed like a Cast display: name, mute, swap, checks, and view. It has no ✕, because ending a cast doesn't apply; turning it off is on its own card.
- No new pages: one card, [`WiredDisplay.tsx`](../frontend/src/components/WiredDisplay.tsx), in the setup wizard's scoreboard step and on the admin page's "Scoring & integrations" tab.
- The browser is a service of its own. Restarting or updating pFMS leaves the picture up, and a browser that goes wrong has limits on memory and processor time.
- "It's showing" means the page itself has connected to pFMS. That covers every way the browser can fail. It doesn't prove that the TV is on, and the UI doesn't claim it.
- No display found is a problem in the UI only until one has been seen. After that it is usually a TV that is off, so only the card says it.
- Turning it off leaves the packages, and shows the command that removes those pFMS added. Something else may have come to need them, as match audio does `alsa-utils`, which is never in that command.

## How it works

`docs/internals.md` ("Kiosk mode") has the description. The code is `src/kiosk.ts` (installs it and looks after it), `src/kioskFiles.ts` (the service and its scripts), and `src/kioskHost.ts` (everything it does to the computer, so tests can pretend).

## Findings

- pam_systemd moves the session out of the service, into `user-<uid>.slice`. So limits set on the service don't apply (they are on the slice), and `journalctl -u pfms-kiosk` misses most of the output (use `-t pfms-kiosk`).
- Ubuntu's `chromium-browser` package only fetches a snap (`2:1snap1-…`), so pFMS offers Google's own package there, which updates through apt. Debian has a real Chromium.
- Chrome's "Aw, Snap" page leaves the browser running with nothing on it. Only the page's own connection to pFMS shows that, hence the definition of "showing" above.
- A browser started with a high `OOMScoreAdjust` logs an error for every tab, because it can't lower it. 200 is fine.
- On loopback the page's socket can open between React's first render and its effects, so `useWsConnected` missed it and the page never said it was there. It looks again in the effect now.
- The admin page got the list of displays only when it changed, so one that connected first was missing. That was already so for Cast TVs. It is sent on connect now.
- Chrome leaves `/tmp/com.google.Chrome.*` behind, hence `PrivateTmp=yes`.

## Steps

- [x] The service and its scripts
- [x] `src/kiosk.ts`, with tests on a pretend computer
- [x] Messages, access, and the list of displays
- [x] The card on `/setup` and `/admin`
- [x] Checked in two virtual machines (see below)
- [x] Docs
- [x] Review of the texts
- [x] Merged to local master
- [ ] Tried on a real computer with a real TV (needs the user's yes)

## Checked in virtual machines

Ubuntu 24.04 with Google Chrome and Debian 13 with Chromium, each a full virtual machine with a virtual display, on the build host, running the real pFMS binary with a fake radio address.

- **Turning it on** from nothing installed took about 70 s (Chrome) and 136 s (Chromium). The scoreboard was full screen at 1920x1080, with no edges, pointer, or browser controls. A 4K display got 1920x1080, and a second display showed the same.
- **Restarting, updating, and reloading pFMS**, and pFMS being down for 8 s: the same browser stayed up, and the page was back within about a second.
- **Coming back:** after a reboot, by itself. Unplugged and plugged in again, about 4 s. Browser page killed, about 33 s.
- **Ctrl+Alt+F1** gave "Covered" in the UI. F8, or the Restart display button, brought the scoreboard back.
- **Turning it off** left no files, account, processes, or failed units, and gave back the console and its blanking time.
- **Limits** were in force on the browser: memory about 2 GB, processor time three cores.

When nothing is showing, pFMS restarts the browser after 30 s if the page had been there, and after 90 s if it never was, then after 5 and every 15 minutes.

## What only real hardware can show

- A real graphics driver and panel: resolution, scaling, and overscan on a TV.
- Sound over HDMI, and that it stays off the field speaker.
- What the TV's connection does in standby, and when it is switched to another input and back.
- A computer that has run for weeks, with the field busy: processor and memory while matches run.

## Things not to do

- Don't install `xserver-xorg-legacy` to fix a permission error. The session has no seat; find out why.
- Don't start the browser from pFMS itself. Updating pFMS would take the picture down, and its failures would be pFMS's.
- Don't add `--no-sandbox`.
