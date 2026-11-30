

import { useEffect, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { SettingsDisclosureRow } from "../SettingsPrimitives";
import { useSettingsShell } from "./settings-shell";

export function AdvancedSection({ anchor, also = [], children, label, description }: { anchor: string; also?: string[]; children: ReactNode; label?: string; description?: ReactNode }) {
  const { anchor: asked } = useSettingsShell();
  const matches = asked === anchor || Boolean(asked && also.includes(asked));
  const [open, setOpen] = useState(matches);
  useEffect(() => { if (matches) setOpen(true); }, [matches, asked]);
  return <SettingsDisclosureRow id={"advanced-" + anchor} block={anchor} title={label ?? t("settings.general.advanced")} description={description} open={open} onToggle={() => setOpen(value => !value)}>
    <div className="flex min-w-0 flex-col gap-4 py-3">{children}</div>
  </SettingsDisclosureRow>;
}

export function AdvancedPagePart({ children }: { anchor: string; also?: string[]; children: ReactNode }) { return <>{children}</>; }
