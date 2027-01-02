/**
 * Environment settings pFMS was started with and can't use. It carries on
 * without the setting, so without this nobody would know it had no effect.
 */
import { existsSync, readFileSync } from 'node:fs';
import { problems } from './problems.js';
import { isSupervised } from './restart.js';
import type { Problem } from './types.js';

/** Are we inside a container right now? */
export function detectContainer(): string | null {
  if (existsSync('/.dockerenv')) return 'Docker';
  if (process.env.container) return process.env.container;
  try {
    const cgroup = readFileSync('/proc/1/cgroup', 'utf8');
    if (cgroup.includes('docker')) return 'Docker';
    if (cgroup.includes('containerd')) return 'containerd';
    if (cgroup.includes('lxc')) return 'LXC';
  } catch {
    // No /proc (or not readable): not a container we can identify
  }
  return null;
}

/**
 * What to do about a port pFMS couldn't listen on. `usual`: the program that
 * most often has it.
 */
export function freeThePort(
  err: unknown,
  kind: 'TCP' | 'UDP',
  port: number,
  usual: string,
): Pick<Problem, 'steps' | 'command' | 'actions'> {
  if ((err as NodeJS.ErrnoException)?.code !== 'EADDRINUSE') {
    return { steps: ['If this stays, restart pFMS.'], actions: [{ kind: 'restart' }] };
  }
  return {
    steps: [
      `Another program on the pFMS computer uses ${kind} port ${port}, often ${usual}. The command below shows which one.`,
      'Stop that program.',
    ],
    command: `sudo ss -${kind === 'TCP' ? 't' : 'u'}lpn 'sport = :${port}'`,
  };
}

/** How to change an environment setting, for the way pFMS is run here. */
export function howToChange(name: string): Pick<Problem, 'steps' | 'actions'> {
  if (isSupervised()) {
    return {
      steps: [`Fix or remove the ${name} line in /etc/pfms/environment on the pFMS computer.`, 'Restart pFMS.'],
      actions: [{ kind: 'restart' }],
    };
  }
  if (detectContainer()) {
    return { steps: [`Fix or remove ${name} in docker-compose.yml.`, 'Run docker compose up -d there.'] };
  }
  return { steps: [`Fix or remove ${name} where pFMS is started, then start pFMS again.`] };
}

/**
 * Show that an environment setting can't be used. `why` finishes the sentence
 * "NAME is set to "value", …", and `effect` says what pFMS does meanwhile.
 */
export function badSetting(name: string, value: string, why: string, effect: string): void {
  console.error(`${name}="${value}": ${why} ${effect}`);
  problems.raise(`config:${name}`, {
    severity: 'warning',
    title: `The setting ${name} can't be used`,
    detail: `${name} is set to "${value}", ${why} ${effect}`,
    ...howToChange(name),
  });
}

/** A whole number from the environment, or undefined when it isn't set or
 *  can't be used (which is shown). */
export function numberSetting(
  name: string,
  { min, max, fallback }: { min: number; max: number; fallback: string },
): number | undefined {
  const raw = process.env[name]?.trim();
  if (!raw) return undefined;
  const n = Number(raw);
  if (Number.isInteger(n) && n >= min && n <= max) return n;
  badSetting(name, raw, `but it has to be a whole number from ${min} to ${max}.`, `pFMS uses ${fallback} instead.`);
  return undefined;
}

/** Settings that are on only when they say `true`, and what it means that
 *  they aren't. Anything else that isn't plainly "off" is someone who meant to
 *  turn it on. */
const SWITCHES = {
  KEEP_NETWORK: 'Robots may lose their connection when pFMS restarts.',
  MDNS_REFLECTOR: "Laptops can't find their robot by name (roboRIO-TEAM-FRC.local).",
  SYSLOG_ENDPOINT: "The radio's log isn't received.",
  SCORING_REQUIRE_KEY: 'Until there is an API key, anyone on the field network can send scores.',
};

export function checkSwitchSettings(env: NodeJS.ProcessEnv = process.env): void {
  for (const [name, effect] of Object.entries(SWITCHES)) {
    const raw = env[name]?.trim();
    if (!raw || ['true', 'false', '0', 'no', 'off'].includes(raw)) continue;
    badSetting(name, raw, 'but only the word true, in lowercase, turns it on.', effect);
  }
}
