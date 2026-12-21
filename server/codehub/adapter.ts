import { hasAdapter, runAdapter } from "../connector-packages/adapter.ts";
import { codeHubAccess, CodeHubError, type ReadCodeHub } from "./cli.ts";

const markers = { user: "username", project: "path_with_namespace", detail: "iid", changes: "changes", file: "file_path", page: "" };
const wrappers = ["body", "data", "result", "payload"];
const pages = [...wrappers, "items", "records", "values", "rows", "list"];

// Only the envelope shape enters the VM. Never expose account names, repository contents, URLs or tokens.
export function responseReader(read: ReadCodeHub) {
  const available = codeHubAccess();
  return async (kind: keyof typeof markers, path: string) => {
    if (!available()) throw new CodeHubError("denied");
    const raw = await read(path);
    if (!available()) throw new CodeHubError("denied");
    if (!hasAdapter("codehub")) return raw;
    const keys: string[] = [];
    let value = raw;
    while (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      if (record.error || record.error_code || record.success === false) throw new CodeHubError("format");
      if (kind !== "page" && Object.hasOwn(record, markers[kind])) {
        if (kind === "user" && wrappers.some(key => Object.hasOwn(record, key))) throw new CodeHubError("format");
        break;
      }
      const candidates = (kind === "page" ? pages : wrappers).filter(key => Object.hasOwn(record, key));
      if (keys.length >= 4 || candidates.length !== 1) throw new CodeHubError("format");
      const key = candidates[0]!;
      keys.push(key);
      value = record[key];
    }
    if (!value || typeof value !== "object" || Array.isArray(value) !== (kind === "page")) throw new CodeHubError("format");
    const shape = keys.reduceRight<unknown>((child, key) => ({ [key]: child }), Array.isArray(value) ? "array" : "record");
    let selected;
    try { selected = runAdapter("codehub", "read", { kind, shape }); }
    catch { throw new CodeHubError("format"); }
    if (!Array.isArray(selected) || selected.length !== keys.length || selected.some((key, i) => key !== keys[i])) throw new CodeHubError("format");
    return value;
  };
}
