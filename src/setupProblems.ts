/**
 * What the setup checks (src/setupProbe.ts) found that someone has to fix.
 *
 * The checks build on each other: without the trunk there is no field control,
 * and without field control no radio. So only the first broken link is a
 * problem here; the ones after it follow from it and would only hide it.
 *
 * Left out on purpose: checks that only say a choice hasn't been made or a
 * person hasn't confirmed something (scoring open, casting, the speaker test,
 * how pFMS is kept running), and the station networks, which pFMS makes
 * itself when a team connects.
 */
import { aptInstallCommand } from './hostTools.js';
import type { ProblemInput } from './problems.js';
import type { SetupCheck, SetupProbeState, SetupStepId } from './types.js';

/** pFMS retries these itself, and a radio takes two minutes to start. */
const RADIO_AFTER_MS = 90_000;
const LINK_AFTER_MS = 30_000;
const VIDEO_AFTER_MS = 120_000;

export interface SetupProblemContext {
  /** No passphrase yet: whoever opens a page can set the field up. */
  unclaimed: boolean;
  /** Tools that are missing, from src/hostTools.ts. */
  missingTools: string[];
  /** The robot tester has an interface, so its tools matter. */
  testerInUse: boolean;
  /** Someone skipped the audio step: this field has no speaker. */
  audioUnused: boolean;
  /** Mark the audio step skipped. */
  skipAudio: () => void;
}

const SETUP = { kind: 'open', href: '/setup', label: 'Open setup' } as const;

/** Problem ids all start with `setup:`. */
export function problemsFromProbe(probe: SetupProbeState, ctx: SetupProblemContext): Map<string, ProblemInput> {
  const found = new Map<string, ProblemInput>();
  const check = (step: SetupStepId, id: string): SetupCheck | undefined => {
    const c = probe.steps.find(s => s.id === step)?.checks.find(x => x.id === id);
    return c && c.status !== 'pass' ? c : undefined;
  };

  // Nothing set up at all: one problem, not a list of everything it lacks.
  if (ctx.unclaimed && !probe.vlanInterface) {
    found.set('setup:new', {
      severity: 'critical',
      title: "This field isn't set up yet",
      detail: 'pFMS needs to know which network port goes to the field, and nobody has set an admin passphrase.',
      steps: ['Open setup. It goes through everything in order, and checks each part as you go.'],
      actions: [SETUP],
    });
    return found;
  }

  if (ctx.unclaimed) {
    found.set('setup:passphrase', {
      severity: 'warning',
      title: 'No admin passphrase is set',
      detail: 'Anyone on the field network can change the field and everything on it.',
      steps: ['Set a passphrase.'],
      actions: [{ kind: 'open', href: '/admin', label: 'Set a passphrase' }],
    });
  }

  // A dry run never touches this computer, so what it lacks doesn't matter.
  if (!probe.dryRun) {
    fieldProblem(probe, check, found);
    optionalToolProblems(ctx, found);
    audioProblem(check, ctx, found);
    serviceProblem(check, found);
  }

  const video = check('scoreboard', 'video');
  if (video?.status === 'fail') {
    found.set('setup:video', {
      severity: 'warning',
      after: VIDEO_AFTER_MS,
      title: "The scoreboard's camera stream isn't answering",
      detail: `${video.detail} Scores still show.`,
      steps: [
        'Check that the streaming server is running and that its address is right.',
        'No camera stream here? Open setup, clear the address under Scoreboard, and press Save.',
      ],
      actions: [SETUP],
    });
  }

  return found;
}

type Find = (step: SetupStepId, id: string) => SetupCheck | undefined;

/** The first broken link between this computer and the robots. */
function fieldProblem(probe: SetupProbeState, check: Find, found: Map<string, ProblemInput>): void {
  const trunk = probe.vlanInterface;

  if (check('host', 'platform')) {
    found.set('setup:host', {
      severity: 'critical',
      title: "This computer can't run a field",
      detail: check('host', 'platform')!.detail,
      steps: ['Run pFMS on a Linux computer.'],
    });
    return;
  }
  const root = check('host', 'root');
  if (root) {
    found.set('setup:host', {
      severity: 'critical',
      title: "pFMS isn't allowed to run the field network",
      detail: root.detail,
      steps: [
        'Stop pFMS, and start it again with sudo. Once it runs as root, setup can install it as a service, which always does.',
      ],
    });
    return;
  }
  const tools = check('host', 'tools');
  if (tools) {
    const missing = tools.detail.split('. ')[0];
    const several = missing.includes(',');
    found.set('setup:tools', {
      severity: 'critical',
      title: several
        ? 'The field network needs programs that are missing'
        : 'The field network needs a missing program',
      detail: `${missing}. Robots can't connect until ${several ? 'they are' : 'it is'} installed.`,
      steps: [`Have pFMS install ${several ? 'them' : 'it'}, or run the command below on the pFMS computer.`],
      note: 'After that, the field network starts by itself within 30 seconds.',
      command: tools.fix,
      actions: [{ kind: 'installTools' }],
    });
    return;
  }

  const selected = check('interfaces', 'selected');
  const unusable = check('interfaces', 'list') ?? check('interfaces', 'candidates');
  if (unusable && !selected) {
    found.set('setup:trunk', {
      severity: 'critical',
      title: "pFMS can't find a network port for the field",
      detail: unusable.detail,
      steps: ['Plug in a network adapter, or check that the system sees the one it has.'],
      actions: [SETUP],
    });
    return;
  }
  if (selected?.status === 'fail') {
    found.set('setup:trunk', {
      severity: 'critical',
      title: trunk ? 'The network port for the field is gone' : 'No network port is chosen for the field',
      detail: trunk
        ? `The pFMS computer no longer has the port it used (${trunk}), so robots can't connect.`
        : "pFMS can't start the field network, so robots can't connect.",
      steps: trunk
        ? [
            'If it is a plug-in adapter, plug it back in.',
            'If its name changed, pick it again in setup, under Interfaces.',
          ]
        : ['In setup, under Interfaces, pick the port that goes to the field switch.'],
      actions: [SETUP],
    });
    return;
  }
  if (selected) {
    found.set('setup:link', {
      severity: 'critical',
      staff: true,
      after: LINK_AFTER_MS,
      title: 'The cable to the field switch is unplugged',
      detail: "The pFMS computer's port for it has no link, so no robot can connect.",
      adminDetail: `The port is ${trunk}.`,
      steps: [
        'Check the cable between the pFMS computer and the field switch, at both ends.',
        'Check that the switch has power.',
      ],
      teams: "The field network is down: its cable is unplugged. Robots can't connect until staff fix it.",
    });
    return;
  }
  const running = check('interfaces', 'running');
  if (running) {
    // "Setting up" is a normal moment; a failure says why.
    if (running.status !== 'fail') return;
    found.set('setup:network', {
      severity: 'critical',
      title: "The field network didn't start",
      detail: `Robots can't connect. ${running.detail.replace(/ It retries every 30 seconds\.$/, '')}`,
      steps: [
        'Check in setup, under Interfaces, that the right port is chosen.',
        'If it is, and this is still here after a minute, restart pFMS.',
      ],
      note: 'pFMS tries again every 30 seconds.',
      actions: [SETUP, { kind: 'restart' }],
      teams: "The field network is down. Robots can't connect until staff fix it.",
    });
    return;
  }

  const address = check('fieldControl', 'address');
  if (address) {
    found.set('setup:fieldControl', {
      severity: 'critical',
      after: LINK_AFTER_MS,
      title: "pFMS can't talk to the field's own network",
      // With a fix it says which other port has the address. Without one it
      // explains itself to someone reading the setup page.
      detail: `The field radio and Driver Stations can't reach pFMS. ${
        address.fix ? address.detail : 'The address pFMS uses for them (10.0.100.5) is missing from its network port.'
      }`,
      steps: address.fix
        ? [`${address.fix}.`]
        : ['Restart pFMS, which adds it.', 'Still here? Check Field control in setup.'],
      actions: address.fix ? [SETUP] : [{ kind: 'restart' }, SETUP],
    });
    return;
  }

  const reachable = check('radio', 'reachable');
  if (reachable) {
    const wrong = reachable.status === 'warn';
    found.set('setup:radio', {
      severity: 'critical',
      staff: true,
      after: RADIO_AFTER_MS,
      title: wrong ? 'Something other than the field radio is answering' : "The field radio isn't answering",
      detail: wrong
        ? "Something answers at the radio's address, and it isn't the radio. Robots can't connect until pFMS reaches it."
        : "pFMS gets no answer from it, so robots can't join the field Wi-Fi.",
      adminDetail: wrong ? `${reachable.detail}.` : `Its address is ${probe.radioUrl}.`,
      steps: wrong
        ? ["Check the radio's address in setup, under Radio."]
        : [
            'Check that the radio has power. It takes about two minutes to start.',
            'Check the cable from the radio to the field switch.',
            'Moved or reset the radio? Check its address in setup.',
            'New field or new switch? The radio belongs on the field-control network: the untagged one on the switch port to the pFMS computer, unless setup says otherwise.',
          ],
      actions: [SETUP],
      teams: "The field radio is down. Robots can't connect until staff fix it.",
    });
    return;
  }
  const firmware = check('radio', 'firmware');
  if (firmware) {
    found.set('setup:firmware', {
      severity: 'critical',
      title: "The field radio has firmware pFMS can't use",
      detail: `${firmware.detail.replace(/\.?$/, '.')} Until that changes, pFMS can't put teams on the field Wi-Fi.`,
      steps: [
        'Download PRACTICE (or OFFSEASON) firmware for the field radio from frc-radio.vivid-hosting.net.',
        "Install it on the radio's own web page.",
      ],
    });
  }
}

function optionalToolProblems(ctx: SetupProblemContext, found: Map<string, ProblemInput>): void {
  const missing: [tool: string, breaks: string][] = [];
  if (ctx.missingTools.includes('curl')) {
    missing.push(['curl', "checks of the radio and roboRIO on a station's network"]);
  }
  if (ctx.testerInUse && ctx.missingTools.includes('dhcpcd')) missing.push(['dhcpcd', 'the robot tester']);
  if (missing.length === 0) return;
  found.set('setup:optional-tools', {
    severity: 'warning',
    title: missing.length === 1 ? 'A program some checks need is missing' : 'Programs some checks need are missing',
    detail: missing.map(([tool, breaks]) => `Without ${tool}, ${breaks} can't work.`).join(' '),
    steps: [
      `Have pFMS install ${missing.length === 1 ? 'it' : 'them'}, or run the command below on the pFMS computer.`,
    ],
    command: aptInstallCommand(missing.map(([tool]) => tool)),
    actions: [{ kind: 'installTools' }],
  });
}

function serviceProblem(check: Find, found: Map<string, ProblemInput>): void {
  const unit = check('deployment', 'unit');
  if (!unit?.fix) return; // no answer either way
  const title = "pFMS won't start by itself after a reboot";
  if (unit.status === 'warn') {
    found.set('setup:service', {
      severity: 'warning',
      title,
      detail: 'Its service is installed, but not set to start with the computer.',
      steps: ['Run the command below on the pFMS computer.'],
      command: unit.fix,
    });
    return;
  }
  const installable = unit.fix.includes('systemctl');
  found.set('setup:service', {
    severity: 'warning',
    title,
    detail: installable ? "Its service isn't installed." : unit.detail,
    steps: installable
      ? ['Have pFMS install its service. The field keeps running while it does.']
      : ['Pick another way to keep pFMS running, in setup under Deployment.'],
    actions: installable ? [{ kind: 'installService' }] : [SETUP],
  });
}

function audioProblem(check: Find, ctx: SetupProblemContext, found: Map<string, ProblemInput>): void {
  if (ctx.audioUnused) return;
  const resolve = { label: 'This field has no speaker', run: ctx.skipAudio };
  const player = check('audio', 'player');
  if (player) {
    found.set('setup:audio', {
      severity: 'warning',
      title: 'Match sounds need a program that is missing',
      detail: 'pFMS found nothing to play sound with, so the field speaker is silent.',
      steps: ['Have pFMS install it, or run the command below on the pFMS computer.'],
      note: 'Sounds work within 30 seconds of that.',
      command: player.fix,
      actions: [{ kind: 'installTools' }],
      resolve,
    });
    return;
  }
  const device = check('audio', 'device');
  if (device) {
    found.set('setup:audio', {
      severity: 'warning',
      title: 'No speaker is chosen for match sounds',
      detail: 'The field is silent until you pick where the sound comes out.',
      steps: ['Pick the speaker in setup, under Match audio, and play the test sound.'],
      actions: [SETUP],
      resolve,
    });
    return;
  }
  const files = check('audio', 'files');
  if (files) {
    found.set('setup:audio', {
      severity: 'warning',
      title: 'Some match sounds are missing',
      detail: files.detail,
      steps: [`Run the command below on the pFMS computer, in ${process.cwd()}.`],
      note: 'Sounds work within 30 seconds of that.',
      command: files.fix,
      resolve,
    });
  }
}
