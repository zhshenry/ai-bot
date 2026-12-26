export const NATIVE_PRODUCT_PAIRS = [
  { cli: "claude", name: "Claude Code", desktop: "claude-desktop" },
  { cli: "codex", name: "Codex", desktop: "codex-desktop" },
  { cli: "grok", name: "Grok Build", desktop: "cursor-desktop" },
  { cli: "deepseek", name: "DeepSeek Harness", desktop: "deepseek-desktop" },
  { cli: "trae-cn", name: "TRAE CN", desktop: "trae-cn-desktop" },
  { cli: "qoder-cn", name: "Qoder CN", desktop: "qoder-cn-desktop" },
] as const;

export function nativeProductRoutes(ids: readonly string[]) {
  const routes = new Map<string, string>();
  if (ids.includes("workbuddy-code")) routes.set("auto:workbuddy-code", "workbuddy-code");
  for (const { cli, desktop } of NATIVE_PRODUCT_PAIRS) {
    const choices = (cli === "grok" ? [cli, "cursor", desktop] : [cli, desktop]).filter(id => ids.includes(id));
    if (choices.length > 1) routes.set("auto:" + cli, choices[0]);
  }
  return routes;
}

export function nativeTaskDefaults(ids: readonly string[]) {
  return NATIVE_PRODUCT_PAIRS.flatMap(({ name, cli, desktop }) => {
    const id = (cli === "grok" ? [cli, "cursor", desktop] : [cli, desktop]).find(source => ids.includes(source));
    return id ? [`${name}=${id}`] : [];
  });
}
