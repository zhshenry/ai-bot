import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DesktopAppCard } from "../../src/components/DesktopAppCard";
import { StoreProvider } from "../../src/state/store";
import { loadLocale } from "../../src/lib/i18n";
import "../../src/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("language") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
function Preview() {
  const [open, setOpen] = useState(true);
  return <main className="mx-auto max-w-3xl space-y-4 p-6"><button type="button" onClick={() => setOpen(value => !value)}>Toggle fixture detail</button>{open && <DesktopAppCard id="workbuddy-desktop" />}</main>;
}
createRoot(document.getElementById("root")!).render(<StoreProvider><Preview /></StoreProvider>);
