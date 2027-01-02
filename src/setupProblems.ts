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
        'No camera stream here? Clear the address in setup, under Scoreboard.',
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
      steps: ['Run pFMS as root. Installed as a service, it already does.'],
      actions: [SETUP],
    });
    return;
  }
  const tools = check('host', 'tools');
  if (tools) {
    found.set('setup:tools', {
      severity: 'critical',
      title: 'The field network needs programs that are missing',
      detail: `${tools.detail.split('. ')[0]}. Robots can't connect until they are installed.`,
      steps: [
        'Have pFMS install them, or run the command below on the pFMS computer.',
        'The field network starts by itself within 30 seconds.',
      ],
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
      detail: `${selected.detail} Robots can't connect.`,
      steps: trunk
        ? ['If it is a plug-in adapter, plug it back in.', 'If its name changed, pick it again in setup.']
        : ['Pick the port that goes to the field switch.'],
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
      detail: `The port it uses on the pFMS computer (${trunk}) has no link, so no robot can connect.`,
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
      detail: running.detail,
      steps: ['Fix what it says. pFMS tries again every 30 seconds.', 'If it makes no sense, restart pFMS.'],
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
      detail: address.detail,
      steps: address.fix ? [`${address.fix}.`] : ['Check the field-control part of setup, then restart pFMS.'],
      actions: address.fix ? [SETUP] : [SETUP, { kind: 'restart' }],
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
        ? `${reachable.detail}. Robots can't connect until pFMS reaches the radio.`
        : `pFMS gets no answer from ${probe.radioUrl}, so robots can't join the field Wi-Fi.`,
      steps: wrong
        ? ["Check the radio's address in setup."]
        : [
            'Check that the radio has power. After a power cut it takes about two minutes to start.',
            'Check the cable from the radio to the field switch.',
            'Moved or reset the radio? Check its address in setup.',
            'New field or new switch? The radio has to be on the untagged network of the port to the pFMS computer.',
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
      detail: firmware.detail,
      steps: ['Install PRACTICE or OFFSEASON firmware on the radio, from frc-radio.vivid-hosting.net.'],
      actions: [{ kind: 'open', href: '/admin', label: 'Open the admin page' }],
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
    title: 'A program some checks need is missing',
    detail: missing.map(([tool, breaks]) => `Without ${tool}, ${breaks} can't work.`).join(' '),
    steps: ['Have pFMS install it, or run the command below on the pFMS computer.'],
    command: aptInstallCommand(missing.map(([tool]) => tool)),
    actions: [{ kind: 'installTools' }],
  });
}

function serviceProblem(check: Find, found: Map<string, ProblemInput>): void {
  const unit = check('deployment', 'unit');
  if (!unit?.fix) return; // no answer either way
  const installable = unit.fix.includes('systemctl');
  found.set('setup:service', {
    severity: 'warning',
    title: "pFMS won't start by itself after a reboot",
    detail: unit.detail.replace(/ Install it below.*$/, ''),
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
      steps: ['Run the command below in the pFMS folder.'],
      command: files.fix,
      resolve,
    });
  }
}
