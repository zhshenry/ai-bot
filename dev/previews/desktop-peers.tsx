import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DesktopAppCard } from "../../src/components/DesktopAppCard";
import type { DesktopPeerId } from "../../shared/desktop-peer";
import { StoreProvider } from "../../src/state/store";
import { loadLocale } from "../../src/lib/i18n";
import "../../src/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("language") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
function Preview() {
  const [selected, setSelected] = useState<DesktopPeerId | null>(null);
  return <main className="mx-auto max-w-3xl space-y-5 p-6" data-peer-preview>
    {selected ? <><button type="button" onClick={() => setSelected(null)}>← Apps</button><DesktopAppCard id={selected} /></> : ["qoder-cn-desktop", "trae-cn-desktop"].map(id => <DesktopAppCard key={id} id={id as DesktopPeerId} onOpen={() => setSelected(id as DesktopPeerId)} />)}
  </main>;
}
createRoot(document.getElementById("root")!).render(<StoreProvider><Preview /></StoreProvider>);
