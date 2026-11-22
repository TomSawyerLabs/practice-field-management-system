# pFMS — Project Notes

## Never test on the real field

This dev machine may be on the field network, where it can reach the real
field radio (`10.0.100.2`, the `RADIO_URL` default), the field server and
robots. Never run anything that can reach them without the user's explicit
yes for that specific test. Read-only GETs to the radio count too.

Before booting a pFMS instance locally, point `RADIO_URL` at a fake radio
(as `scripts/test-radio-reconcile.ts` does) and confirm nothing it can reach
is real hardware. `DRY_RUN=1` is not enough on its own: it still polls the
real radio, and before it was hardened a local dry run pushed its empty
station config to the field radio, taking every robot off Wi-Fi. Changing a
setting on the field server (see "Changing a setting from the shell" in
`docs/configuration.md`) also needs the user's yes for that change.

## Pushing and deploying

One session, the deploy owner, pushes master and deploys; its living plan is
`plans/deploy-log.md`, so check it first for any deploy question. Every other
session commits to local master and does not push or deploy. Even the owner
needs the user's yes for each specific push and deploy. Field bookings are
in the "All Field Events" Google calendar.

- Deploy only with `./update.sh` on the field server, never a hand-rolled
  pull, build and restart. The proxy serves the frontend from the copy
  `update.sh` rsyncs from `frontend/dist`; skip that and the served bundle's
  `__BUILD_VERSION__` no longer matches the backend, so every UI on the
  field reloads on the version mismatch. Check by comparing the hash in the
  served `assets/useBackend-*.js` with `git rev-parse --short HEAD`; fix by
  running `./update.sh`.
- `bun` is not on the PATH of a non-interactive ssh session. `update.sh` sets
  it; for anything else, prefix `export PATH=$HOME/.bun/bin:$PATH`.
- If `update.sh` stops at `git pull` over local changes to `bun.lock`, look at
  `git diff bun.lock`. If the only change is the `"configVersion"` line a
  newer bun added, discard it on the server and rerun. It recurs whenever the
  server's bun is newer than the one that wrote the committed lockfile.

## Concurrent sessions

Several sessions share this repo's single working tree. They coordinate
through `.agent.status` at the repo root: an untracked, append-only log
(`printf ... >> .agent.status`) where each session says what it is working
on, which files it holds, commits made, and push or deploy holds. Peers don't
always announce, and `git status` at session start is only a snapshot.
Before editing shared files, read `.agent.status` and check `git status` and
the target files' mtimes. If a peer's uncommitted diff is minutes old, they
are active: announce, contribute through plan files, and wait for ~10 min of
quiet before taking over their work. Take a
`git stash store -m ... "$(git stash create)"` snapshot before building on a
peer's uncommitted diff.

## Product rules

- No per-team special modes: every team gets the same field behaviour.
- Never label robot-related admin switches Enabled/Disabled or "Turn off".
- The booking calendar (day cards, blackouts, weather strip) is not in this
  repo. It is [practice-field-scheduler](https://github.com/cinderblock/practice-field-scheduler)
  (local checkout: `~/git/playgrounds/practice-field-scheduler`).
- Investigating a field incident: start with `docs/troubleshooting.md`.

## Commit subjects are user-facing

On every deploy, the backend posts the commit subjects since the last deploy to
the pfms-support Slack channel (`src/deployAnnouncer.ts`). Write every commit
subject as a short line of prose for that audience — mentors and teams, not
just developers. Lead with the user-visible effect ("Auto-clear finished
matches back to idle after 2 minutes"), not the mechanism. Implementation
detail belongs in the commit body, which is not posted.

The announcement groups commits, in this order: **What's new** (changes a
pFMS user will notice), **Fixes**, **Docs**. Internal changes — plans, tests,
formatting, tooling — are left out unless a deploy contains nothing else.

Tag every commit with a `Changelog:` trailer so it lands in the right group.
Put it in the final paragraph, next to `Co-Authored-By`, or git won't read it
as a trailer:

```
Changelog: feature     # or: fix, docs, internal
Co-Authored-By: ...
```

Untagged commits are guessed: plan/test/tooling-only files → internal,
docs-only → docs, a subject saying "no longer", "actually", "fix"… → fix,
anything else → feature. The guess can't tell that a code change is only a
refactor or new tests, so tag those `internal`.

## Tooling

- Use `bun run` for all package scripts (typecheck, build, dev).
- The pre-commit hook (lefthook) runs typecheck and prettier `--check` on the
  worktree copies of staged files.
  - Line endings are handled: `.gitattributes` forces LF on checkout
    (`* text=auto eol=lf`), so git operations on Windows (checkout-index,
    stash, etc.) no longer materialize CRLF that prettier rejects. If prettier
    ever fails purely on line endings again, something bypassed
    `.gitattributes` — normalize with `bunx prettier --write`, don't fight it
    per-commit.
  - Partially-staged files are still checked against worktree content (not the
    staged blob). When committing from a shared working tree with unrelated
    changes in the same file, sync the worktree file to the staged content for
    the commit (`git checkout-index -f -- <file>` after backing up), then
    restore the unrelated changes.
