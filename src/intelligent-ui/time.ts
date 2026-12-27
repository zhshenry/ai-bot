import { assert } from "./data.ts";

const minute = 60000, day = 86400000;

export function clock() {
  const zones = new Map<string, Intl.DateTimeFormat>();
  function toLocal(ms: number, zone: string) {
    assert(Number.isSafeInteger(ms) && ms >= -day && ms < Date.UTC(2101, 0, 2));
    assert(typeof zone === "string" && /^[A-Za-z][\w.+/-]{0,63}$/.test(zone));
    if (!zones.has(zone)) {
      assert(zones.size < 12);
      zones.set(zone, new Intl.DateTimeFormat("en-US", {timeZone: zone, hourCycle: "h23",
        year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"}));
    }
    const p = Object.fromEntries(zones.get(zone)!.formatToParts(ms).map(part => [part.type, part.value]));
    const date = p.year + "-" + p.month + "-" + p.day, time = p.hour + ":" + p.minute;
    const offsetMinutes = Date.parse(date + "T" + time + "Z") / minute - Math.floor(ms / minute);
    return {date, time, offsetMinutes};
  }
  function toInstant(local: string, zone: string, choice = "reject") {
    assert(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local) && ["earlier","later","reject"].includes(choice));
    const wall = Date.parse(local + "Z");
    assert(wall >= 0 && wall < Date.UTC(2101,0,1) && new Date(wall).toISOString().slice(0,16) === local);
    const offsets = [wall - day, wall + day].map(t => toLocal(t, zone).offsetMinutes);
    const candidates = [...new Set(offsets.map(n => wall - n * minute))].sort((a,b) => a-b);
    const valid = candidates.filter(ms => ms + toLocal(ms, zone).offsetMinutes * minute === wall);
    if (valid.length === 1) return valid[0];
    assert(choice !== "reject", valid.length ? "当地时间重复，请选择较早或较晚的时刻" : "当地时间不存在，请选择较早或较晚的时刻");
    return choice === "earlier" ? candidates[0] : candidates.at(-1)!;
  }
  return {toInstant, toLocal};
}
