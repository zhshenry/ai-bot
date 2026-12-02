import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { PASS, type RouteHandler } from "./table.ts";

const bodySchema = z.object({
  botId: z.string().regex(/^[\w-]{1,128}$/),
  threadId: z.string().regex(/^[\w-]{1,128}$/),
  kind: z.enum(["agents", "connectors", "computer", "phone", "data", "email"]).default("agents"),
  depth: z.number().int().min(0).default(0),
  skillAuthoring: z.boolean().default(false),
  deliversSavedFiles: z.boolean().default(false),
}).strict();

export function createTestingCapabilityRoute(deps: {
  key(): string | undefined;
  maxDepth: number;
  hasBot(id: string): boolean;
  issue(input: z.infer<typeof bodySchema>): string;
}): RouteHandler {
  return async ({ req, res, method, path, json, readBody }) => {
    if (method !== "POST" || path !== "/api/testing/internal-capability") return PASS;
    const expected = Buffer.from(deps.key() ?? "");
    const actual = Buffer.from(Array.isArray(req.headers["x-ai-bot-test-capability"]) ? "" : String(req.headers["x-ai-bot-test-capability"] ?? ""));
    if (expected.length === 0 || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return json(res, 404, { error: "not found" });
    const parsed = bodySchema.safeParse(await readBody(req));
    if (!parsed.success || parsed.data.depth > deps.maxDepth || !deps.hasBot(parsed.data.botId)) return json(res, 400, { error: "invalid test capability" });
    return json(res, 201, { token: deps.issue(parsed.data) });
  };
}
