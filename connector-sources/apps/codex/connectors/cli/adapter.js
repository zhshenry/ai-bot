export default Object.assign((operation, { tokens }) => {
  if (operation === "codexMapping") return {
    sourceKinds: ["cli", "vscode", "exec", "appServer", "unknown"],
    childKinds: ["subAgent", "subAgentReview", "subAgentCompact", "subAgentThreadSpawn", "subAgentOther"],
    childKeys: ["subagent", "subAgent", "sub_agent"],
    guardian: ["guardian"],
    title: ["name", "preview"],
    status: ["type", "state"],
    data: ["data", "items"],
    cursor: ["nextCursor", "next_cursor"],
    model: ["model", "modelId", "model_id", "id"],
    efforts: ["supportedReasoningEfforts", "supported_reasoning_efforts"],
    errors: { "-32601": "unsupported" }
  };
  if (operation !== "cliVersion") throw new Error("Unsupported operation");
  const banner = tokens.join(" ");
  const named = /\b(?:codex(?: cli)?)(?: version)? v?(\d+\.\d+\.\d+\S*)/i.exec(banner);
  const standalone = /^(?:version )?v?(\d+\.\d+\.\d+\S*)\b/i.exec(banner);
  return named?.[1] ?? standalone?.[1] ?? null;
}, { operations: ["codexMapping"] })
