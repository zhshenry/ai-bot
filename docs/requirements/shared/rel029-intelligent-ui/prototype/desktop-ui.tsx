import { memo, useCallback, useState, type ComponentProps } from "react";
import { interactiveReply } from "../../../../../src/components/interactive-reply.ts";
import type { Frame, Value } from "./validate.ts";
import { Card, Placeholder } from "./card.tsx";
import { dataset } from "./data.ts";
import styles from "./style.css?raw";

const css = document.createElement("style");
css.textContent = "@scope (.interactive-preview) {" + styles + "}" +
  `.interactive-preview {
    --blue: var(--color-accent); --blue-ink: var(--color-accent-text); --bg: var(--color-card);
    --tint: var(--color-raised-hover); --soft: var(--color-raised); --track: var(--color-raised-hover);
    --text: var(--color-ink); --muted: var(--color-ink-secondary); --hover: var(--color-raised-hover);
    --line: color-mix(in srgb,var(--color-ink) 12%,transparent); --border: var(--line);
    min-width: 0; white-space: normal; font-size: 14px; line-height: 1.5;
  }
  .interactive-preview .card { padding: 16px; }
  @container style(--code-color-scheme: light) {
    .interactive-preview .card { background-color: var(--color-menu); }
  }
  .interactive-preview .card h2 { font-size: 15px; font-weight: 600; }
  .interactive-preview .card-heading { margin-bottom: 14px; }
  .interactive-preview .metric b { font-size: 24px; }
  .interactive-preview .slider strong { font-size: 19px; }
  .interactive-preview :is(.slider,.metric,.choices label) { font-size: 13px; }`;
document.head.append(css);

const saved = new Map<string,Value[]>();
type Props = ComponentProps<NonNullable<typeof interactiveReply.Card>>;

function Content({block,identity}:Props) {
  const [initial] = useState(() => saved.get(identity));
  const remember = useCallback((view?: Frame) => {
    if (!view) return;
    saved.delete(identity);
    saved.set(identity,view.state);
    if (saved.size > 64) saved.delete(saved.keys().next().value!);
  },[identity]);
  if (block.pending) return <Placeholder title={block.title}/>;
  if (block.program?.version !== 1) return <small role="status">{block.issue ?? "当前无法显示交互内容"}</small>;
  const grant = block.program.binding && dataset(block.program.binding.ref);
  return <Card program={block.program} grant={grant} title={block.title} initial={initial} onFrame={remember}/>;
}

interactiveReply.Card = memo(function Preview({identity,block}:Props) {
  const key = JSON.stringify([identity,block.program]);
  return <div className="interactive-preview"><Content key={key} identity={key} block={block}/></div>;
}, (a,b) => a.identity === b.identity && JSON.stringify(a.block) === JSON.stringify(b.block));
