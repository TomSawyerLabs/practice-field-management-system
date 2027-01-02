/**
 * The files that make up kiosk mode: a systemd service that starts an X server
 * and a full-screen browser on the scoreboard, on a display plugged into the
 * pFMS computer.
 *
 * It is a service of its own, not a child of pFMS: restarting or updating pFMS
 * leaves the picture up, and nothing that goes wrong in a browser can take
 * pFMS, or the field, with it. src/kiosk.ts installs it and watches it.
 *
 * - **Nothing runs as root.** The service opens a login session for its own
 *   account on a console of its own, and logind hands that session the screen.
 *   That is all X needs: no setuid wrapper (`xserver-xorg-legacy`), no desktop,
 *   no window manager.
 * - **Everything is written here, whole.** pFMS compares what is on the disk
 *   with what it would write, so a new version of pFMS brings its changes along.
 */

export const KIOSK_SERVICE = 'pfms-kiosk';
export const KIOSK_UNIT = `/etc/systemd/system/${KIOSK_SERVICE}.service`;
/** Owned by root: the kiosk's account can't change what it is started with. */
export const KIOSK_DIR = '/etc/pfms-kiosk';
/** Gone after a reboot, and whenever the service is stopped. */
export const KIOSK_RUN_DIR = `/run/${KIOSK_SERVICE}`;

/** Away from the login prompts (1 to 6) and the usual desktop (1, 2 or 7). */
export const KIOSK_CONSOLE = 8;

export interface KioskFileOptions {
  user: string;
  uid: number;
  /** Processor cores in this computer. */
  cores: number;
  /** The browser's executable. */
  browser: string;
  /** Port pFMS serves its pages on. */
  port: number;
  /** The sound card the field speaker is on, as /proc/asound/cards names it.
   *  The browser keeps off it: only one program can use it at a time. */
  speaker: string | null;
}

/** Every file, by path. */
export function kioskFiles(opts: KioskFileOptions): Map<string, string> {
  return new Map([
    [KIOSK_UNIT, unit(opts)],
    [`${KIOSK_DIR}/start.sh`, startScript(opts)],
    [`${KIOSK_DIR}/session.sh`, sessionScript(opts)],
    [`${KIOSK_DIR}/xorg.conf`, XORG_CONF],
    [`/etc/systemd/system/user-${opts.uid}.slice.d/${KIOSK_SERVICE}.conf`, limits(opts)],
  ]);
}

const HEADER = '# Written by pFMS for kiosk mode, and replaced when pFMS changes it.\n';

function unit({ user }: KioskFileOptions): string {
  return `${HEADER}[Unit]
Description=pFMS kiosk: the scoreboard on a display plugged into this computer
After=systemd-user-sessions.service systemd-logind.service plymouth-quit-wait.service display-manager.service
# However often it fails, it tries again: someone may plug the display in tomorrow.
StartLimitIntervalSec=0

[Service]
User=${user}
# A login session on a console of its own is what gets it the screen.
PAMName=login
TTYPath=/dev/tty${KIOSK_CONSOLE}
StandardInput=tty
StandardOutput=journal
StandardError=journal
# The session has a unit of its own, so \`journalctl -u\` misses most of it: use \`-t\`.
SyslogIdentifier=${KIOSK_SERVICE}
TTYReset=yes
TTYVHangup=yes
TTYVTDisallocate=yes
WorkingDirectory=~
RuntimeDirectory=${KIOSK_SERVICE}
RuntimeDirectoryPreserve=restart
# The browser leaves files there every time it is killed.
PrivateTmp=yes
# Bring that console to the front, and keep the kernel from blanking it.
ExecStartPre=+-/bin/sh -c 'chvt ${KIOSK_CONSOLE}; TERM=linux setterm --blank 0 --powerdown 0 >/dev/tty${KIOSK_CONSOLE}'
ExecStart=/bin/bash ${KIOSK_DIR}/start.sh
Restart=always
RestartSec=3
TimeoutStopSec=10
# The field comes first: under load or short of memory, this gives way.
Nice=10
OOMScoreAdjust=200

[Install]
WantedBy=multi-user.target
`;
}

/** The field comes first. logind moves the session out of the service, so
 *  these go on everything the kiosk's account runs. */
function limits({ cores }: KioskFileOptions): string {
  return `${HEADER}[Slice]
CPUQuota=${Math.max(cores - 1, 0.5) * 100}%
MemoryMax=50%
`;
}

/** Runs first, before there is a picture: wait until there is something to
 *  show and somewhere to show it, then hand over to X. */
function startScript({ port }: KioskFileOptions): string {
  return `#!/bin/bash
${HEADER}set -u
run=$RUNTIME_DIRECTORY

# What it is doing, for pFMS to read. Logged only when it changes.
state() {
  [ "$(cat "$run/state" 2>/dev/null)" = "$1" ] && return
  echo "$1" >"$run/state"
  echo "$1"
}

until grep -qsx connected /sys/class/drm/card*-*/status; do
  state no-display
  sleep 2
done
until (exec 3<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null; do
  state waiting-for-pfms
  sleep 1
done
state starting

# Left by a browser that was killed, and would stop the next one.
rm -f "$HOME"/browser/Singleton*

export XAUTHORITY=$run/xauthority
rm -f "$XAUTHORITY"
xauth -q add ":${KIOSK_CONSOLE}" . "$(mcookie)"
exec xinit /bin/bash ${KIOSK_DIR}/session.sh -- /usr/bin/Xorg ":${KIOSK_CONSOLE}" "vt${KIOSK_CONSOLE}" -keeptty -nolisten tcp \\
  -config ${KIOSK_DIR}/xorg.conf -auth "$XAUTHORITY" -nocursor -s 0 -dpms
`;
}

/** Runs inside X: set the displays up, start the browser, and end when either
 *  the browser does or a display is plugged in. The service then starts over. */
function sessionScript({ browser, port, speaker }: KioskFileOptions): string {
  return `#!/bin/bash
${HEADER}set -u
run=$RUNTIME_DIRECTORY
state() {
  echo "$1" >"$run/state"
  echo "$1"
}

# The displays that are plugged in: their connectors and who made them.
displays() {
  local c
  for c in /sys/class/drm/card*-*; do
    [ "$(cat "$c/status" 2>/dev/null)" = connected ] && echo "$c $(cksum <"$c/edid" 2>/dev/null)"
  done
}

# 1920x1080 where the display has it: enough for a TV across the field, and a
# quarter of the work of 4K for a computer that has a field to run. Any other
# display gets the same picture, scaled to fit.
mapfile -t outputs < <(xrandr --query | awk '$2 == "connected" { print $1 }')
size=
for output in "\${outputs[@]}"; do
  if [ -z "$size" ]; then
    first=$output
    modes=$(xrandr --query | awk -v o="$output" '/^[^ ]/ { on = ($1 == o) } on && /^ / { print $1, ($0 ~ /\\+/) }')
    size=$(awk '$2 == 1 { print $1; exit }' <<<"$modes")
    [ -n "$size" ] || size=$(awk '{ print $1; exit }' <<<"$modes")
    if [ "\${size#*x}" -gt 1080 ] && grep -q '^1920x1080 ' <<<"$modes"; then size=1920x1080; fi
    xrandr --output "$output" --mode "$size" --pos 0x0 --primary
  else
    xrandr --output "$output" --auto --same-as "$first" --scale-from "$size"
  fi
done
[ -n "$size" ] || size=$(xrandr --query | sed -n 's/.* current \\([0-9]*\\) x \\([0-9]*\\).*/\\1x\\2/p')
xrandr --fb "$size"
height=\${size#*x}
scale=1
[ "$height" -gt 1080 ] && scale=$(awk -v h="$height" 'BEGIN { print h / 1080 }')

# Sound goes to the display itself, or nowhere. Never to the field speaker:
# its sound card takes one program at a time, and that one is pFMS.
field_speaker=${shellQuote(speaker ?? '')}
sound=null
for pcm in /proc/asound/card[0-9]*/pcm*p; do
  [ -e "$pcm" ] || continue
  card=\${pcm#/proc/asound/card}
  device=\${card#*/pcm}
  card=\${card%%/*}
  device=\${device%p}
  name=$(sed -n "s/^ *$card \\[[^]]*\\]: [^ ]* - //p" /proc/asound/cards)
  [ "$device" = 0 ] && [ "$name" = "$field_speaker" ] && continue
  if amixer -c "$card" cget "iface=CARD,name='HDMI/DP,pcm=$device Jack'" 2>/dev/null | grep -q ': values=on'; then
    sound=plughw:$card,$device
    break
  fi
done
echo "displays: \${outputs[*]} at $size, sound: $sound"

plugged=$(displays)
${shellQuote(browser)} \\
  --kiosk --user-data-dir="$HOME/browser" --window-position=0,0 --window-size="$((\${size%x*} + 1)),$((height + 1))" \\
  --force-device-scale-factor="$scale" --ozone-platform=x11 \\
  --no-first-run --no-default-browser-check --password-store=basic --noerrdialogs \\
  --disable-session-crashed-bubble --hide-crash-restore-bubble --disable-component-update \\
  --disable-background-networking --disable-sync --disable-features=Translate,MediaRouter \\
  --autoplay-policy=no-user-gesture-required --alsa-output-device="$sound" \\
  --host-rules='MAP * ~NOTFOUND, EXCLUDE 127.0.0.1' \\
  'http://127.0.0.1:${port}/scores?display=wired' &
browser=$!
state running

# A display that goes away is left alone: a TV may do that when it is switched
# off. One that comes back needs X to start it again.
gone=
while kill -0 "$browser" 2>/dev/null; do
  sleep 2
  now=$(displays)
  if [ -z "$now" ]; then
    gone=1
  elif [ -n "$gone" ] || [ "$now" != "$plugged" ]; then
    echo 'a display was plugged in'
    state starting
    kill "$browser"
    wait "$browser"
    exit
  fi
done
wait "$browser"
echo "the browser ended ($?)"
state browser-ended
`;
}

/** Keyboards still work, so Ctrl+Alt+F1 gets a person at the computer to a
 *  login prompt. Without one, X would lock them out. */
const XORG_CONF = `${HEADER}Section "ServerFlags"
  Option "BlankTime" "0"
  Option "StandbyTime" "0"
  Option "SuspendTime" "0"
  Option "OffTime" "0"
EndSection
${['Pointer', 'Touchpad', 'Touchscreen', 'Tablet']
  .map(
    kind => `
Section "InputClass"
  Identifier "pFMS kiosk: no ${kind.toLowerCase()}"
  MatchIs${kind} "on"
  Option "Ignore" "on"
EndSection
`,
  )
  .join('')}`;

/** One word for a shell, whatever is in it. */
function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}
