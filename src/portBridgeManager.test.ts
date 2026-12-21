import { beforeEach, afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { NetworkBackend } from './node-ip/index.js';
import { PortBridgeManager } from './portBridgeManager.js';

const net = {
  createVlan: async () => {},
  addBridgeMember: async () => {},
  setInterfaceUp: async () => {},
  setInterfaceDown: async () => {},
  deleteInterface: async () => {},
  setBridgeHairpin: async () => {},
  listInterfaces: async () => [],
} as unknown as NetworkBackend;

describe('PortBridgeManager', () => {
  let log: { mockRestore(): void };
  beforeEach(() => {
    log = spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  test("a team can't take a port while it is testing a robot", async () => {
    const ports = new PortBridgeManager(net, 'eno1', [{ name: 'Port A', vlanId: 101 }]);
    await ports.createStandalonePort(101);

    await expect(ports.bridgePort('slot1', 101)).rejects.toThrow('Port A is testing a robot');

    await ports.deleteStandalonePort(101);
    await ports.bridgePort('slot1', 101);
    expect(ports.getState().activeBridges).toEqual({ 101: 'slot1' });
  });
});
