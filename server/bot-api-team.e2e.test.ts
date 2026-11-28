import { expect, it } from "vitest";
import { launchCloudSendFixture } from "../scripts/testing/cloud-send-fixture.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

it("retires the Team Cloud public receiver before client pairing or key validation", async () => {
  const fixture = await launchCloudSendFixture({ onePasswordToken: "ops_fake-retired-bot-api", team: { id: "team-acme-1", name: "Acme", engine: "process.env.FAKE_CLAUDE_MODE = 'text';" } });
  try {
    const team = fixture.team!;
    const receiver = new URL(team.base);
    receiver.port = String(Number(receiver.port) + 1);
    receiver.pathname = "/hooks/api/bots/legacy-bot/messages";
    for (const method of ["GET", "POST"]) {
      const response = await fetch(receiver, { method, headers: { authorization: "Bearer bak_retired", "content-type": "application/json" }, ...(method === "POST" ? { body: JSON.stringify({ message: "Do not run" }) } : {}) });
      expect(response.status).toBe(410);
      expect(await response.json()).toMatchObject({ code: "bot_api_retired" });
    }
  } finally { await fixture.close(); }
}, hostTimeout(90_000));
