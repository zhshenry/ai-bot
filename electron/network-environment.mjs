import { execFile } from "node:child_process";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const PUBLIC_PROBE = "https://139.224.232.131/health";
const CACHE_MS = 30_000;
const execute = promisify(execFile);

const topology = interfaces => JSON.stringify(Object.entries(interfaces).sort(([a], [b]) => a.localeCompare(b))
  .map(([name, addresses]) => [name, addresses?.filter((item) => !item.internal).map((item) => item.address).sort()]));

async function pingW3(run) {
  const win = process.platform === "win32";
  const command = win ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE") : "ping";
  const args = win ? ["-4", "-n", "1", "-w", "500"] : ["-c", "1"];
  try {
    const { stdout } = await run(command, [...args, "w3.huawei.com"], { windowsHide: true, timeout: 2500 });
    // Windows ping can exit successfully for an ICMP destination-unreachable response.
    const ttl = Number(/ttl[=\s]+(\d+)/i.exec(stdout)?.[1]);
    return ttl > 0 && ttl <= 255;
  } catch {
    return false;
  }
}

export function createNetworkEnvironment({ companyOnly = false, request = fetch, networkKey = topology, clock = Date.now, interfaces = networkInterfaces, runPing = execute } = {}) {
  let cached = null;
  let active = null;

  async function probePublic() {
    try {
      const response = await request(PUBLIC_PROBE, { signal: AbortSignal.timeout(10_000), redirect: "error", credentials: "omit", cache: "no-store" });
      if (!response.ok) return false;
      const body = await response.json();
      return body?.ok === true;
    } catch {
      return false;
    }
  }

  function read(force = false) {
    const key = networkKey(interfaces());
    if (active?.key === key) return active.result;
    if (!force && cached?.key === key && clock() - cached.value.checkedAt < CACHE_MS) return Promise.resolve(cached.value);
    const result = Promise.all([
      pingW3(runPing),
      companyOnly ? false : probePublic(),
    ]).then(([company, online]) => {
      if (active?.result !== result || networkKey(interfaces()) !== key) return read();
      const value = { kind: company ? "intranet" : online ? "public" : "unknown", company, online, checkedAt: clock() };
      cached = { key, value };
      return value;
    }).finally(() => { if (active?.result === result) active = null; });
    active = { key, result };
    return result;
  }

  return { read };
}
