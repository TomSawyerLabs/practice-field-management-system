/**
 * Reading and writing the JSON files pFMS keeps its data in, so that losing
 * one is never silent.
 *
 * - **A file that can't be understood** is renamed to `<file>.unreadable` and
 *   shown in the UI until someone deals with it. Left where it was, the next
 *   save would overwrite it, and with it the only copy.
 * - **A save that fails** is shown, and tried again until it works.
 * - Files are replaced whole, so a crash mid-write can't damage one.
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { userInfo } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { problems, type ProblemInput } from './problems.js';

const RETRY_MS = 30_000;

export interface StoreText {
  /** What the file holds, plural and mid-sentence: "saved robots". */
  what: string;
  /** What pFMS does without it. One sentence. */
  lost: string;
  severity?: 'critical' | 'warning';
  /** Everyone on site should know `lost`, not only admins. */
  staff?: true;
  /** pFMS can't carry on without this file: it waits until a good copy is back
   *  or the damaged one is deleted, and these steps say so. */
  waits?: { steps: string[] };
}

export interface SaveOptions {
  /** File mode. Left as it is when not given. */
  mode?: number;
  /** Don't return before it's on the disk. */
  sync?: boolean;
}

/** Saves that failed, by file, with what to write when trying again. */
const failedSaves = new Map<string, { what: string; text: string; options: SaveOptions; error: Error }>();
/** Damaged files set aside and not dealt with yet, by problem id. */
const setAside = new Map<string, string>();
/** Files that are there but couldn't be read: never written over. */
const unread = new Set<string>();

let timer: ReturnType<typeof setInterval> | undefined;

/** Look again every 30 s, once there is something to look at. */
function watch(): void {
  timer ??= setInterval(() => {
    retryFailedSaves();
    for (const [id, file] of setAside) {
      if (existsSync(file)) continue;
      setAside.delete(id);
      problems.clear(id);
    }
  }, RETRY_MS);
  timer.unref?.();
}

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Hand the parsed contents of `file` to `use`. Nothing happens when there is
 * no file. `use` throws when the contents make no sense, which is treated
 * like a file that isn't JSON. Returns whether it was loaded.
 */
export function loadStore(
  file: string,
  { what, lost, severity = 'warning', staff, waits }: StoreText,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  use: (parsed: any) => void,
): boolean {
  const aside = `${file}.unreadable`;
  const id = `store:load:${basename(file)}`;
  const readId = `store:read:${basename(file)}`;
  const title = `The ${what} couldn't be read`;

  const damaged = (detail: string): ProblemInput => ({
    severity,
    staff,
    title,
    detail: lost,
    adminDetail: detail,
    steps: waits
      ? waits.steps
      : staff
        ? undefined
        : [
            `To get them back: stop pFMS, put a good copy at ${resolve(file)}, delete ${basename(aside)}, and start pFMS again.`,
            'If there is nothing worth keeping, carry on without it. The damaged file stays on the disk under another name.',
          ],
    resolve: waits ? undefined : { label: 'Carry on without it', run: settle },
  });
  const settle = () => {
    if (existsSync(aside)) renameSync(aside, `${file}.damaged-${Date.now()}`);
    setAside.delete(id);
    problems.clear(id);
  };
  // Nothing is in the way any more, if something was the last time.
  const readable = () => {
    unread.delete(resolve(file));
    problems.clear(readId);
    if (!existsSync(aside)) problems.clear(id);
  };

  if (existsSync(aside)) {
    // Set aside by an earlier run, and nobody has dealt with it since.
    setAside.set(id, aside);
    problems.raise(id, damaged(`The file was damaged, and is kept as ${resolve(aside)}.`));
    watch();
  }
  if (!existsSync(file)) {
    readable();
    return false;
  }

  let text: string;
  try {
    text = readFileSync(file, 'utf-8');
  } catch (err) {
    console.error(`Could not read the ${what} from ${file}: ${reason(err)}`);
    unread.add(resolve(file));
    problems.raise(readId, {
      severity,
      staff,
      title,
      detail: lost,
      adminDetail: `pFMS couldn't open ${resolve(file)} (${reason(err)}), and won't write over it.`,
      steps: ['On the pFMS computer, check that the disk is healthy and that pFMS may read the file.', 'Restart pFMS.'],
      actions: [{ kind: 'restart' }],
    });
    return false;
  }

  try {
    use(JSON.parse(text));
    // Nothing was saved while it waited, so this is a good copy put back.
    if (waits) settle();
    readable();
    return true;
  } catch (err) {
    console.error(`${file} (${what}) is damaged: ${reason(err)}`);
    const kept = existsSync(aside) ? `${file}.damaged-${Date.now()}` : aside;
    try {
      renameSync(file, kept);
      setAside.set(id, aside);
      problems.raise(id, damaged(`The file was damaged (${reason(err)}), and is kept as ${resolve(kept)}.`));
      watch();
    } catch (renameErr) {
      unread.add(resolve(file));
      problems.raise(id, {
        ...damaged(
          `${resolve(file)} is damaged (${reason(err)}). pFMS couldn't move it out of the way (${reason(renameErr)}), and won't write over it.`,
        ),
        steps: [
          `On the pFMS computer, check that the disk is healthy and that pFMS may write in ${dirname(resolve(file))}.`,
          'Restart pFMS.',
        ],
        actions: [{ kind: 'restart' }],
        resolve: undefined,
      });
    }
    return false;
  }
}

/** Replace `file` with `text`. Returns whether it worked. A failure is shown
 *  in the UI and tried again, always with the newest text. */
export function saveStore(file: string, what: string, text: string, options: SaveOptions = {}): boolean {
  const ok = write(file, what, text, options);
  showFailedSaves();
  return ok;
}

/** Try every failed save again. */
export function retryFailedSaves(): void {
  for (const [file, { what, text, options }] of [...failedSaves]) write(file, what, text, options);
  showFailedSaves();
}

function write(file: string, what: string, text: string, options: SaveOptions): boolean {
  try {
    if (unread.has(resolve(file)) && existsSync(file)) throw new Error("the file already there can't be read");
    replaceFile(file, text, options);
    if (failedSaves.delete(file)) console.log(`Saved the ${what} to ${file} after all`);
    return true;
  } catch (err) {
    console.error(`Failed to save the ${what} to ${file}: ${reason(err)}`);
    failedSaves.set(file, { what, text, options, error: err as Error });
    watch();
    return false;
  }
}

function replaceFile(file: string, text: string, { mode, sync }: SaveOptions): void {
  let target = file;
  if (existsSync(file)) {
    target = realpathSync(file); // a link stays a link
    mode ??= statSync(target).mode & 0o777;
  }
  const temp = `${target}.tmp`;
  rmSync(temp, { force: true }); // a leftover one would keep its own mode
  writeFileSync(temp, text, { encoding: 'utf-8', ...(mode !== undefined && { mode }) });
  if (sync) {
    const fd = openSync(temp, 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }
  renameSync(temp, target);
}

function showFailedSaves(): void {
  const failed = [...failedSaves];
  if (failed.length === 0) {
    problems.clear('store:save');
    return;
  }
  const [file, { error }] = failed[0];
  const what = capital(failed.map(([, f]) => f.what).join(', '));
  problems.raise('store:save', {
    severity: 'critical',
    title: "pFMS can't save its changes",
    detail: `${what}: if pFMS restarts now, changes made since this began are lost. The error: ${reason(error)}`,
    ...saveFix((error as NodeJS.ErrnoException).code, dirname(resolve(file))),
    note: "pFMS tries again every 30 seconds. Don't restart it until this is gone.",
    resolve: {
      label: 'Try again now',
      run: () => {
        retryFailedSaves();
        const [still] = failedSaves.values();
        if (still) throw new Error(`Still can't save: ${reason(still.error)}`);
      },
    },
  });
}

function saveFix(code: string | undefined, dir: string): Pick<ProblemInput, 'steps' | 'command' | 'actions'> {
  switch (code) {
    case 'ENOSPC':
    case 'EDQUOT':
      return {
        steps: ['The disk is full. Free some space: old recordings are usually the largest thing on it.'],
        actions: [{ kind: 'open', href: '/recordings', label: 'Open recordings' }],
      };
    case 'EROFS':
      return {
        steps: [
          'The disk has gone read-only, which usually means it is failing. Run the command below on the pFMS computer.',
          'If it lists disk errors, copy the pFMS folder somewhere safe and replace the disk.',
        ],
        command: 'sudo dmesg | tail -50',
      };
    case 'EACCES':
    case 'EPERM':
      return {
        steps: ["pFMS isn't allowed to write in its own folder. The command below, on the pFMS computer, allows it."],
        command: `sudo chown ${userInfo().username} '${dir}'`,
      };
    case 'ENOENT':
      return {
        steps: ['The folder is gone. Create it again with the command below, on the pFMS computer.'],
        command: `sudo mkdir -p '${dir}'`,
      };
    default:
      return { steps: [`Check the disk of the pFMS computer that holds ${dir}.`] };
  }
}

/** Records pFMS only adds to and couldn't write last time: what → why. */
const failedRecords = new Map<string, string>();

/** Say how writing a record (a log, not a store) went: `err` is null when it
 *  worked. What didn't make it is gone, so unlike a failed save there is
 *  nothing to try again; the problem goes away when writing works. */
export function recordWrite(what: string, err: unknown): void {
  if (err === null ? !failedRecords.delete(what) : failedRecords.get(what) === reason(err)) return;
  if (err !== null) failedRecords.set(what, reason(err));
  problems.set(
    'store:records',
    failedRecords.size === 0
      ? null
      : {
          severity: 'warning',
          title: "pFMS can't write some of its records",
          detail: `Not being kept: ${[...failedRecords].map(([name, why]) => `${name} (${why})`).join('; ')}. The field itself works.`,
          steps: ['Check that the disk of the pFMS computer has room and can be written to.'],
          note: 'This goes away by itself once writing works again.',
        },
  );
}
