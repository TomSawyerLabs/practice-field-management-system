import { skippedInDryRun } from './dryRun.js';
import webpush from 'web-push';
import type { PushSubscriptionInput } from './types.js';
import { loadStore, saveStore } from './storeFiles.js';

export type PushPayload = { title: string; body: string; url?: string; tag?: string };

export type PushOutcome = 'ok' | 'gone' | 'failed';

/**
 * Web push for the team pages. VAPID keys are generated once and kept in
 * push-keys.json: a browser's subscription is bound to the public key, so
 * regenerating it would orphan every device. The subject is what push
 * services may contact if we misbehave — the field's public https address
 * when it has one, else a placeholder mailto.
 */
export class PushService {
  private keys: { publicKey: string; privateKey: string } | null = null;

  constructor(
    private readonly keysPath = process.env.PUSH_KEYS_FILE ?? 'push-keys.json',
    private readonly subject: () => string | undefined = () => undefined,
  ) {
    this.load();
  }

  isAvailable(): boolean {
    return this.keys !== null;
  }

  get publicKey(): string | null {
    return this.keys?.publicKey ?? null;
  }

  async send(subscription: PushSubscriptionInput, payload: PushPayload): Promise<PushOutcome> {
    if (!this.keys) return 'failed';
    if (skippedInDryRun(`send a push notification: ${JSON.stringify(payload)}`)) return 'ok';
    const subject = this.subject();
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), {
        vapidDetails: {
          subject: subject && /^https:\/\//.test(subject) ? subject : 'mailto:pfms@localhost',
          publicKey: this.keys.publicKey,
          privateKey: this.keys.privateKey,
        },
        TTL: 10 * 60,
      });
      return 'ok';
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      console.error('Push failed:', err instanceof Error ? err.message : err);
      return 'failed';
    }
  }

  private load(): void {
    loadStore(
      this.keysPath,
      {
        what: 'notification keys',
        lost: 'pFMS made new ones, so everyone who turned on notifications has to turn them on again.',
      },
      raw => {
        if (typeof raw?.publicKey !== 'string' || typeof raw.privateKey !== 'string') throw new Error('no keys in it');
        this.keys = { publicKey: raw.publicKey, privateKey: raw.privateKey };
      },
    );
    if (this.keys) return;
    this.keys = webpush.generateVAPIDKeys();
    if (saveStore(this.keysPath, 'notification keys', JSON.stringify(this.keys, null, 2), { mode: 0o600 })) {
      console.log(`Generated web push (VAPID) keys in ${this.keysPath}`);
    }
  }
}
