// Windows listens through its built-in recognizer, driven by resources/speech-helper-windows.ps1 over stdin/stdout.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";
import { createSpeechTranscript } from "./speech-transcript.mjs";


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WINDOWS_HELPER = path.join(__dirname, "resources", "speech-helper-windows.ps1");
let child = null;

const PAGE_GONE = ["render-process-gone", "did-navigate"];

function speechTarget(target) {
  if (typeof target?.transcript === "function") return {
      owner: target,
      transcript: (line) => target.transcript(line),
      end: (info) => target.end(info),
      replaced: () => target.replaced(),
      whenGone: () => () => {},
    };
  const send = (channel, body) => {
    if (!target.isDestroyed()) target.webContents.send(channel, body);
  };
  return {
    owner: target,
    transcript: (line) => send("speech:transcript", line),
    end: (info) => send("speech:end", info),
    replaced: () => {},
    whenGone: (listener) => {
      // Electron: a destroyed BrowserWindow throws when its webContents is read.
      const contents = target.webContents;
      target.on("closed", listener);
      for (const event of PAGE_GONE) contents.on(event, listener);
      return () => {
        target.removeListener("closed", listener);
        for (const event of PAGE_GONE) contents.removeListener(event, listener);
      };
    },
  };
}

/** One helper line at a time: transcripts reach the page only while this session is current; the end says why it stopped. */
function speechLines(speechSession, sink) {
  const transcript = createSpeechTranscript();
  let reportedError = null;
  let completed = false;
  return {
    line(raw) {
      const line = raw.trim();
      if (!line) return;
      try {
        const parsed = JSON.parse(line);
        if (typeof parsed.error === "string") reportedError = parsed.error;
        if (parsed.partial === false && typeof parsed.text === "string") completed = true;
        // A stopped or replaced helper can flush one last chunk: never into the session that replaced it.
        if (child === speechSession) sink.transcript(transcript(parsed));
      } catch {
      }
    },
    end(code) {
      if (reportedError) {
        sink.end({ code: 1, reason: reportedError });
      } else if (completed && code === 0) {
        sink.end({ code: 0, reason: "completed" });
      } else {
        sink.end({ code: 1, reason: "helper-exited" });
      }
    },
  };
}

const windowsPowerShell = () =>
  path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

// The script is read from the app (inside the asar archive when packaged) and run from a session folder PowerShell can open.
function startWindowsSpeech(sink, endpointMs) {
  let sessionDir;
  let script;
  try {
    sessionDir = mkdtempSync(path.join(app.getPath("temp"), "aibot-speech-"));
    script = path.join(sessionDir, "speech-helper.ps1");
    writeFileSync(script, readFileSync(WINDOWS_HELPER));
  } catch {
    if (sessionDir) rmSync(sessionDir, { recursive: true, force: true });
    sink.end({ code: 1, reason: "helper-start-failed" });
    return;
  }
  const speechSession = { proc: null, owner: sink.owner, target: sink };
  child = speechSession;
  const lines = speechLines(speechSession, sink);
  const forgetWindow = sink.whenGone(() => stopSpeech(sink.owner));
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    forgetWindow();
    // Windows can still hold the script open for a moment (a virus scan): a folder left in temp must not stop the end.
    try {
      rmSync(sessionDir, { recursive: true, force: true });
    } catch {}
  };
  speechSession.cleanup = cleanup;
  const ended = (end) => {
    cleanup();
    if (child !== speechSession) return;
    child = null;
    end();
  };
  let proc;
  try {
    // stdin is the helper's lifeline too: when this app is gone the pipe closes and the helper exits.
    proc = spawn(
      windowsPowerShell(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-EndpointMs", String(endpointMs)],
      { stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
    );
  } catch {
    ended(() => sink.end({ code: 1, reason: "helper-start-failed" }));
    return;
  }
  speechSession.proc = proc;
  speechSession.stop = () => proc.kill();
  speechSession.finish = () => proc.stdin.write("finish\n");
  proc.stdin.on("error", () => {});
  let buf = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      lines.line(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
    }
  });
  proc.on("close", (code) => {
    lines.line(buf);
    buf = "";
    ended(() => lines.end(code));
  });
  proc.on("error", () => ended(() => sink.end({ code: 1, reason: "helper-start-failed" })));
}

export function speechBusy() {
  return child !== null;
}

export function startSpeech(target, options = {}) {
  const running = child;
  stopSpeech();
  running?.target.replaced();
  const sink = speechTarget(target);
  if (process.platform !== "win32") {
    sink.end({ code: 2, reason: "unsupported-platform" });
    return;
  }
  const requested = Number(options?.endpointMs);
  const endpointMs = Number.isFinite(requested) && requested > 0
    ? Math.min(5_000, Math.max(250, Math.round(requested)))
    : 0;
  startWindowsSpeech(sink, endpointMs);
}

const ownedBy = (owner) => child !== null && (owner === undefined || child.owner === owner);

export function stopSpeech(owner) {
  if (!ownedBy(owner)) return;
  const speechSession = child;
  child = null;
  if (!speechSession.proc) {
    speechSession.cleanup();
    return;
  }
  try {
    speechSession.stop();
  } catch {}
}

export function finishSpeech(owner) {
  if (!ownedBy(owner)) return;
  try {
    child.finish();
  } catch {}
}
