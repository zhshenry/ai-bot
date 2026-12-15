import { createRoot } from "react-dom/client";
import { loadLocale } from "../../../../../../src/lib/i18n";
import { FeedbackDialog } from "../../../../../../src/components/feedback/FeedbackDialog";

const query = new URLSearchParams(location.search);
await loadLocale(query.get("lang") || "zh");
document.documentElement.dataset.skin = query.get("theme") || "daylight";
const root = createRoot(document.getElementById("root")!);
root.render(<FeedbackDialog onClose={() => root.unmount()} />);
