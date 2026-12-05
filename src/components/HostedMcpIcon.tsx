import type { HostedMcpApp } from "@/lib/hosted-mcp-apps";

/** The service's logo, or its glyph on a neutral tile. */
export function HostedMcpIcon({ app, large = false }: { app: HostedMcpApp; large?: boolean }) {
  if ("image" in app.icon) return <img src={app.icon.image} alt="" className={large ? "size-14 shrink-0 rounded-2xl object-contain" : "size-10 shrink-0 rounded-xl object-contain"} />;
  const Glyph = app.icon.glyph;
  return <span className={large ? "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-raised text-ink-secondary" : "flex size-10 shrink-0 items-center justify-center rounded-xl bg-raised text-ink-secondary"}><Glyph size={large ? 28 : 19} aria-hidden="true" /></span>;
}
