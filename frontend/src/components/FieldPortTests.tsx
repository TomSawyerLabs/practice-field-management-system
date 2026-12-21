import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { StationNameList, type PortBridgeState, type StationName, type StationTestState } from '../../../src/types';
import {
  sendStationFirmwareUpdateRequest,
  sendStationRadioConfigureRequest,
  sendStationTestModeRequest,
  sendStationTestModeStop,
  useLatest,
  useMatchState,
  usePortBridgeState,
  useStationTestStates,
} from '../hooks/useBackend';
import { stationLabel } from '../utils/fieldIssues';
import { FieldPortTestPanel } from './FieldPortTestPanel';
import { OperatorOnly } from './OperatorAccess';

const NOT_ON_FIELD = 'Not on the field';

/** Separate buttons, since joined ones lose a border where the row wraps. */
const CHOICES = {
  flexWrap: 'wrap',
  gap: 1,
  mb: 1.5,
  '& .MuiToggleButtonGroup-grouped, & .MuiToggleButtonGroup-grouped.Mui-disabled': {
    m: 0,
    border: 1,
    borderColor: 'divider',
    borderRadius: 1,
  },
};

/**
 * Tests a robot plugged into one of the field's own ports. The station only
 * says whose settings the radio is compared with, so a robot that isn't on the
 * field takes a station nobody has.
 */
export function FieldPortTests({ divider = false }: { divider?: boolean }) {
  const ports = usePortBridgeState();
  const tests = useStationTestStates();
  const latest = useLatest();
  const matchState = useMatchState();

  if (!ports || ports.ports.length === 0) return null;

  const statuses = latest?.radioUpdate?.stationStatuses;
  const nameOf = (station: StationName) =>
    statuses?.[station]?.ssid ? stationLabel({ latest, matchState }, station) : NOT_ON_FIELD;
  const running = StationNameList.map(station => tests[station]).filter(test => test !== undefined);
  const free = StationNameList.filter(station => !tests[station]);
  const onField = free.filter(station => statuses?.[station]?.ssid);
  const spare = free.find(station => !statuses?.[station]?.ssid);

  return (
    <Box sx={{ my: 3, ...(divider && { pt: 2, borderTop: 1, borderColor: 'divider' }) }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Test on a field port
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Plug the robot into a field port. That port is cut off from the field during the test.
      </Typography>
      <OperatorOnly>
        {running.map(test => (
          <FieldPortTestPanel
            key={test.station}
            testState={test}
            robot={nameOf(test.station)}
            onStop={() => sendStationTestModeStop(test.station)}
            onConfigureRadio={(...radio) => sendStationRadioConfigureRequest(test.station, ...radio)}
            onUpdateFirmware={(...keys) => sendStationFirmwareUpdateRequest(test.station, ...keys)}
          />
        ))}
        <StartTest
          ports={ports}
          running={running}
          robots={[...onField, ...(spare ? [spare] : [])].map(station => ({ station, name: nameOf(station) }))}
          nameOf={nameOf}
        />
      </OperatorOnly>
    </Box>
  );
}

function StartTest({
  ports,
  running,
  robots,
  nameOf,
}: {
  ports: PortBridgeState;
  running: StationTestState[];
  robots: { station: StationName; name: string }[];
  nameOf: (station: StationName) => string;
}) {
  const [pickedPort, setPickedPort] = useState<number | null>(null);
  const [pickedRobot, setPickedRobot] = useState<StationName | null>(null);

  const choices = ports.ports.map(port => {
    const team = ports.activeBridges[port.vlanId];
    const testing = running.some(test => test.portVlanId === port.vlanId);
    return { ...port, usedBy: testing ? 'testing' : team ? `used by ${nameOf(team)}` : null };
  });
  const freePorts = choices.filter(port => !port.usedBy);
  if (freePorts.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        Every field port is in use.
      </Typography>
    );
  }

  // Someone else can take a port or a team while this page is open.
  const only = <T,>(items: T[]) => (items.length === 1 ? items[0] : undefined);
  const port = freePorts.find(p => p.vlanId === pickedPort) ?? only(freePorts);
  const robot = robots.find(r => r.station === pickedRobot) ?? only(robots);

  return (
    <>
      {running.length > 0 && (
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
          Start another test
        </Typography>
      )}
      <Typography id="field-port-label" variant="body2" sx={{ mb: 0.5 }}>
        Port
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        color="primary"
        aria-labelledby="field-port-label"
        value={port?.vlanId ?? null}
        onChange={(_, value: number | null) => value !== null && setPickedPort(value)}
        sx={CHOICES}
      >
        {choices.map(p => (
          <ToggleButton key={p.vlanId} value={p.vlanId} disabled={!!p.usedBy} sx={{ textTransform: 'none', px: 2 }}>
            {p.usedBy ? `${p.name} (${p.usedBy})` : p.name}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Typography id="field-port-team-label" variant="body2" sx={{ mb: 0.5 }}>
        Team (to check its Wi-Fi passphrases)
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        color="primary"
        aria-labelledby="field-port-team-label"
        value={robot?.station ?? null}
        onChange={(_, value: StationName | null) => value !== null && setPickedRobot(value)}
        sx={CHOICES}
      >
        {robots.map(r => (
          <ToggleButton key={r.station} value={r.station} sx={{ textTransform: 'none', px: 2 }}>
            {r.name}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Box>
        <Button
          variant="contained"
          disabled={!port || !robot}
          onClick={() => {
            if (!port || !robot) return;
            sendStationTestModeRequest(robot.station, port.vlanId);
            setPickedPort(null);
            setPickedRobot(null);
          }}
        >
          Start test
        </Button>
      </Box>
    </>
  );
}
