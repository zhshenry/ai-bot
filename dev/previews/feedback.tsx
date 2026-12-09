import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { FeedbackDialog } from "../../src/components/feedback/FeedbackDialog";
import { loadLocale } from "../../src/lib/i18n";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const language = params.get("lang") === "en" ? "en" : "zh";
document.documentElement.dataset.skin = params.get("skin") === "midnight" ? "midnight" : "daylight";
function Preview() {
  const [open, setOpen] = useState(true);
  return open ? createElement(FeedbackDialog, { onClose: () => setOpen(false) }) : createElement("button", { onClick: () => setOpen(true) }, "AI Bot feedback");
}
void loadLocale(language).then(() => createRoot(document.getElementById("root")!).render(createElement(Preview)));
