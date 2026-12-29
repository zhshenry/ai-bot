import { randomUUID } from "node:crypto";
import { browserSessionId } from "../browser-engine.ts";

export type PersonalView = {
  botId: string;
  threadId: string;
  profile: string | null;
  binding: string;
  session: string;
  view: string;
};

/** A desktop panel owns the lease. Browser actions and background work cannot extend it. */
export class TemporaryChrome {
  private lease?: PersonalView;
  private until = 0;
  private timer?: NodeJS.Timeout;
  private closing?: Promise<boolean>;
  private failed?: PersonalView;
  private readonly binding: (botId: string, threadId: string, profile: PersonalView["profile"]) => string | undefined;
  private readonly detach: (session: string) => Promise<void>;

  constructor(binding: TemporaryChrome["binding"], detach: TemporaryChrome["detach"]) {
    this.binding = binding;
    this.detach = detach;
  }

  connect(botId: string, threadId: string, profile: PersonalView["profile"]) {
    const binding = this.binding(botId, threadId, profile);
    if (!binding || this.active()) return;
    const lease = { botId, threadId, profile, binding, session: "personal-" + browserSessionId("", "guest"), view: randomUUID() };
    this.lease = lease;
    this.renew(lease);
    return lease;
  }

  current(botId: string, threadId: string) {
    const lease = this.lease;
    if (!lease || lease.botId !== botId || lease.threadId !== threadId) return;
    if (Date.now() >= this.until || this.binding(botId, threadId, lease.profile) !== lease.binding) {
      this.disconnect(lease);
      return;
    }
    return lease;
  }

  active() {
    const lease = this.lease;
    return !!(lease && this.current(lease.botId, lease.threadId)) || !!this.closing || !!this.failed;
  }

  renew(lease: PersonalView) {
    if (lease !== this.lease) return;
    clearTimeout(this.timer);
    this.until = Date.now() + 90_000;
    this.timer = setTimeout(() => this.disconnect(lease), 90_000);
    this.timer.unref();
  }

  disconnect(lease: PersonalView) {
    if (lease !== this.lease && lease !== this.failed) return this.closing ?? Promise.resolve(false);
    clearTimeout(this.timer);
    this.lease = undefined;
    this.failed = undefined;
    this.closing = this.detach(lease.session).then(() => true, () => {
      this.failed = lease;
      console.warn("Could not detach the personal Chrome viewer.");
      return false;
    }).finally(() => { this.closing = undefined; });
    return this.closing;
  }

  async retryCleanup() {
    if (this.closing) await this.closing;
    return this.failed ? this.disconnect(this.failed) : true;
  }

  async closeAll() {
    if (this.lease) await this.disconnect(this.lease);
    await this.retryCleanup();
  }
}
