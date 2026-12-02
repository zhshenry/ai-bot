import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizePath, type Connect, type Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { DurationSequencer } from "./scripts/testing/duration-sequencer.ts";
import { hostE2eOnly, portableE2eFiles } from "./scripts/testing/host-e2e.ts";
import { hostTimeout } from "./server/testing/host-timeout.ts";

// The About dialog's version, inlined at build time: the preload bridge is
// absent in dev.
const { version } = JSON.parse(
  readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8"),
) as { version: string };

const root = fileURLToPath(new URL(".", import.meta.url));
const workers = Number(process.env.AI_BOT_VITEST_WORKERS) || 1;
const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** The window's rail of places loads /rail: rail.html, its own small page, in development as from the server. */
function railPage(): Plugin {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    if (req.url === "/rail" || req.url?.startsWith("/rail?")) req.url = `/rail.html${req.url.slice("/rail".length)}`;
    next();
  };
  return {
    name: "rail-page",
    configureServer: (server) => void server.middlewares.use(rewrite),
    configurePreviewServer: (server) => void server.middlewares.use(rewrite),
  };
}

function aiBotDevReady(): Plugin {
  return {
    name: "ai-bot-dev-ready",
    apply: "serve",
    configureServer(server) {
      let prepared = false;
      server.middlewares.use((req, res, next) => {
        if (req.url !== "/__ai_bot_dev_ready") return next();
        res.setHeader("Cache-Control", "no-store");
        res.statusCode = prepared ? 200 : 503;
        res.end(JSON.stringify({ ready: prepared }));
      });
      server.httpServer?.once("listening", () => {
        const entries = ["/src/main.tsx", "/src/App.tsx"];
        void Promise.all(entries.map((url) => server.transformRequest(url)))
          .then(async () => {
            const modules = await Promise.all(entries.map((url) => server.moduleGraph.getModuleByUrl(url)));
            const cache = `${normalizePath(server.config.cacheDir)}/`;
            const dependencies = new Set(modules.flatMap((module) => [...module?.importedModules ?? []])
              .filter((module) => module.file?.startsWith(cache)).map((module) => module.url));
            await Promise.all([...dependencies].map((url) => server.transformRequest(url)));
          })
          .then(() => { prepared = true; })
          .catch((error: unknown) => server.config.logger.error(`AI Bot dev preparation failed: ${String(error)}`));
      });
    },
  };
}

const include = [
  "tests/evals/**/*.test.ts",
  "server/**/*.test.ts",
  "electron/**/*.test.mjs",
  "src/**/*.test.ts",
  "shared/**/*.test.ts",
  "companion/**/*.test.ts",
  "enterprise/**/*.test.ts",
  "scripts/**/*.test.mjs",
  "scripts/**/*.test.ts",
];

export default defineConfig({
  plugins: [react(), tailwindcss(), railPage(), ...((process.env.AI_BOT_DEV_LAUNCH ?? process.env.ONOBOT_DEV_LAUNCH) === "1" ? [aiBotDevReady()] : [])],
  build: {
    outDir: ".aibot-scratch/build/ui",
    rollupOptions: { input: { index: page("./index.html"), rail: page("./rail.html") } },
  },
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  test: {
    environment: "node",
    // Node 25+ defines localStorage before happy-dom. Without this flag the getter
    // shadows the DOM storage, so UI tests see an empty or missing store.
    execArgv: ["--no-experimental-webstorage"],
    include,
    // AI_BOT_VITEST_E2E=host (CI's Windows shards) leaves the e2e files that run on Linux only.
    exclude: [...configDefaults.exclude, "scripts/feedback-receiver/server.test.mjs", ...(hostE2eOnly() ? portableE2eFiles(root, include) : [])],
    setupFiles: ["server/testing/setup.ts", "src/testing/all-locales.ts"],
    // One file at a time by default: the suite spawns fake provider CLIs and real
    // harness servers, which a laptop feels. CI sets its runner's count (scripts/ci-scope.mjs).
    fileParallelism: workers > 1,
    maxWorkers: workers,
    // --shard splits the files by recorded CI seconds, not count
    sequence: { sequencer: DurationSequencer },
    // Known flakes in scripts/testing/ci-retry-list.json get two retries in
    // CI only, each reported.
    runner: "./scripts/testing/ci-retry-runner.ts",
    // Doubled on Windows, whose runners are about 1.45x slower.
    testTimeout: hostTimeout(20_000),
    hookTimeout: hostTimeout(30_000),
  },
  resolve: {
    alias: [
      { find: /^zod$/, replacement: normalizePath(fileURLToPath(import.meta.resolve("zod"))) },
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
    ],
  },
  server: {
    // IPv4 explicitly — a bare ::1 bind makes localhost a coin-flip for
    // clients that resolve IPv4 first
    host: "127.0.0.1",
    port: Number(process.env.AI_BOT_UI_PORT) || 5199,
    // packager output lands inside the repo — its HTML files must never
    // trigger dev full-page reloads
    watch: {
      ignored: ["**/.aibot-scratch/**", "**/release/**", "**/build/**", "**/.aibot-scratch/build/ui/**", "**/.aibot-scratch/build/server/**", "**/dist-companion/**", "**/.aibot-scratch/build/native/**", "**/electron/resources/**"],
    },
    // the harness server owns every provider process; the app only ever
    // talks to /api — clients hold no transports
    proxy: {
      "/api": {
        ws: true,
        target: `http://127.0.0.1:${process.env.AI_BOT_PORT || process.env.OGB_PORT || 8799}`,
      },
      "/.well-known/aibot/environment": {
        target: `http://127.0.0.1:${process.env.AI_BOT_PORT || process.env.OGB_PORT || 8799}`,
      },
    },
  },
});
