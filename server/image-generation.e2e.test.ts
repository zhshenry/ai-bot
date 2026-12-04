import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { request } from "../scripts/mcp-server.ts";
import { startFakeImageApi, type FakeImageApi } from "./testing/fake-image-api.ts";

const botSchema = z.object({ bot: z.object({ id: z.string(), activeTaskId: z.string() }) });
const waitSchema = z.object({ status: z.string() });
const evidenceSchema = z.object({
  botId: z.string(),
  tools: z.array(z.string()),
  evidence: z.array(z.object({
    step: z.object({ tool: z.string().optional() }).optional(),
    event: z.object({ ok: z.boolean(), output: z.string() }),
  })),
});
const messagesSchema = z.object({
  messages: z.array(z.object({
    role: z.string(),
    text: z.string().optional(),
    attachments: z.array(z.object({ kind: z.string(), path: z.string(), mime: z.string() })).optional(),
  })),
});

interface ImageFixture {
  images: FakeImageApi;
  configure: (patch: unknown) => Promise<void>;
  newBot: (name: string) => Promise<z.infer<typeof botSchema>["bot"]>;
  ask: (bot: { id: string; activeTaskId: string }, text: string) => Promise<string>;
  savePlan: (plan: Record<string, unknown>) => void;
  turnOf: (botId: string) => z.infer<typeof evidenceSchema>;
  messages: (threadId: string) => Promise<z.infer<typeof messagesSchema>["messages"]>;
  savedImages: () => string[];
  api: (path: string, body?: unknown, method?: string) => Promise<unknown>;
  /** As the app in a browser sends it: a person's own line, not a local program's. */
  typed: (path: string, body: unknown) => Promise<unknown>;
}

async function withImageFixture(test: (f: ImageFixture) => Promise<void>) {
  // A fake image URL exported in the shell would configure Custom in every fixture.
  const session = await launchVerificationServer({ ...process.env, AI_BOT_FAKE_IMAGE_API_URL: undefined }, undefined, undefined, undefined, undefined, { scripted: true });
  const cli = (...args: string[]) => runControlAiBot(args, { env: { AI_BOT_URL: session.info.url } });
  const api = (path: string, body?: unknown, method = "POST") =>
    request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.info.url);
  let images: FakeImageApi | undefined;
  const dataDir = session.info.dataDir;
  const planPath = join(dataDir, "room-plan.json");
  try {
    images = await startFakeImageApi();
    await test({
      images,
      api,
      typed: (path, body) => request(path, { method: "POST", body: JSON.stringify(body), headers: { origin: new URL(session.info.url).origin } }, session.info.url),
      configure: async (patch) => { await api("/api/config", patch, "PUT"); },
      newBot: async (name) => botSchema.parse(await cli("new-bot", "--name", name)).bot,
      ask: async (bot, text) => {
        await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
        return waitSchema.parse(await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status;
      },
      savePlan: (plan) => writeFileSync(planPath, JSON.stringify(plan)),
      turnOf: (botId) => {
        const lines = existsSync(planPath + ".evidence.jsonl") ? readFileSync(planPath + ".evidence.jsonl", "utf8").trim().split("\n").filter(Boolean) : [];
        const turn = lines.map((line) => evidenceSchema.parse(JSON.parse(line))).find((entry) => entry.botId === botId);
        if (!turn) throw new Error(`no scripted turn was recorded for ${botId}`);
        return turn;
      },
      messages: async (threadId) => messagesSchema.parse(await api("/api/threads/" + threadId + "/messages")).messages,
      savedImages: () => {
        const dir = join(dataDir, "attachments");
        return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".png")) : [];
      },
    });
  } finally {
    await images?.stop();
    await session.close();
  }
}

const offersImageTool = (turn: z.infer<typeof evidenceSchema>) => turn.tools.some(name => name === "generate_image" || name.endsWith("_generate_image"))
  || turn.evidence.some(entry => entry.step?.tool === "find_tool" && entry.event.ok
    && JSON.parse(entry.event.output).matches.some((tool: { name: string }) => tool.name === "generate_image"));

it("uses the selected image service and attaches the image to the settling reply", async () => withImageFixture(async (f) => {
  await f.configure({ imageGen: { primary: { provider: "custom", model: "fixture-image" }, customUrl: f.images.url } });
  const bot = await f.newBot("Image bot");
  f.savePlan({
    [bot.id]: {
      steps: [{ tool: "find_tool", arguments: { query: "generate_image" } },
        { tool: "generate_image", arguments: { prompt: "a navy owl with a brass compass", aspect: "16:9" } }],
      reply: "Here is your owl.",
    },
  });
  expect(await f.ask(bot, "Make an image of a navy owl.")).toBe("settled");

  const turn = f.turnOf(bot.id);
  expect(offersImageTool(turn)).toBe(true);
  const step = turn.evidence.find((entry) => entry.step?.tool === "generate_image")?.event;
  expect(step?.ok).toBe(true);
  expect(step?.output).toContain("Image made by Custom (fixture-image)");

  expect(f.images.requests).toEqual([
    { model: "fixture-image", prompt: "a navy owl with a brass compass", response_format: "b64_json", size: "1536x1024", n: 1 },
  ]);

  const withImage = (await f.messages(bot.activeTaskId)).filter((m) => (m.attachments ?? []).some((a) => a.kind === "image"));
  expect(withImage).toHaveLength(1);
  expect(withImage[0]!.role).toBe("bot");
  expect(withImage[0]!.text).toBe("Here is your owl.");
  const image = withImage[0]!.attachments!.find((a) => a.kind === "image")!;
  expect(image.mime).toBe("image/png");
  const files = f.savedImages();
  expect(files).toHaveLength(1);
  expect(image.path.endsWith(files[0]!)).toBe(true);
}), 60_000);

it("hides generate_image from a bot when no image provider is set up", async () => withImageFixture(async (f) => {
  const bot = await f.newBot("No image bot");
  f.savePlan({ [bot.id]: { steps: [{ tool: "find_tool", arguments: { query: "generate_image" } }], reply: "No images here." } });
  expect(await f.ask(bot, "Make an image.")).toBe("settled");
  expect(offersImageTool(f.turnOf(bot.id))).toBe(false);
  expect(f.images.requests).toEqual([]);
}), 60_000);

const roomOf = async (f: ImageFixture, roomId: string) => z.object({ groups: z.array(z.object({ id: z.string(), messages: z.array(z.object({
  kind: z.string(), goalRun: z.object({ status: z.string(), detail: z.string().optional() }).optional(), attachments: z.array(z.object({ kind: z.string() })).optional(),
})) })) }).parse(await f.api("/api/bots?messages=30", undefined, "GET")).groups.find((group) => group.id === roomId)!;

async function newRoom(f: ImageFixture, name: string, lead: { id: string }, helper: { id: string }) {
  return z.object({ group: z.object({ id: z.string() }) }).parse(await f.api("/api/groups", {
    name, memberIds: [lead.id, helper.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } },
  })).group;
}

it("makes an image for a person's line in a room and attaches it to the member's reply", async () => withImageFixture(async (f) => {
  await f.configure({ imageGen: { primary: { provider: "custom", model: "fixture-image" }, customUrl: f.images.url } });
  const lead = await f.newBot("Room painter");
  const helper = await f.newBot("Room helper");
  f.savePlan({ [lead.id]: { steps: [{ tool: "generate_image", arguments: { prompt: "a lighthouse at dusk" } }], reply: "Here it is." } });
  const room = await newRoom(f, "Image room", lead, helper);
  await f.typed(`/api/groups/${room.id}/messages`, { text: "Make a lighthouse picture", sendId: "room_send_image_1234" });
  await expect.poll(async () => (await roomOf(f, room.id)).messages.flatMap((message) => message.attachments ?? []).filter((attachment) => attachment.kind === "image").length, { timeout: 30_000 }).toBe(1);
  expect(f.images.requests).toHaveLength(1);
}), 90_000);

it("makes no image for a goal's coordinator, whose files never reach the room's public reply", async () => withImageFixture(async (f) => {
  await f.configure({ imageGen: { primary: { provider: "custom", model: "fixture-image" }, customUrl: f.images.url } });
  const lead = await f.newBot("Goal lead");
  const helper = await f.newBot("Goal helper");
  f.savePlan({
    [lead.id]: {
      steps: [{ tool: "generate_image", arguments: { prompt: "a private sketch" }, expectError: true }],
      reply: "The sketch was refused.",
    },
  });
  const room = await newRoom(f, "Goal room", lead, helper);
  await f.api(`/api/groups/${room.id}/messages`, { text: "Make a sketch", mode: "goal", sendId: "goal_send_image_1234" });
  await expect.poll(async () => (await roomOf(f, room.id)).messages.find(message => message.kind === "goal.run")?.goalRun,
    { timeout: 30_000 }).toMatchObject({ status: "failed", detail: expect.stringContaining("could not complete the coordination step") });
  expect(f.turnOf(lead.id).evidence.find((entry) => entry.step)?.event.output).toContain("Images are made only for a person's own message");
  expect(f.images.requests).toEqual([]);
  expect((await roomOf(f, room.id)).messages.flatMap((message) => message.attachments ?? []).filter((attachment) => attachment.kind === "image")).toEqual([]);
}), 90_000);
