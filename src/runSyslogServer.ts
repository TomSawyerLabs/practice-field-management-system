import { freeThePort, howToChange } from './configProblems.js';
import { problems } from './problems.js';
import SyslogServer from 'syslog-server';

export async function startSyslogServer(address = '0.0.0.0') {
  return new Promise<SyslogServer>(async (resolve, reject) => {
    const s = new SyslogServer();
    s.on('error', reject);
    await s.start({ address }, err => {
      if (err) {
        console.error('Failed to start Syslog server:', err);
        reject(err);
        return;
      }
      problems.clear('syslog');
      console.log(`Syslog server started on ${address}:514`);
    });

    resolve(s);
  });
}

export async function runSyslogServer(address?: string) {
  return startSyslogServer(address).catch(err => {
    if ('code' in err && 'address' in err && err.code == 'EADDRNOTAVAIL') {
      console.log(`Bind to ${err.address} to enable Syslog server`);
      return;
    }
    console.log('Failed to start Syslog server:');
    console.log(err);
    const fix = freeThePort(err, 'UDP', 514, 'rsyslog');
    problems.raise('syslog', {
      severity: 'warning',
      title: "The radio's log isn't being received",
      detail: `SYSLOG_ENDPOINT is on, but pFMS can't listen for it on UDP port 514: ${err instanceof Error ? err.message : err}`,
      ...fix,
      steps: [...(fix.steps ?? []), `Don't need that log? ${howToChange('SYSLOG_ENDPOINT').steps?.join(' ')}`],
      note: 'pFMS tries again every 30 seconds.',
    });
  });
}
