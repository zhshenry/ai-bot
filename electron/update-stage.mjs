import { createHash, randomUUID } from "node:crypto";
import { createReadStream, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createServer } from "node:net";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

export function leaveInstallDirectory(resources) {
  const install = dirname(resources);
  // The embedded Windows SDK inherits the host's working directory and has no cwd option.
  if (!relative(install, process.cwd())) process.chdir(dirname(install));
}

export async function updateDirectoryBlock(resources, ownPids) {
  const guard = join(resources, "file-guard", "aibot-file-guard.exe");
  const { stdout } = await promisify(execFile)(guard, ["--update-locks"], {
    cwd: dirname(dirname(resources)), windowsHide: true, timeout: 5000,
  });
  const { error, users } = JSON.parse(stdout);
  if (error === 0) return null;
  if (error !== 32) return { key: "native.update.directoryAccess" };
  const entries = Object.entries(users);
  const others = entries.filter(([pid]) => !ownPids.has(Number(pid)));
  if (entries.length && !others.length) return null;
  const names = [...new Set(others.map(([, name]) => name.replace(/[\r\n\u202a-\u202e\u2066-\u2069]/gu, "").trim())
    .filter(name => name && name !== "AI Bot"))].slice(0, 5);
  return names.length ? { key: "native.update.closeApps", apps: names.join(", ") } : { key: "native.update.directoryBusy" };
}

export function confirmUpdateStart() {
  const token = process.argv.find(arg => /^--ai-bot-updated=\{[0-9a-f-]{36}\}$/i.test(arg))?.split("=")[1];
  if (!token) return;
  try {
    writeFileSync(join(dirname(process.execPath), ".started-" + token), "", { flag: "wx" });
  } catch { /* The installer keeps the previous copy when startup is unconfirmed. */ }
}

export async function prepareWindowsUpdate({ downloadedFile, sha512 }, signal, disconnected, quit) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(downloadedFile, { signal })) hash.update(chunk);
  if (hash.digest("base64") !== sha512) throw new Error("Installer checksum mismatch");
  signal.throwIfAborted();
  return stageHandshake(signal, disconnected, quit, (token, fail) => {
    const child = spawn(downloadedFile, ["--ai-bot-stage=" + token], {
      detached: true, stdio: "ignore", windowsHide: true, cwd: dirname(downloadedFile),
    });
    child.once("error", fail).once("exit", fail);
    child.unref();
  });
}

// The installer acknowledges the switch before quit. Ordinary exit closes the pipe without a commit.
function stageHandshake(signal, disconnected, quit, launch) {
  return new Promise((resolve, reject) => {
    const token = "{" + randomUUID() + "}";
    const server = createServer();
    let client;
    let phase = "preparing";
    let timer = setTimeout(close, 600000);
    let pending;
    function close() {
      if (phase === "closed") return;
      const previous = phase;
      phase = "closed";
      clearTimeout(timer);
      signal.removeEventListener("abort", close);
      server.close();
      client?.destroy();
      const error = new Error("Update preparation interrupted");
      if (previous === "preparing") reject(error);
      if (previous === "ready" && !signal.aborted) disconnected(error);
      pending?.reject(error);
    }
    server.on("error", close).on("connection", socket => {
      if (client || signal.aborted) { socket.destroy(); return; }
      client = socket;
      server.close();
      socket.on("error", close).on("close", close).on("data", data => {
        if (phase === "preparing" && data.toString() === "R") {
          clearTimeout(timer);
          phase = "ready";
          resolve(() => new Promise((ok, fail) => {
            if (phase !== "ready" || socket.destroyed) { fail(new Error("Update is no longer ready")); return; }
            pending = { resolve: ok, reject: fail };
            phase = "committing";
            timer = setTimeout(close, 10000);
            socket.write("C");
          }));
        } else if (phase === "committing" && data.toString() === "A") {
          pending.resolve();
          pending = undefined;
          close();
          quit();
        } else close();
      });
    });
    signal.addEventListener("abort", close, { once: true });
    server.listen("\\\\.\\pipe\\AI-Bot-stage-" + token, () => {
      if (signal.aborted) { close(); return; }
      try { launch(token, close); } catch { close(); }
    });
  });
}
