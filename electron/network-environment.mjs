import { networkInterfaces } from "node:os";

export const COMPANY_PROBE = "https://openx.huawei.com/openxApi/project/version/release/query/by_project_id?projectId=7938&currentPage=1&pageSize=100";
export const PUBLIC_PROBE = "https://139.224.232.131/health";
const CACHE_MS = 10 * 60_000;

const topology = () => JSON.stringify(Object.entries(networkInterfaces()).sort(([a], [b]) => a.localeCompare(b))
  .map(([name, addresses]) => [name, addresses?.filter((item) => !item.internal).map((item) => item.address).sort()]));

export function createNetworkEnvironment({ request = fetch, networkKey = topology, clock = Date.now } = {}) {
  let cached = null;
  let active = null;

  async function probe(url, company) {
    try {
      const response = await request(url, { signal: AbortSignal.timeout(10_000), redirect: "error", credentials: "omit", cache: "no-store" });
      if (!response.ok) return false;
      const body = await response.json();
      return company ? String(body?.code) === "0" && Array.isArray(body?.data?.records) : body?.ok === true;
    } catch {
      return false;
    }
  }

  function read(force = false) {
    const key = networkKey();
    if (active?.key === key) return active.result;
    if (!force && cached?.key === key && clock() - cached.value.checkedAt < CACHE_MS) return Promise.resolve(cached.value);
    const result = Promise.all([probe(COMPANY_PROBE, true), probe(PUBLIC_PROBE, false)]).then(([company, online]) => {
      if (active?.result !== result || networkKey() !== key) return read();
      const value = { kind: company ? "intranet" : online ? "public" : "unknown", company, online, checkedAt: clock() };
      cached = { key, value };
      return value;
    }).finally(() => { if (active?.result === result) active = null; });
    active = { key, result };
    return result;
  }

  return { read };
}
