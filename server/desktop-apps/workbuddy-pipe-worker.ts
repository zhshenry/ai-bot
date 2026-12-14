import { spawn } from "node:child_process";
import { Socket } from "node:net";
import type { Readable, Writable } from "node:stream";

// Electron exits when its debugging pipe closes; retain the app-side pipe until the app exits.
const spec = JSON.parse(process.argv[2] ?? "null") as { executable: string; args: string[] } | null;
if (!spec || typeof spec.executable !== "string" || !Array.isArray(spec.args) || !spec.args.every(arg => typeof arg === "string")) throw new Error("Invalid WorkBuddy private launch.");
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const app = spawn(spec.executable, spec.args, { env, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const upstream = new Socket({ fd: 3, readable: true, writable: false }), downstream = new Socket({ fd: 4, readable: false, writable: true });
const input = app.stdio[3] as Writable, output = app.stdio[4] as Readable;
let attached = true;
const detach = () => { attached = false; upstream.destroy(); downstream.destroy(); };
upstream.on("data", chunk => input.write(chunk));
upstream.on("end", detach); upstream.on("error", detach); downstream.on("error", detach);
output.on("data", chunk => { if (attached) downstream.write(chunk); });
input.on("error", () => {}); output.on("error", () => {});
app.once("error", () => process.exit(1));
app.once("exit", code => process.exit(code ?? 0));
