#!/usr/bin/env node
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { createInterface } from "node:readline";

const argv = process.argv.slice(2);
if (!argv.includes("stream-json")) {
  await import("./fake-claude-cli.ts");
} else {
  const mcp = JSON.parse(readFileSync(argv[argv.indexOf("--mcp-config") + 1], "utf8")).mcpServers;
  assert.equal(mcp.agents, undefined);
  const socketPath = mcp.ogb.args.at(-1);
  const receipts = process.env.AI_BOT_FIXTURE_APPROVAL_RECEIPTS;
  assert(receipts);
  const out = value => process.stdout.write(JSON.stringify(value) + "\n");
  const sessionId = randomUUID();
  createInterface({ input: process.stdin }).on("line", async line => {
    const input = JSON.parse(line);
    if (input.type === "control_request") {
      out({ type: "control_response", response: { subtype: "error", request_id: input.request_id, error: "unsupported", error_code: "unsupported_request" } });
      return;
    }
    if (input.type !== "user") return;
    const content = input.message.content;
    const text = typeof content === "string" ? content : content.map(part => part.text ?? "").join("\n");
    const plan = JSON.parse(text);
    assert.equal(plan.fixture, "delegated-approval");
    const id = randomUUID(), socket = connect(socketPath);
    out({ type: "system", subtype: "init", session_id: sessionId, model: "claude-fixture", permissionMode: "default", tools: ["Bash"] });
    const decision = await new Promise((resolve, reject) => {
      socket.once("error", reject);
      socket.once("connect", () => socket.write(JSON.stringify({ t: "ask", id, kind: "permission", tool: plan.approve.tool_name, input: plan.approve.input }) + "\n"));
      createInterface({ input: socket }).on("line", line => {
        const answer = JSON.parse(line);
        if (answer.id === id) resolve(answer);
      });
    });
    socket.destroy();
    appendFileSync(receipts, JSON.stringify({ planKey: plan.key, id, decision }) + "\n");
    const reply = decision.behavior === "allow" ? plan.reply : plan.replyIfDenied;
    assert.equal(typeof reply, "string");
    out({ type: "assistant", message: { content: [{ type: "text", text: reply }] } });
    out({ type: "result", is_error: false, stop_reason: "end_turn", result: reply, usage: { input_tokens: 1, output_tokens: 1 } });
  });
}
