import type { PushDevice } from './teamPrefsStore.js';
import { isPushSubscriptionInput, type PushSubscriptionInput } from './types.js';
import { loadStore, saveStore } from './storeFiles.js';

const MAX_DEVICES = 20;

/**
 * Devices field admins subscribed on /admin for web push: where a team's
 * "Forgot password" goes, besides the Slack support channel. Persisted in
 * admin-push.json. The endpoints only let this server send to those devices.
 */
export class AdminPushStore {
  private devices: PushDevice[] = [];

  constructor(private readonly filePath = process.env.ADMIN_PUSH_FILE ?? 'admin-push.json') {
    this.load();
  }

  list(): PushDevice[] {
    return this.devices.map(d => ({ ...d, keys: { ...d.keys } }));
  }

  add(subscription: PushSubscriptionInput, label?: string): void {
    this.devices = this.devices.filter(d => d.endpoint !== subscription.endpoint);
    this.devices.push({ endpoint: subscription.endpoint, keys: { ...subscription.keys }, addedAt: Date.now(), label });
    if (this.devices.length > MAX_DEVICES) this.devices = this.devices.slice(-MAX_DEVICES);
    this.persist();
  }

  remove(endpoint: string): void {
    const before = this.devices.length;
    this.devices = this.devices.filter(d => d.endpoint !== endpoint);
    if (this.devices.length !== before) this.persist();
  }

  private load(): void {
    loadStore(
      this.filePath,
      {
        what: 'browsers that get admin notifications',
        lost: 'Nobody gets admin notifications until they turn them on again.',
      },
      raw => {
        if (!Array.isArray(raw)) throw new Error('not a list');
        this.devices = (raw.filter(isPushSubscriptionInput) as Partial<PushDevice>[] as PushDevice[]).map(d => ({
          endpoint: d.endpoint,
          keys: { ...d.keys },
          addedAt: typeof d.addedAt === 'number' ? d.addedAt : Date.now(),
          label: typeof d.label === 'string' ? d.label : undefined,
        }));
      },
    );
  }

  private persist(): void {
    saveStore(this.filePath, 'browsers that get admin notifications', JSON.stringify(this.devices, null, 2), {
      mode: 0o600,
    });
  }
}
