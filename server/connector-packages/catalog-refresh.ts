import { networkInterfaces } from "node:os";

function adapters() {
  try {
    return Object.values(networkInterfaces()).flatMap(rows => rows?.filter(r => !r.internal).map(r => r.address) ?? []).sort().join(",");
  } catch { return ""; }
}

export class CatalogRefresh {
  private running?: Promise<void>;
  private queued?: Promise<void>;
  private manual = false;
  private next = 0;
  private failures = 0;
  private network = "";

  run(openx: boolean, force: boolean, load: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (this.running) {
      if (!openx || !force || this.manual) return this.running;
      const retry = () => {
        this.queued = undefined;
        return this.run(true, true, load);
      };
      return this.queued ??= this.running.then(retry, retry);
    }
    const network = openx ? adapters() : "";
    if (network !== this.network) {
      this.network = network;
      this.failures = this.next = 0;
    }
    if (!force && Date.now() < this.next) return Promise.resolve();
    this.manual = force;
    const signal = AbortSignal.timeout(openx ? (force ? 15000 : 5000) : 30000);
    this.running = load(signal).then(() => {
      this.failures = 0;
    }, error => {
      if (openx) this.failures = Math.min(4, this.failures + 1);
      throw error;
    }).finally(() => {
      this.next = Date.now() + Math.min(300000, 60000 * 2 ** Math.max(0, this.failures - 1));
      this.running = undefined;
    });
    return this.running;
  }
}
