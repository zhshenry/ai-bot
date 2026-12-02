import { expect, it } from "vitest";
import { ChatMcpClient } from "./chat-mcp-tools.ts";

const script = `
const lines = require("node:readline").createInterface({input:process.stdin});
let pending;
const send = frame => process.stdout.write(JSON.stringify({jsonrpc:"2.0",...frame})+"\\n");
lines.on("line", line => {
  const frame = JSON.parse(line);
  if(frame.method === "initialize") send({id:frame.id,result:{}});
  else if(frame.method === "tools/call") {pending=frame.id;send({id:"approval",method:"elicitation/create",params:{mode:"form",message:"Fixture send preview"}});}
  else if(frame.id === "approval") {const allowed=frame.result?.action === "accept";send({id:pending,result:{content:[{type:"text",text:allowed?"sent-once":"denied"}],isError:!allowed}});}
});`;
const server = { command: process.execPath, args: ["-e", script], env: {} };

it("pauses a tool's deadline while the person reviews a server confirmation", async () => {
  const client = new ChatMcpClient(server, false, false, async form => {
    expect(form.message).toBe("Fixture send preview");
    await new Promise(resolve => setTimeout(resolve, 300));
    return { action: "accept", content: { approval_choice: "ALLOW_ONCE" } };
  });
  const signal = new AbortController().signal;
  try {
    await client.call("initialize", {}, signal, 10000);
    expect(await client.call("tools/call", { name: "send" }, signal, 100)).toMatchObject({ isError: false, content: [{ text: "sent-once" }] });
  } finally { await client.close(); }
}, 20000);

it("declines server confirmation when the client has no approval handler", async () => {
  const client = new ChatMcpClient(server);
  const signal = new AbortController().signal;
  try {
    await client.call("initialize", {}, signal, 10000);
    expect(await client.call("tools/call", { name: "send" }, signal, 1000)).toMatchObject({ isError: true, content: [{ text: "denied" }] });
  } finally { await client.close(); }
}, 20000);
