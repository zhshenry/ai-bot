export default Object.assign((operation, { tokens }) => {
  if (operation === "sessionMapping") return { title: ["customTitle", "name", "sessionTitle"] };
  if (operation !== "cliVersion") throw new Error("Unsupported operation");
  const banner = tokens.join(" ");
  const named = /\b(?:claude(?: code)?)(?: version)? v?(\d+\.\d+\.\d+\S*)/i.exec(banner);
  const standalone = /^(?:version )?v?(\d+\.\d+\.\d+\S*)\b/i.exec(banner);
  return named?.[1] ?? standalone?.[1] ?? null;
}, { operations: ["sessionMapping"] })
