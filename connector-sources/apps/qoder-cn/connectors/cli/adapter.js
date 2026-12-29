export default Object.assign((operation, { tokens }) => {
  if (operation === "sessionMapping") return { title: ["title", "customTitle", "sessionTitle"] };
  if (operation !== "cliVersion") throw new Error("Unsupported operation");
  const banner = tokens.join(" ");
  const named = /\b(?:qoderclicn|qodercn|qoder(?: cli)?(?: cn)?)(?: version)? v?(\d+\.\d+\.\d+\S*)/i.exec(banner);
  const standalone = /^(?:version )?v?(\d+\.\d+\.\d+\S*)\b/i.exec(banner);
  return named?.[1] ?? standalone?.[1] ?? null;
}, { operations: ["sessionMapping"] })
