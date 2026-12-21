export default (operation, { tokens }) => {
  if (operation !== "cliVersion") throw new Error("Unsupported operation");
  const banner = tokens.join(" ");
  const named = /\b(?:codebuddy(?: code)?|workbuddy code)(?: version)? v?(\d+\.\d+\.\d+\S*)/i.exec(banner);
  const standalone = /^v?(\d+\.\d+\.\d+\S*)\b/i.exec(banner);
  return named?.[1] ?? standalone?.[1] ?? null;
}
