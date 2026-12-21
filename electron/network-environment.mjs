import { execFile } from "node:child_process";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const COMPANY_PROBE = "https://hiwen.huawei.com/api/idata/getIpInfo";
export const PUBLIC_PROBE = "https://139.224.232.131/health";
const CACHE_MS = 30_000;
const execute = promisify(execFile);

const topology = interfaces => JSON.stringify(Object.entries(interfaces).sort(([a], [b]) => a.localeCompare(b))
  .map(([name, addresses]) => [name, addresses?.filter((item) => !item.internal).map((item) => item.address).sort()]));

function localAddress(interfaces) {
  const addresses = Object.entries(interfaces).filter(([name]) => !/docker|vmware|virtualbox|hyper-v/i.test(name))
    .flatMap(([, entries]) => entries ?? [])
    .filter(item => !item.internal && item.family === "IPv4" && !/^(?:127\.|169\.254\.|0\.)/.test(item.address));
  return (addresses.find(item => /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(item.address)) ?? addresses[0])?.address;
}

async function pingW3(run) {
  const win = process.platform === "win32";
  const command = win ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE") : "ping";
  const args = win ? ["-4", "-n", "1", "-w", "500"] : ["-c", "1"];
  try {
    const { stdout } = await run(command, [...args, "w3.huawei.com"], { windowsHide: true, timeout: 2500 });
    // Windows ping can exit successfully for an ICMP destination-unreachable response.
    return /\bttl[=\s]+\d+/i.test(stdout);
  } catch {
    return false;
  }
}

export function createNetworkEnvironment({ companyOnly = false, request = fetch, networkKey = topology, clock = Date.now, interfaces = networkInterfaces, runPing = execute } = {}) {
  let cached = null;
  let active = null;

  async function probe(url, company) {
    try {
      const response = await request(url, { signal: AbortSignal.timeout(company ? 2000 : 10_000), redirect: "error", credentials: "omit", cache: "no-store" });
      if (!response.ok) return false;
      const body = await response.json();
      if (!company) return body?.ok === true;
      return typeof body?.network_l1 === "string" && body.network_l1.trim() !== "" &&
        (body.code === undefined || ["0", "200"].includes(String(body.code))) && body.success !== false;
    } catch {
      return false;
    }
  }

  function read(force = false) {
    const adapters = interfaces(), key = networkKey(adapters);
    if (active?.key === key) return active.result;
    if (!force && cached?.key === key && clock() - cached.value.checkedAt < CACHE_MS) return Promise.resolve(cached.value);
    const address = localAddress(adapters);
    const result = Promise.all([
      pingW3(runPing),
      address ? probe(COMPANY_PROBE + "?ip=" + encodeURIComponent(address), true) : false,
      companyOnly ? false : probe(PUBLIC_PROBE, false),
    ]).then(([w3, idata, online]) => {
      if (active?.result !== result || networkKey(interfaces()) !== key) return read();
      const company = w3 || idata;
      const value = { kind: company ? "intranet" : online ? "public" : "unknown", company, online, checkedAt: clock() };
      cached = { key, value };
      return value;
    }).finally(() => { if (active?.result === result) active = null; });
    active = { key, result };
    return result;
  }

  return { read };
}
