import { useEffect, useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { isStandInTeam, type TeamAuthAdminState } from '../../../src/types';
import {
  sendAdminPushSubscribe,
  sendAdminPushUnsubscribe,
  sendTeamAuthDecide,
  sendTeamAuthIssue,
  sendTeamAuthReset,
  sendTeamAuthRevokeDevice,
  sendTeamAuthSetLock,
  sendUpdateSetupSettings,
  useIssuedTeamPassword,
  useSetupConfig,
  useTeamAuthAdmin,
} from '../hooks/useBackend';
import { copyText } from '../utils/copyText';
import { deviceLabel, urlBase64ToUint8Array } from './NudgeSettings';
import { seenText } from './TeamLogin';

/**
 * /admin → Access: teams that set a password, their logged-in devices, and
 * the network lock. Admin resets a forgotten password here; the team then
 * sets a new one from its page. Also where "Forgot password" alerts go, and
 * where a field where teams might interfere with each other requires every
 * team to log in, and gives out their passwords.
 */
export function TeamLoginsSection() {
  const state = useTeamAuthAdmin();
  const setup = useSetupConfig();
  const [confirmReset, setConfirmReset] = useState<number | null>(null);
  const lease = setup?.config.settings.guestLeaseHours ?? 24;
  const [leaseText, setLeaseText] = useState(String(lease));
  useEffect(() => setLeaseText(String(lease)), [lease]);

  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState('');
  /** The team being given a password that already has one: asks first. */
  const [replacing, setReplacing] = useState<number | null>(null);

  if (!state) return null;
  const givePassword = (team: number) => {
    if (state.teams.some(t => t.team === team)) {
      setReplacing(team);
      return;
    }
    sendTeamAuthIssue(team);
  };
  const idleHours = state.idleMs / 3600_000;
  // Teams at the field first, so nobody scrolls the whole list to find them.
  const byTeam = new Map(state.teams.map(t => [t.team, t]));
  const hereNow = state.hereNow.flatMap(team => byTeam.get(team) ?? []);
  const others = state.teams.filter(t => !state.hereNow.includes(t.team));

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent>
        <Typography variant="h5" sx={{ mb: 1 }}>
          Team Logins
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {state.loginRequired
            ? "Every team logs in with its password to reach its robots and change its settings. You give out each team's first one; the team can change it once it's logged in. "
            : "A team may set a password on its page (Network tab). Then only its logged-in devices can change its Wi-Fi and settings, and it can lock its robots' network to its own laptops. "}
          Devices stay logged in for a year after their last visit. A team that forgot its password asks to be let in,
          and the request shows up here.
        </Typography>

        <AccessRequests requests={state.requests} />

        <LoginRequirement state={state} onGive={givePassword} />
        <GivePassword state={state} replacing={replacing} setReplacing={setReplacing} onGive={givePassword} />

        <Divider sx={{ my: 2 }} />

        {state.teams.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            No team has a password.
          </Typography>
        )}

        {hereNow.length > 0 && (
          <>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>
              Here now
            </Typography>
            {hereNow.map(t => (
              <TeamRow
                key={t.team}
                team={t}
                confirmReset={confirmReset}
                setConfirmReset={setConfirmReset}
                onGive={state.loginRequired ? givePassword : undefined}
              />
            ))}
          </>
        )}

        {others.length > 0 && (
          <>
            {!showAll ? (
              <Button size="small" onClick={() => setShowAll(true)}>
                {hereNow.length ? `Other teams with a password (${others.length})` : `Show all ${others.length} teams`}
              </Button>
            ) : (
              <>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  <Typography variant="subtitle1">{hereNow.length ? 'Other teams' : 'All teams'}</Typography>
                  <TextField
                    size="small"
                    placeholder="Team number"
                    value={search}
                    onChange={e => setSearch(e.target.value.replace(/\D/g, ''))}
                    inputProps={{ inputMode: 'numeric' }}
                    sx={{ width: 140 }}
                  />
                  <Button size="small" sx={{ ml: 'auto' }} onClick={() => setShowAll(false)}>
                    Hide
                  </Button>
                </Box>
                {others
                  .filter(t => !search || String(t.team).includes(search))
                  .map(t => (
                    <TeamRow
                      key={t.team}
                      team={t}
                      confirmReset={confirmReset}
                      setConfirmReset={setConfirmReset}
                      onGive={state.loginRequired ? givePassword : undefined}
                    />
                  ))}
              </>
            )}
          </>
        )}

        <Divider sx={{ my: 2 }} />

        <Typography variant="subtitle1" sx={{ mb: 1 }}>
          Network lock
        </Typography>
        {!state.lockAvailable && (
          <Alert severity="info" sx={{ mb: 1 }}>
            This field doesn&apos;t manage the team VLANs (no trunk interface), so teams can&apos;t lock their networks.
          </Alert>
        )}
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <TextField
            size="small"
            label="Guest Wi-Fi DHCP lease"
            value={leaseText}
            onChange={e => setLeaseText(e.target.value)}
            onBlur={() => {
              const hours = Number(leaseText);
              if (hours >= 0.5 && hours <= 720 && hours !== lease) sendUpdateSetupSettings({ guestLeaseHours: hours });
              else setLeaseText(String(lease));
            }}
            InputProps={{ endAdornment: <InputAdornment position="end">hours</InputAdornment> }}
            sx={{ width: 220 }}
          />
          <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 240 }}>
            A locked team&apos;s laptop is let through at its current address until{' '}
            {Number.isInteger(idleHours) ? idleHours : idleHours.toFixed(1)} hours (the lease) pass with no traffic from
            it: as long as the router keeps that address for it. Set this to the lease your guest network&apos;s router
            hands out.
          </Typography>
        </Box>

        <Divider sx={{ my: 2 }} />

        <ForgotPasswordAlerts
          slackConfigured={state.slackConfigured}
          pushDevices={state.pushDevices}
          vapidPublicKey={state.vapidPublicKey}
        />
      </CardContent>
    </Card>
  );
}

type AdminTeam = TeamAuthAdminState['teams'][number];

/** Devices asking to be let in without the password: approve or deny. */
function AccessRequests({ requests }: { requests: TeamAuthAdminState['requests'] }) {
  if (!requests.length) return null;
  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="subtitle1" sx={{ mb: 1 }}>
        Asking to be let in
      </Typography>
      {requests.map(r => (
        <Alert
          key={r.id}
          severity="warning"
          sx={{ mb: 1, alignItems: 'center' }}
          action={
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button size="small" variant="contained" color="success" onClick={() => sendTeamAuthDecide(r.id, true)}>
                Let in
              </Button>
              <Button size="small" color="inherit" onClick={() => sendTeamAuthDecide(r.id, false)}>
                Deny
              </Button>
            </Box>
          }
        >
          <strong>
            <a href={`/${r.team}`} target="_blank" rel="noreferrer">
              Team {r.team}
            </a>
          </strong>
          {r.note ? ` · "${r.note}"` : ''} · {r.deviceName} at {r.address} · {seenText(r.createdAt)}
        </Alert>
      ))}
    </Box>
  );
}

/** Whether robots take a login at all: each team's choice, or every team's. */
function LoginRequirement({ state, onGive }: { state: TeamAuthAdminState; onGive: (team: number) => void }) {
  const [confirming, setConfirming] = useState(false);
  const why = !state.lockAvailable
    ? "This field doesn't manage the team VLANs (no trunk interface), so it can't keep laptops off robots."
    : !state.passphraseSet
      ? 'Set an admin passphrase first. Without one, anyone could undo this.'
      : null;
  const teams = state.needPassword.map(t => `Team ${t}`).join(', ');

  return (
    <Box sx={{ mb: 2 }}>
      <Typography id="robot-access-label" variant="subtitle1" sx={{ mb: 1 }}>
        Who can reach a robot
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        color="primary"
        aria-labelledby="robot-access-label"
        value={state.loginRequired}
        onChange={(_, required: boolean | null) => {
          // Null is a click on the current choice: never mind.
          if (required) setConfirming(true);
          else if (required === null) setConfirming(false);
          else sendUpdateSetupSettings({ teamLoginRequired: false });
        }}
      >
        <ToggleButton value={false} sx={{ textTransform: 'none', px: 2 }}>
          Anyone at the field
        </ToggleButton>
        <ToggleButton value={true} disabled={!!why && !state.loginRequired} sx={{ textTransform: 'none', px: 2 }}>
          Only its team&apos;s laptops
        </ToggleButton>
      </ToggleButtonGroup>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {state.loginRequired
          ? "A laptop has to be logged in as a robot's team to reach or drive it, Driver Stations included. Stop buttons still work for everyone."
          : "A team with a password can still keep its robots to its own laptops. Where teams might interfere with each other, make every team log in: to reach its robots, and to change its settings. You give out each team's first password."}
        {why && !state.loginRequired && ` ${why}`}
      </Typography>

      {confirming && !state.loginRequired && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          Any laptop that isn&apos;t logged in loses its robot right away, even in a match. Stop buttons still work for
          everyone. A team with no password can&apos;t reach its robots or change its settings until you give it one.
          {state.needPassword.length > 0 && ` On the field with none: ${teams}. Give each one a password first, below.`}
          <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
            <Button
              size="small"
              variant="contained"
              color="warning"
              onClick={() => {
                sendUpdateSetupSettings({ teamLoginRequired: true });
                setConfirming(false);
              }}
            >
              Make every team log in
            </Button>
            <Button size="small" color="inherit" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </Box>
        </Alert>
      )}

      {state.loginRequired && state.needPassword.length > 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          On the field with no password, so nobody can reach their robots:
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
            {state.needPassword.map(team => (
              <Button key={team} size="small" variant="contained" onClick={() => onGive(team)}>
                Give Team {team} a password
              </Button>
            ))}
          </Box>
        </Alert>
      )}
      {state.loginRequired &&
        state.unlinkedSpares.map(robot => (
          <Alert key={robot} severity="warning" sx={{ mt: 1 }}>
            {robot} is a spare robot&apos;s number, and it isn&apos;t linked to a team, so nobody can reach it. Its team
            can link it on <a href={`/${robot}`}>{robot}&apos;s page</a>.
          </Alert>
        ))}
    </Box>
  );
}

/** Make a password for a team, and show it once. */
function GivePassword({
  state,
  replacing,
  setReplacing,
  onGive,
}: {
  state: TeamAuthAdminState;
  replacing: number | null;
  setReplacing: (team: number | null) => void;
  onGive: (team: number) => void;
}) {
  const [text, setText] = useState('');
  const [issued, dismiss] = useIssuedTeamPassword();
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [issued]);
  const team = Number(text);
  const spare = isStandInTeam(team);
  const old = state.teams.find(t => t.team === replacing);
  const devices = old?.devices.length ?? 0;
  const locked = state.loginRequired || !!old?.lock;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onGive(team);
    setText('');
  };

  return (
    <Box>
      <Typography variant="subtitle1" sx={{ mb: 1 }}>
        Give a team a password
      </Typography>
      <Box component="form" onSubmit={submit} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <TextField
          size="small"
          label="Team number"
          value={text}
          onChange={e => setText(e.target.value.replace(/\D/g, '').slice(0, 5))}
          error={spare}
          helperText={spare ? 'A spare robot uses its own team’s password' : undefined}
          slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }}
          sx={{ width: 180 }}
        />
        <Button type="submit" variant="outlined" disabled={!team || spare} sx={{ height: 40 }}>
          Make a password
        </Button>
      </Box>

      {replacing !== null && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          Team {replacing} already has a password. A new one replaces it
          {devices > 0 && ` and logs out its ${devices === 1 ? 'device' : `${devices} devices`}`}.
          {devices > 0 && locked && ' Its laptops lose its robots right away, until they log in again.'}
          <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
            <Button
              size="small"
              variant="contained"
              color="warning"
              onClick={() => {
                sendTeamAuthIssue(replacing);
                setReplacing(null);
              }}
            >
              Replace password
            </Button>
            <Button size="small" color="inherit" onClick={() => setReplacing(null)}>
              Cancel
            </Button>
          </Box>
        </Alert>
      )}

      {issued && (
        <Alert severity="success" sx={{ mt: 1 }}>
          Team {issued.team}&apos;s password:
          <Typography sx={{ fontFamily: 'monospace', fontSize: '1.5rem', fontWeight: 700, my: 0.5 }}>
            {issued.password}
          </Typography>
          Give it to the team in person. It won&apos;t be shown again.
          <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
            <Button
              size="small"
              variant="contained"
              color="success"
              onClick={async () => setCopied(await copyText(issued.password))}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button size="small" color="inherit" onClick={dismiss}>
              Done
            </Button>
          </Box>
        </Alert>
      )}
    </Box>
  );
}

function TeamRow({
  team: t,
  confirmReset,
  setConfirmReset,
  onGive,
}: {
  team: AdminTeam;
  confirmReset: number | null;
  setConfirmReset: (team: number | null) => void;
  /** Set when the field requires logins. A reset would leave the team locked
   *  out of its own robots until it got a new password, so give it one. */
  onGive?: (team: number) => void;
}) {
  return (
    <Box sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          <a href={`/${t.team}`} target="_blank" rel="noreferrer">
            Team {t.team}
          </a>
        </Typography>
        {t.lock && !onGive && <Chip size="small" color="primary" label="Network locked" />}
        <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
          {t.lock && !onGive && (
            <Button size="small" onClick={() => sendTeamAuthSetLock(t.team, false)}>
              Unlock network
            </Button>
          )}
          {onGive ? (
            <Button size="small" color="warning" onClick={() => onGive(t.team)}>
              New password
            </Button>
          ) : confirmReset === t.team ? (
            <>
              <Button
                size="small"
                color="error"
                variant="contained"
                onClick={() => {
                  sendTeamAuthReset(t.team);
                  setConfirmReset(null);
                }}
              >
                Reset: forget password, devices and lock
              </Button>
              <Button size="small" onClick={() => setConfirmReset(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="small" color="warning" onClick={() => setConfirmReset(t.team)}>
              Reset password
            </Button>
          )}
        </Box>
      </Box>
      {t.devices.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No devices logged in.
        </Typography>
      )}
      {t.devices.map(d => (
        <Box key={d.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 1 }}>
          <Typography variant="body2" sx={{ flexGrow: 1 }}>
            {d.name}
            <Typography component="span" variant="body2" color="text.secondary">
              {' · '}
              {d.address
                ? `${d.address}${d.addressSeenAt ? `, traffic ${seenText(d.addressSeenAt)}` : ''}`
                : 'not let through anywhere'}
              {' · '}visited {seenText(d.lastSeenAt)}
            </Typography>
          </Typography>
          <Button size="small" onClick={() => sendTeamAuthRevokeDevice(t.team, d.id)}>
            Log out
          </Button>
        </Box>
      ))}
    </Box>
  );
}

function ForgotPasswordAlerts({
  slackConfigured,
  pushDevices,
  vapidPublicKey,
}: {
  slackConfigured: boolean;
  pushDevices: { endpoint: string; label?: string; addedAt: number }[];
  vapidPublicKey?: string;
}) {
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext;

  useEffect(() => {
    if (!pushSupported) return;
    navigator.serviceWorker
      .getRegistration('/')
      .then(reg => reg?.pushManager.getSubscription())
      .then(sub => setThisDevice(sub?.endpoint ?? null))
      .catch(() => setThisDevice(null));
  }, [pushSupported]);

  const subscribed = !!thisDevice && pushDevices.some(d => d.endpoint === thisDevice);

  const enable = async () => {
    if (!vapidPublicKey) return;
    setBusy(true);
    setError(null);
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        setError('Notifications were not allowed. Allow them for this site in the browser settings.');
        return;
      }
      await navigator.serviceWorker.register('/sw.js');
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
        }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('Incomplete subscription');
      sendAdminPushSubscribe(
        { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
        deviceLabel(),
      );
      setThisDevice(json.endpoint);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box>
      <Typography variant="subtitle1" sx={{ mb: 0.5 }}>
        &quot;Forgot password&quot; alerts
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        When a team asks to be let in (Forgot password), the field tells admins in the Slack support channel
        {slackConfigured ? '' : ' (not set up)'} and with a push notification to each device below. The request shows up
        at the top of this card.
        {!slackConfigured && pushDevices.length === 0 && ' Right now nobody would hear: the team is told to find you.'}
      </Typography>
      {pushDevices.map(d => (
        <Box key={d.endpoint} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 1 }}>
          <Typography variant="body2" sx={{ flexGrow: 1 }}>
            {d.label ?? 'Device'}
            {d.endpoint === thisDevice && ' (this device)'}
          </Typography>
          <Button size="small" onClick={() => sendAdminPushUnsubscribe(d.endpoint)}>
            Remove
          </Button>
        </Box>
      ))}
      {pushSupported && vapidPublicKey && !subscribed && (
        <Button size="small" variant="outlined" onClick={enable} disabled={busy} sx={{ mt: 1 }}>
          Notify this device
        </Button>
      )}
      {!pushSupported && (
        <Typography variant="body2" color="text.secondary">
          Push needs the field&apos;s https address to add this device.
        </Typography>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
    </Box>
  );
}
