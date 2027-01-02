import type { AppLogMessage, LogLevel } from './types.js';

type BroadcastFn = (msg: unknown) => void;

let broadcastFn: BroadcastFn | null = null;

/** Called once from index.ts after setupWebSocket returns. */
export function setBroadcast(fn: BroadcastFn): void {
  broadcastFn = fn;
}

/**
 * Log a message to the console AND broadcast it to all connected WebSocket clients.
 * Before setBroadcast() is called, messages only go to console.
 */
export function appLog(level: LogLevel, message: string): void {
  if (level === 'error') console.error(message);
  else if (level === 'warn') console.warn(message);
  else console.log(message);

  if (!broadcastFn) return;

  const msg: AppLogMessage = {
    type: 'appLog',
    timestamp: Date.now(),
    level,
    message,
  };

  broadcastFn(msg);
}

export const appInfo = (message: string) => appLog('info', message);
export const appWarn = (message: string) => appLog('warn', message);
export const appError = (message: string) => appLog('error', message);

type Reply = (reason: string) => void;
let asker: Reply | null = null;

/** Handle a request from a page. Until `run` returns, appRefuse() also tells
 *  whoever sent it. */
export function whileAnswering(reply: Reply, run: () => void): void {
  asker = reply;
  try {
    run();
  } finally {
    asker = null;
  }
}

/** Something that was asked for isn't done, because it makes no sense right
 *  now. Whoever pressed the button hears why; with nobody asking (a timer, a
 *  Driver Station) it's only logged. */
export function appRefuse(reason: string): void {
  appWarn(reason);
  asker?.(reason);
}

/** For work that goes on after `run` has returned: a handler for its failure
 *  that tells whoever asked for it. Call it while still answering. */
export function tellAsker(what: string): (err: unknown) => void {
  const reply = asker;
  return err => {
    const message = `${what}: ${err instanceof Error ? err.message : String(err)}`;
    appError(message);
    reply?.(message);
  };
}
