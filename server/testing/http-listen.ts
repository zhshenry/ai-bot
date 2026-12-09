import { randomInt } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:net";

export async function listenForFetch(server: Server, host = "127.0.0.1"): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const listening = once(server, "listening");
      // Node 24 Fetch's restricted ports end at 10080: https://fetch.spec.whatwg.org/#port-blocking
      server.listen(randomInt(16_384, 65_536), host);
      await listening;
      return;
    } catch (error) {
      if (!["EADDRINUSE", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
  }
  throw new Error("No available Fetch-compatible fixture port.");
}
