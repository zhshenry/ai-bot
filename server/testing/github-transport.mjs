import { resolve, sep } from "node:path";

const origin = process.env.AI_BOT_TEST_GITHUB_ORIGIN;
const trace = process.env.AI_BOT_TEST_PI_TRACE, home = process.env.HOME;
if (!origin || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) || !trace || !home || !resolve(trace).startsWith(resolve(home) + sep)) throw new Error("GitHub transport requires an isolated verification fixture");
const preload = `--import=${import.meta.url}`;
if (!process.env.NODE_OPTIONS?.includes(preload)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${preload}`.trim();
const live = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  return live(url.origin === "https://api.githubcopilot.com" ? `${origin}${url.pathname}${url.search}` : input, init);
};
