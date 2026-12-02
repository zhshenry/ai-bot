import "../shared/require-supported-host.mjs";
// `pnpm dev:server`: the harness from a source checkout, whose UI reaches it through Vite's dev proxy in a browser on
// this machine. AI_BOT_DEV_TRUST_LOCAL_BROWSER=0 tries the sign-in a self-hosted server asks a browser for.
if (process.env.AI_BOT_DESKTOP_PARENT !== "1") process.env.AI_BOT_DEV_TRUST_LOCAL_BROWSER ??= "1";
await import("./index.ts");
