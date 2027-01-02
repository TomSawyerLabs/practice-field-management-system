import { problems } from './problems.js';
import { skippedInDryRun } from './dryRun.js';
import { WebClient } from '@slack/web-api';
import { SocketModeClient } from '@slack/socket-mode';
import { emojify } from 'node-emoji';
import type { SupportIssue, SlackConfigState } from './types.js';
import { loadStore, saveStore } from './storeFiles.js';

const DEFAULT_CONFIG_FILE = 'slack-config.json';

interface StoredSlackConfig {
  botToken: string;
  appToken: string;
  channelId: string;
  channelName?: string;
}

/**
 * Bridges support system to a Slack channel.
 * Each chat session becomes a single Slack thread.
 * Issues are posted as formatted messages.
 */
const OPEN_SLACK = { kind: 'open', href: '/admin#scoring', label: 'Open Slack settings' } as const;

export class SlackBridge {
  private web: WebClient | null = null;
  private socketMode: SocketModeClient | null = null;
  private config: StoredSlackConfig | null = null;
  private configFilePath: string;
  private connected = false;
  private lastError: string | undefined;
  private listeners: ((state: SlackConfigState) => void)[] = [];
  /** Cached custom workspace emoji: name → image URL or "alias:target". */
  private customEmoji = new Map<string, string>();
  private emojiRefreshTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * Called when a message is received from Slack in a support thread.
   * The handler should forward it to the appropriate WebSocket client.
   */
  onSlackMessage:
    | ((threadTs: string, senderName: string, text: string, files?: { url: string; mimetype: string }[]) => void)
    | null = null;

  /**
   * Called for every top-level message a person posts in the support
   * channel (not threads, edits or bots). Used for requests made of the bot
   * in the open, such as a field snapshot.
   */
  onChannelMessage: ((msg: { user: string; text: string; ts: string }) => void) | null = null;
  /** The bot's own user id, for spotting a mention of it. */
  private botUserId: string | undefined;

  constructor(configFilePath?: string) {
    this.configFilePath = configFilePath ?? process.env.SLACK_CONFIG_FILE ?? DEFAULT_CONFIG_FILE;
    this.loadConfig();
    if (this.config) {
      this.connect().catch(err => {
        console.warn('Failed to connect to Slack on startup:', err.message);
      });
    }
  }

  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  /** Whether Slack is configured (has tokens). */
  isConfigured(): boolean {
    return this.config !== null;
  }

  /** Whether Slack is currently connected. */
  isConnected(): boolean {
    return this.connected;
  }

  // ── Configuration ───────────────────────────────────────────────────

  async saveConfig(botToken: string, appToken: string, channelId: string): Promise<void> {
    // Validate tokens by making a test API call
    const testClient = new WebClient(botToken);

    let channelName: string | undefined;
    try {
      const info = await testClient.conversations.info({ channel: channelId });
      channelName = (info.channel as { name?: string })?.name;
    } catch (err) {
      throw new Error(`Failed to access channel ${channelId}: ${(err as Error).message}`);
    }

    this.config = { botToken, appToken, channelId, channelName };
    this.persistConfig();

    // Reconnect with new config
    problems.clear('slack:connect');
    problems.clear('slack:post');
    await this.disconnect();
    await this.connect();

    this.notifyListeners();
  }

  /** Disconnect for good, and forget the tokens. */
  async forget(): Promise<void> {
    this.config = null;
    this.lastError = undefined;
    saveStore(this.configFilePath, 'Slack settings', '{}');
    await this.disconnect();
    problems.clear('slack:connect');
    problems.clear('slack:post');
    this.notifyListeners();
  }

  async testConnection(): Promise<{ ok: boolean; error?: string; channelName?: string }> {
    if (!this.config) return { ok: false, error: 'Slack not configured' };

    try {
      const client = new WebClient(this.config.botToken);
      const authResult = await client.auth.test();
      if (!authResult.ok) return { ok: false, error: 'Auth test failed' };

      const channelInfo = await client.conversations.info({ channel: this.config.channelId });
      const channelName = (channelInfo.channel as { name?: string })?.name;

      return { ok: true, channelName };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  // ── Connection ──────────────────────────────────────────────────────

  private async connect(): Promise<void> {
    if (!this.config) return;
    if (skippedInDryRun('connect to Slack (nothing will be posted)')) return;

    try {
      this.web = new WebClient(this.config.botToken);
      // Who we are, so a mention of the bot can be recognised. Not needed
      // for anything else, so a failure here is not a failed connection.
      this.web.auth
        .test()
        .then(r => (this.botUserId = r.user_id))
        .catch(() => undefined);

      // Start Socket Mode for receiving messages
      this.socketMode = new SocketModeClient({
        appToken: this.config.appToken,
        // Reconnect automatically
      });

      // Listen for message events in our channel
      this.socketMode.on('message', async ({ event, ack }) => {
        await ack();
        this.handleSlackMessage(event);
      });

      this.socketMode.on('connected', () => {
        console.log('Slack Socket Mode connected');
        this.connected = true;
        this.lastError = undefined;
        problems.clear('slack:connect');
        this.notifyListeners();
        // Fetch/refresh custom emoji on every (re)connect
        this.fetchCustomEmoji();
      });

      const lost = () => {
        if (!this.connected) return;
        console.log('Slack Socket Mode disconnected');
        this.connected = false;
        // It reconnects by itself, usually within seconds.
        if (this.config) this.showConnectProblem('The connection was lost.', 5 * 60_000);
        this.notifyListeners();
      };
      // A connection that drops is only a 'close': the client starts over
      // without saying 'disconnected'.
      this.socketMode.on('close', lost);
      this.socketMode.on('disconnected', lost);

      // Without internet, start() goes on trying for hours before it fails.
      if (!problems.has('slack:connect')) this.showConnectProblem("Slack doesn't answer.", 60_000);
      await this.socketMode.start();

      // Refresh custom emoji periodically (every 30 minutes)
      clearInterval(this.emojiRefreshTimer ?? undefined);
      this.emojiRefreshTimer = setInterval(() => this.fetchCustomEmoji(), 30 * 60 * 1000);
    } catch (err) {
      this.lastError = (err as Error).message;
      this.connected = false;
      console.error('Failed to connect Slack:', this.lastError);
      this.showConnectProblem(this.lastError, 60_000);
      // Nothing else would: the client only reconnects once it was connected.
      this.retryTimer = setTimeout(() => {
        void this.disconnect().then(() => this.connect());
      }, 60_000);
      this.retryTimer.unref?.();
      this.notifyListeners();
    }
  }

  private showConnectProblem(why: string, after: number): void {
    const refused = /invalid_auth|not_authed|account_inactive|token_revoked|token_expired|not_allowed_token_type/.test(
      why,
    );
    problems.raise('slack:connect', {
      severity: 'warning',
      after,
      title: "Slack isn't connected",
      detail: `Help requests and messages from the field don't reach Slack. ${refused ? 'Slack turned down the tokens' : 'The error'}: ${why}`,
      steps: refused
        ? [
            'On the admin page, under Scoring & integrations, open the setup wizard in Slack Integration.',
            'Enter new tokens, and press Save & Connect.',
          ]
        : ['Check that the pFMS computer has internet.'],
      ...(!refused && { note: 'pFMS keeps trying.' }),
      actions: [OPEN_SLACK],
      resolve: { label: 'Stop using Slack', run: () => this.forget() },
    });
  }

  /** A message Slack turned down, which every later one will be too. Anything
   *  else (no internet) is the connection's problem. */
  private postFailed(what: string, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Slack ${what} failed:`, message);
    const code = (err as { data?: { error?: string } }).data?.error;
    if (!code || code === 'ratelimited') return;
    problems.raise('slack:post', {
      severity: 'warning',
      title: 'Slack is turning down messages from the field',
      detail: `Help requests and messages from the field don't reach Slack. The error: ${message}`,
      steps: [
        /channel|archived/.test(code)
          ? 'Check that the support channel still exists, and invite the pFMS app to it.'
          : 'Check what the pFMS app is allowed to do in Slack. Then connect it again on the admin page, under Scoring & integrations.',
      ],
      actions: [OPEN_SLACK],
      resolve: { label: 'Stop using Slack', run: () => this.forget() },
    });
  }

  private async disconnect(): Promise<void> {
    clearTimeout(this.retryTimer);
    if (this.emojiRefreshTimer) {
      clearInterval(this.emojiRefreshTimer);
      this.emojiRefreshTimer = null;
    }
    if (this.socketMode) {
      try {
        await this.socketMode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.socketMode = null;
    }
    this.web = null;
    this.connected = false;
  }

  // ── Emoji Resolution ─────────────────────────────────────────────────

  /** Fetch all custom workspace emoji and cache them. */
  private async fetchCustomEmoji(): Promise<void> {
    if (!this.web) return;
    try {
      const result = await this.web.emoji.list();
      const emoji = (result as { emoji?: Record<string, string> }).emoji;
      if (emoji) {
        this.customEmoji.clear();
        for (const [name, value] of Object.entries(emoji)) {
          this.customEmoji.set(name, value);
        }
        console.log(`Cached ${this.customEmoji.size} custom Slack emoji`);
      }
    } catch (err) {
      console.warn('Failed to fetch custom emoji:', (err as Error).message);
    }
  }

  /**
   * Resolve a custom emoji name to its image URL, following alias chains.
   * Returns the image URL, or null if not found.
   */
  private resolveCustomEmoji(name: string): string | null {
    let current = name;
    for (let depth = 0; depth < 5; depth++) {
      const value = this.customEmoji.get(current);
      if (!value) return null;
      if (value.startsWith('alias:')) {
        current = value.slice(6);
        // The alias target might be a standard emoji — try emojify
        const standard = emojify(`:${current}:`);
        if (standard !== `:${current}:`) return null; // It's a standard emoji, emojify already handled it
        continue;
      }
      // It's an image URL
      return value;
    }
    return null;
  }

  /**
   * Convert Slack emoji codes in text to Unicode or image markers.
   * Standard emoji → Unicode via emojify().
   * Custom emoji → `<emoji:URL>` markers for frontend rendering.
   */
  resolveEmoji(text: string): string {
    // First pass: convert standard emoji
    let result = emojify(text);

    // Second pass: resolve remaining :name: patterns (custom emoji)
    result = result.replace(/:([a-zA-Z0-9_+\-]+):/g, (match, name) => {
      const url = this.resolveCustomEmoji(name);
      if (url) return `<emoji:${url}>`;
      return match; // Leave unresolved codes as-is
    });

    return result;
  }

  // ── Posting ─────────────────────────────────────────────────────────

  /**
   * Post a plain mrkdwn message to the configured support channel.
   * Returns false when Slack isn't configured/connected yet or the post fails.
   */
  async postToChannel(text: string): Promise<boolean> {
    if (!this.web || !this.config) return false;
    try {
      await this.web.chat.postMessage({ channel: this.config.channelId, text, unfurl_links: false });
      problems.clear('slack:post');
      return true;
    } catch (err) {
      this.postFailed('postToChannel', err);
      return false;
    }
  }

  getBotUserId(): string | undefined {
    return this.botUserId;
  }

  /** Reply under a message in the support channel. */
  async replyInThread(threadTs: string, text: string): Promise<boolean> {
    if (!this.web || !this.config) return false;
    try {
      await this.web.chat.postMessage({ channel: this.config.channelId, thread_ts: threadTs, text });
      return true;
    } catch (err) {
      this.postFailed('replyInThread', err);
      return false;
    }
  }

  /** Post an image under a message in the support channel, with a comment. */
  async uploadImageInThread(
    threadTs: string,
    image: Buffer,
    filename: string,
    title: string,
    comment: string,
  ): Promise<boolean> {
    if (!this.web || !this.config) return false;
    try {
      await this.web.filesUploadV2({
        channel_id: this.config.channelId,
        thread_ts: threadTs,
        file: image,
        filename,
        title,
        initial_comment: comment,
      });
      return true;
    } catch (err) {
      this.postFailed('image upload', err);
      return false;
    }
  }

  /**
   * Post a mrkdwn message to any conversation the bot can write to (a team's
   * channel or a DM opened with openGroupDm). Returns false when Slack isn't
   * connected or the post fails.
   */
  async postTo(channelId: string, text: string): Promise<boolean> {
    if (!this.web || !this.config) return false;
    try {
      await this.web.chat.postMessage({ channel: channelId, text, unfurl_links: false, unfurl_media: false });
      return true;
    } catch (err) {
      console.warn(`Slack postTo ${channelId} failed:`, (err as Error).message);
      return false;
    }
  }

  /**
   * Everyone in the workspace on a team, judged from their Slack names: the
   * pfms-support convention is a team number in the display or real name —
   * "Mark 5940", "Aidan Honnold (5940)", "Stephan Massalt (971/9584)",
   * "Christina Lee (Team 6036)". Any run of 1–5 digits bounded by
   * non-digits in the display name, real name or title counts; the
   * username is ignored (people use their student ID there). The directory
   * is cached for an hour. Needs `users:read`.
   */
  async findTeamMembers(teamNumber: number): Promise<{ id: string; name: string }[]> {
    const directory = await this.userDirectory();
    const out: { id: string; name: string }[] = [];
    for (const u of directory) {
      if (u.teams.has(teamNumber)) out.push({ id: u.id, name: u.name });
    }
    return out;
  }

  private directoryCache: { at: number; users: { id: string; name: string; teams: Set<number> }[] } | null = null;

  private async userDirectory(): Promise<{ id: string; name: string; teams: Set<number> }[]> {
    if (this.directoryCache && Date.now() - this.directoryCache.at < 60 * 60 * 1000) return this.directoryCache.users;
    if (!this.web) return this.directoryCache?.users ?? [];
    const users: { id: string; name: string; teams: Set<number> }[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.web.users.list({ limit: 1000, cursor });
      for (const m of page.members ?? []) {
        if (!m.id || m.deleted || m.is_bot || m.id === 'USLACKBOT') continue;
        const p = m.profile ?? {};
        const teams = teamNumbersIn([p.display_name, p.real_name, m.real_name, p.title]);
        if (teams.size === 0) continue;
        users.push({ id: m.id, name: p.real_name ?? m.real_name ?? m.name ?? m.id, teams });
      }
      cursor = page.response_metadata?.next_cursor || undefined;
    } while (cursor);
    this.directoryCache = { at: Date.now(), users };
    return users;
  }

  /**
   * Post an issue report to the Slack channel.
   * Returns the thread timestamp for future replies.
   */
  async postIssue(issue: SupportIssue): Promise<string | null> {
    if (!this.web || !this.config) return null;

    try {
      const blocks = [
        {
          type: 'header' as const,
          text: { type: 'plain_text' as const, text: `🐛 Issue Report: ${issue.id}` },
        },
        {
          type: 'section' as const,
          fields: [
            { type: 'mrkdwn' as const, text: `*Trying to do:*\n${issue.tryingToDo || '_Not specified_'}` },
            { type: 'mrkdwn' as const, text: `*What happened:*\n${issue.actual || '_Not specified_'}` },
          ],
        },
        {
          type: 'section' as const,
          fields: [
            { type: 'mrkdwn' as const, text: `*Steps:*\n${issue.stepsPerformed || '_Not specified_'}` },
            { type: 'mrkdwn' as const, text: `*Expected:*\n${issue.expected || '_Not specified_'}` },
          ],
        },
        {
          type: 'context' as const,
          elements: [
            {
              type: 'mrkdwn' as const,
              text: `📍 ${issue.metadata.pageUrl} | 🖥️ ${issue.metadata.screenSize ?? 'unknown'} | 🌐 ${issue.metadata.clientIp ?? 'unknown'}`,
            },
          ],
        },
      ];

      const result = await this.web.chat.postMessage({
        channel: this.config.channelId,
        text: `Issue Report: ${issue.tryingToDo}`,
        blocks,
      });

      const threadTs = result.ts;

      // If there are recent logs, post them as a thread reply
      if (issue.recentLogs.length > 0) {
        const logText = issue.recentLogs.slice(-20).join('\n');
        await this.web.chat.postMessage({
          channel: this.config.channelId,
          thread_ts: threadTs,
          text: `📋 *Recent Logs:*\n\`\`\`${logText}\`\`\``,
        });
      }

      // If there's a screenshot, upload it as a thread reply
      if (issue.screenshotDataUrl && threadTs) {
        await this.uploadScreenshot(issue.screenshotDataUrl, threadTs, 'Issue screenshot');
      }

      return threadTs ?? null;
    } catch (err) {
      this.postFailed('help request', err);
      return null;
    }
  }

  /**
   * Start a chat thread in Slack for a support chat session.
   * Returns the thread timestamp.
   */
  async startChatThread(sessionId: string, issueId?: string, senderName?: string): Promise<string | null> {
    if (!this.web || !this.config) return null;

    try {
      const who = senderName ?? 'a user';
      const text = issueId ? `💬 Support chat from ${who} (issue ${issueId})` : `💬 Support chat from ${who}`;

      const result = await this.web.chat.postMessage({
        channel: this.config.channelId,
        text,
      });

      return result.ts ?? null;
    } catch (err) {
      this.postFailed('chat thread', err);
      return null;
    }
  }

  /**
   * Post a user's chat message as a reply in the Slack thread.
   */
  async postChatMessage(threadTs: string, senderName: string, text: string, screenshotDataUrl?: string): Promise<void> {
    if (!this.web || !this.config) return;

    try {
      await this.web.chat.postMessage({
        channel: this.config.channelId,
        thread_ts: threadTs,
        text: `*${senderName}:* ${text}`,
      });

      if (screenshotDataUrl) {
        await this.uploadScreenshot(screenshotDataUrl, threadTs, `Screenshot from ${senderName}`);
      }
    } catch (err) {
      this.postFailed('chat message', err);
    }
  }

  /**
   * Post a notification that a chat session has ended.
   */
  async postChatEnded(threadTs: string): Promise<void> {
    if (!this.web || !this.config) return;

    try {
      await this.web.chat.postMessage({
        channel: this.config.channelId,
        thread_ts: threadTs,
        text: '🔚 Support chat session ended.',
      });
    } catch (err) {
      this.postFailed('chat end', err);
    }
  }

  // ── Receiving ───────────────────────────────────────────────────────

  private handleSlackMessage(event: {
    type?: string;
    subtype?: string;
    channel?: string;
    thread_ts?: string;
    ts?: string;
    text?: string;
    user?: string;
    bot_id?: string;
    files?: { url_private?: string; mimetype?: string }[];
  }): void {
    // Only handle messages in our channel that are threaded replies
    if (!this.config) return;
    if (event.channel !== this.config.channelId) return;
    if (!event.thread_ts || event.thread_ts === event.ts) {
      // Top-level in the channel: something asked of the bot in the open.
      if (!event.bot_id && !event.subtype && event.user && event.text && event.ts) {
        this.onChannelMessage?.({ user: event.user, text: event.text, ts: event.ts });
      }
      return;
    }
    if (event.bot_id) return; // Ignore our own bot messages
    if (event.subtype === 'bot_message') return;

    const files = event.files?.map(f => ({
      url: f.url_private ?? '',
      mimetype: f.mimetype ?? 'application/octet-stream',
    }));

    // Look up the user's display name and convert Slack emoji codes
    this.resolveUserName(event.user ?? '').then(name => {
      const text = this.resolveEmoji(event.text ?? '');
      this.onSlackMessage?.(event.thread_ts!, name, text, files);
    });
  }

  private async resolveUserName(userId: string): Promise<string> {
    if (!this.web || !userId) return 'Admin';
    try {
      const info = await this.web.users.info({ user: userId });
      return (
        (info.user as { real_name?: string; name?: string })?.real_name ??
        (info.user as { name?: string })?.name ??
        'Admin'
      );
    } catch {
      return 'Admin';
    }
  }

  // ── Screenshots ─────────────────────────────────────────────────────

  private async uploadScreenshot(dataUrl: string, threadTs: string, title: string): Promise<void> {
    if (!this.web || !this.config) return;

    try {
      // Strip data URL prefix to get raw base64
      const base64Match = dataUrl.match(/^data:image\/\w+;base64,(.+)$/);
      if (!base64Match) return;

      const buffer = Buffer.from(base64Match[1], 'base64');

      await this.web.filesUploadV2({
        channel_id: this.config.channelId,
        thread_ts: threadTs,
        file: buffer,
        filename: 'screenshot.png',
        title,
      });
    } catch (err) {
      this.postFailed('screenshot upload', err);
    }
  }

  // ── State & Listeners ───────────────────────────────────────────────

  getState(): SlackConfigState {
    return {
      type: 'slackConfigState',
      configured: this.isConfigured(),
      connected: this.connected,
      channelName: this.config?.channelName,
      error: this.lastError,
    };
  }

  addListener(fn: (state: SlackConfigState) => void): () => void {
    this.listeners.push(fn);
    return () => {
      const idx = this.listeners.indexOf(fn);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  private notifyListeners(): void {
    const state = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (err) {
        console.error('Error in SlackBridge listener:', err);
      }
    }
  }

  // ── Persistence ─────────────────────────────────────────────────────

  private loadConfig(): void {
    loadStore(
      this.configFilePath,
      { what: 'Slack settings', lost: 'Slack is off until you connect it again on the admin page.' },
      (parsed: StoredSlackConfig) => {
        if (!parsed.botToken || !parsed.appToken || !parsed.channelId) return;
        this.config = parsed;
        console.log(`Loaded Slack config from ${this.configFilePath}`);
      },
    );
  }

  private persistConfig(): void {
    saveStore(this.configFilePath, 'Slack settings', JSON.stringify(this.config, null, 2));
  }
}

/** FRC team numbers mentioned in free text: 1–5 digit runs bounded by
 *  non-digits ("5940", "(971/9584)", "Team 6036", "FRC 8033x9400"). */
export function teamNumbersIn(fields: (string | undefined)[]): Set<number> {
  const out = new Set<number>();
  for (const f of fields) {
    if (!f) continue;
    for (const m of f.matchAll(/(?<!\d)(\d{1,5})(?!\d)/g)) {
      const n = Number(m[1]);
      if (n > 0) out.add(n);
    }
  }
  return out;
}
