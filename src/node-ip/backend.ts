import type {
  InterfaceInfo,
  VlanOptions,
  AddAddressOptions,
  ArpingOptions,
  SysctlOptions,
  IptablesOptions,
  IpRuleOptions,
  IpRuleInfo,
  RouteOptions,
  ForwardCounter,
  IptablesRuleInfo,
  ChainRuleCounter,
} from './types.js';

/** OS-agnostic network management backend */
export interface NetworkBackend {
  /** Create a VLAN sub-interface. No-op if it already exists with matching config. */
  createVlan(opts: VlanOptions): Promise<void>;

  /** Delete a network interface. No-op if it does not exist. */
  deleteInterface(name: string): Promise<void>;

  /** Set an interface administratively up. */
  setInterfaceUp(name: string): Promise<void>;

  /** Set an interface administratively down. */
  setInterfaceDown(name: string): Promise<void>;

  /** Add an IP address to an interface. No-op if already present. */
  addAddress(opts: AddAddressOptions): Promise<void>;

  /** Remove an IP address from an interface. No-op if not present. */
  removeAddress(opts: AddAddressOptions): Promise<void>;

  /** Flush all addresses from an interface. */
  flushAddresses(interfaceName: string): Promise<void>;

  /** List all interfaces, or a single interface by name. */
  listInterfaces(name?: string): Promise<InterfaceInfo[]>;

  /** Check whether an interface exists. */
  interfaceExists(name: string): Promise<boolean>;

  /** ARP-based duplicate address detection. Returns true if another host has the IP. */
  arping(opts: ArpingOptions): Promise<boolean>;

  /** Set a sysctl value. */
  setSysctl(opts: SysctlOptions): Promise<void>;

  /** Get a sysctl value. */
  getSysctl(key: string): Promise<string>;

  /** Run an iptables rule operation. Uses -C (check) for idempotent -A (append). */
  iptables(opts: IptablesOptions): Promise<void>;

  /** Delete all iptables rules whose comment starts with the given prefix,
   *  but not those starting with `exceptPrefix`. */
  flushRulesByComment(commentPrefix: string, exceptPrefix?: string): Promise<void>;

  /** List the iptables rules whose comment starts with the given prefix. */
  listRulesByComment(commentPrefix: string): Promise<IptablesRuleInfo[]>;

  /** Delete a rule that listRulesByComment found. */
  deleteRule(rule: IptablesRuleInfo): Promise<void>;

  /**
   * Replace a chain's rules in one step (iptables-restore --noflush), creating
   * the chain if it's missing. Nothing passing through it ever sees it half
   * written. Each rule is its arguments after `-A <chain>`. Counters restart.
   */
  replaceChain(table: string, chain: string, rules: string[][]): Promise<void>;

  /** Empty and remove a chain. No-op if it doesn't exist. Remove every jump
   *  to it first, or the kernel refuses. */
  deleteChain(table: string, chain: string): Promise<void>;

  /** Names of the chains in a table that start with the prefix. */
  listChains(table: string, prefix: string): Promise<string[]>;

  /** A chain's rules with their packet counters, in order. Empty if missing. */
  chainCounters(table: string, chain: string): Promise<ChainRuleCounter[]>;

  /** Get packet/byte counters for FORWARD rules matching the comment prefix. */
  getForwardCounters(commentPrefix: string): Promise<ForwardCounter[]>;

  /** List all IP policy routing rules currently in the kernel. */
  listIpRules(): Promise<IpRuleInfo[]>;

  /** Add an IP policy routing rule. No-op if already exists. */
  addIpRule(opts: IpRuleOptions): Promise<void>;

  /** Remove an IP policy routing rule. No-op if not present. */
  removeIpRule(opts: IpRuleOptions): Promise<void>;

  /** Add a route to a specific routing table. No-op if already exists. */
  addRoute(opts: RouteOptions): Promise<void>;

  /** Remove a route from a specific routing table. No-op if not present. */
  removeRoute(opts: RouteOptions): Promise<void>;

  /** Create a Linux bridge interface. No-op if it already exists. */
  createBridge(name: string): Promise<void>;

  /** Add an interface as a member of a bridge. */
  addBridgeMember(bridge: string, member: string): Promise<void>;

  /** Remove an interface from its bridge (set nomaster). */
  removeBridgeMember(bridge: string, member: string): Promise<void>;

  /** Enable or disable hairpin (reflective relay) mode on a bridge member.
   *  Required when two VLAN sub-interfaces of the same physical NIC are
   *  bridged together — without hairpin the bridge drops frames that would
   *  exit the same physical port they entered. */
  setBridgeHairpin(member: string, enabled: boolean): Promise<void>;
}
