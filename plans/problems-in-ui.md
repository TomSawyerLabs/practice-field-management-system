# Problems show up in the UI, with the fix

**Status: in progress (2027-01-01), worktree branch `problems-in-ui`. Merge into local master when checks pass. Not pushed, not deployed: each needs the user's yes.**

## Goal

While pFMS is running, anything wrong that someone could fix is shown in the UI, to the person who can fix it, with how to fix it. Nobody has to read a log. Log-only is fine for a crash, or for anything that stops pFMS from serving its pages.

The user, 2027-01-01: "a 'misconfigutation' is a broken config. don't be like Internet Explorer. Make them fix it. … If UI can run and backend can recover from transient network issues, it should show modals with fix instructions for users/admins. Don't make people go dig into logs. … running, errors should be directed to the best UI so they get fixed and ignored and not missed entierly." (Read as: fixed, and not ignored or missed.)

## Design

- **One backend list**, `src/problems.ts`: `problems.raise(id, …)`, `problems.clear(id)`. Whoever knows about a fault raises and clears it. `after` holds a fault back until it has lasted that long, so a blip shows nothing. Each has a severity, a title, what it breaks, steps, and optionally a command, a button, and a feature it belongs to.
- **Who gets what** (`problemsFor` in `src/websocketServer.ts`): an admin, or anyone on site while the field has no passphrase, gets everything. Everyone else on the field network gets the titles (written without host details), plus the `teams` line when there is something a team should know. Faults marked `staff` go in full to everyone on site. Visitors from the internet and the TVs' socket get nothing.
- **Modal** (`frontend/src/components/Problems.tsx`, mounted by `roots/wrap.tsx`): opens by itself for whoever gets the full list, on every page except team pages, `/csa`, and `/setup` (those two show the same list in the page). "Not now" hides what it shows on that browser for an hour (serious) or a day (the rest).
- **Never in the way:** the server sends `hold` while a match is set up, running, or just over, or any robot may be enabled. The modal doesn't open then, and closes if it's open. A chip in the status bar stays, and during a hold it opens a panel in the page's flow instead of covering it. The modal also waits while someone is typing or another dialog is open.
- **Optional features** (audio, recording, video, Slack, …) have "We don't use this", saved in the `unusedFeatures` setting, undone on `/setup`. Skipping the wizard's audio step counts too.
- **The setup checks feed the list** (`src/setupProblems.ts`): they now run at startup and every 30 s. Only the first broken link in host → trunk → field control → radio is raised, since the later ones follow from it. A field with no trunk and no passphrase gets one problem, "This field isn't set up yet".
- **Stores** (`src/storeFiles.ts`): a file that can't be parsed is renamed to `<file>.unreadable`, where before the next save overwrote it. It's shown until someone deletes it or presses the button. A failed save is retried every 30 s, and all failing stores are one problem.
- **Refused clicks:** the match engine's "Cannot …" warnings went only to the log. The reason now goes back to whoever pressed the button (`appRefuse`).

## Steps

- [ ] `src/problems.ts`, `src/storeFiles.ts`, `src/setupProblems.ts`, types, tests
- [ ] Every store uses `loadStore` / `saveStore`
- [ ] Faults raised where they happen (table below)
- [ ] Server: who gets what, hold, actions; tests
- [ ] Frontend: modal, chip, team line, `/csa`, `/setup`
- [ ] Each kind caused and then fixed in the demo field
- [ ] Docs: getting-started line and table, configuration, internals
- [ ] Gemini review of the text and the modal
- [ ] Merge into local master

## Every warning and error, sorted

(filled in as the code lands)

## Findings

- Exit code 78 comes only from `src/platformGuard.ts` (not Linux). Missing tools leave the field network down and pFMS running (`bringUpTrunk` in `src/trunkInterface.ts`).
- `startDHCPServer` has no `error` handler on dnsmasq's process, and nothing starts it again after it exits.
- A stop cut that fails to apply was logged and never retried: `stopCuts` already said it was in place.

## Don't

- Don't run anything that can reach the real radio, field server, or robots. Use the demo field (`scripts/demo-field/`, no network) on the build host.
- Don't add a page, a per-team mode, or "Enabled/Disabled" labels on robot switches.
