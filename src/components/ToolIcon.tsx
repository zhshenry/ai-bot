import { FolderOpen, Globe, Link2, Monitor, Terminal, Wrench } from "lucide-react";
import { cn } from "@/lib/cn";
import type { describeTool } from "@/lib/tool-approval-display";
import { CodexMark } from "./ProviderIcons";

export function ToolIcon({ display, small = false }: { display: Pick<ReturnType<typeof describeTool>, "icon">; small?: boolean }) {
  const size = small ? 20 : 26;
  const { icon } = display;
  const Glyph = { file: FolderOpen, computer: Monitor, browser: Globe, terminal: Terminal, link: Link2, tool: Wrench, codex: CodexMark, github: Link2, gmail: Link2 }[icon];
  return <span aria-hidden="true" className={cn("grid shrink-0 place-items-center", !small && "size-11 rounded-[14px] bg-ink/[0.04]",
    icon === "file" && "bg-accent/10 text-accent-text", icon === "computer" && "text-ink-secondary", icon === "browser" && "text-success")}>
    {icon === "github" || icon === "gmail"
      ? <img src={`/app-logos/${icon}.png`} alt="" width={size} height={size} className="rounded-md object-contain" />
      : <Glyph size={size} />}
  </span>;
}
