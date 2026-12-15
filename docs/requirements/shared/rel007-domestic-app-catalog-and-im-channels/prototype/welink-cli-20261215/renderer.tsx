import { createRoot } from "react-dom/client";
import { loadLocale } from "../../../../../../src/lib/i18n";
import { NativeOfficeCard } from "../../../../../../src/components/NativeOfficeCard";
import { FeedbackDialog } from "../../../../../../src/components/feedback/FeedbackDialog";

const query = new URLSearchParams(location.search);
await loadLocale(query.get("lang") || "zh");
document.documentElement.dataset.skin = query.get("theme") || "daylight";
createRoot(document.getElementById("root")!).render(query.get("page") === "office" ? <main className="mx-auto max-w-lg p-6"><NativeOfficeCard id="welink" page refreshKey={0} onConnection={() => {}} /></main> : <FeedbackDialog onClose={() => {}} />);
