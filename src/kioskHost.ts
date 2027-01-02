/**
 * What kiosk mode does to the computer it runs on. src/kiosk.ts goes through
 * this for everything, so its tests can hand it a pretend computer.
 */
import { execFile } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { detectContainer } from './configProblems.js';
import { isDryRun } from './dryRun.js';
import { hasTool, installPackages } from './hostTools.js';

export interface KioskHost {
  platform: NodeJS.Platform;
  root: boolean;
  dryRun: boolean;
  /** "Docker" and the like, or null. */
  container: string | null;
  cores: number;
  /** Run a program to its end. One that isn't there gives code 127. */
  run(command: string, args: string[]): Promise<{ code: number; out: string }>;
  has(program: string): Promise<boolean>;
  /** A file's text, or null when there is none to read. */
  read(path: string): string | null;
  /** The names in a directory; none when it isn't there. */
  list(dir: string): string[];
  /** Write a file anyone can read, making its directory. */
  write(path: string, text: string): void;
  /** Remove a file, or a directory with nothing in it. Fine if it's gone. */
  remove(path: string): void;
  /** Null when it worked, or why it didn't. */
  install(packages: string[], onOutput: (text: string) => void): Promise<string | null>;
  /** Fetch a file into a new directory. Gives its path. */
  download(url: string, name: string): Promise<string>;
}

export function thisComputer(): KioskHost {
  return {
    platform: process.platform,
    root: process.getuid?.() === 0,
    dryRun: isDryRun(),
    container: detectContainer(),
    cores: cpus().length,
    run: (command, args) =>
      new Promise(resolve => {
        execFile(command, args, { timeout: 60_000, env: { ...process.env, LC_ALL: 'C' } }, (err, stdout, stderr) => {
          const code = !err ? 0 : typeof err.code === 'number' ? err.code : 127;
          resolve({ code, out: stdout + stderr });
        });
      }),
    has: hasTool,
    read: path => {
      try {
        return readFileSync(path, 'utf-8');
      } catch {
        return null;
      }
    },
    list: dir => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    },
    write: (path, text) => {
      mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
      writeFileSync(path, text);
      chmodSync(path, 0o644); // whatever the umask says
    },
    remove: path => {
      try {
        rmSync(path);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
        rmdirSync(path);
      }
    },
    install: (packages, onOutput) => installPackages(packages, onOutput),
    download: async (url, name) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const dir = mkdtempSync(join(tmpdir(), 'pfms-kiosk-'));
      chmodSync(dir, 0o755); // apt reads packages as an account of its own
      const path = join(dir, name);
      writeFileSync(path, Buffer.from(await response.arrayBuffer()));
      return path;
    },
  };
}
