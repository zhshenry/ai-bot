import { useRef, useState } from "react";
import { Search, X } from "lucide-react";
import {
  filterShortcutGroups,
  shortcutCategory,
  shortcutDescription,
  shortcutGroupsFor,
  shortcutKeysForPlatform,
  type ShortcutItem,
} from "@/lib/keyboard-shortcuts";
import { useSendKey } from "@/lib/send-key";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";

function ShortcutRow({ item }: { item: ShortcutItem }) {
  return (
    <div className="contents" data-shortcut-id={item.id}>
      <SettingRow title={shortcutDescription(item)}>
        <div className="flex shrink-0 items-center gap-1">
          {shortcutKeysForPlatform(item).map((key, index) => (
            <kbd key={index} className="inline-flex min-w-[22px] items-center justify-center rounded-md border border-hairline/60 bg-control px-1.5 py-0.5 font-mono text-[12px] font-semibold text-ink shadow-xs">
              {key}
            </kbd>
          ))}
        </div>
      </SettingRow>
    </div>
  );
}

export function ShortcutsPage() {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const groups = filterShortcutGroups(shortcutGroupsFor(useSendKey()), query);

  return (
    <>
      <SettingsGroup label={t("shortcuts.subtitle")}>
        <div className="flex h-9 items-center gap-2 rounded-lg border border-hairline/40 bg-inset px-3 focus-within:border-focus">
          <Search size={14} className="shrink-0 text-ink-secondary" aria-hidden="true" />
          <input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder={t("shortcuts.searchPlaceholder")} aria-label={t("shortcuts.search")}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none" />
          {query && <button type="button" aria-label={t("settings.search.clear")}
            onClick={() => { setQuery(""); inputRef.current?.focus(); }}
            className="ui-icon-button flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-menu-hover hover:text-ink">
            <X size={14} aria-hidden="true" />
          </button>}
        </div>
      </SettingsGroup>
      {groups.length === 0 ? <p role="status" className="py-4 text-center text-[13px] text-ink-secondary">{t("shortcuts.noMatch", { query })}</p> : groups.map((group) => (
        <SettingsGroup key={group.category} label={shortcutCategory(group)}>
          <SettingsRows>{group.items.map((item) => <ShortcutRow key={item.id} item={item} />)}</SettingsRows>
        </SettingsGroup>
      ))}
      <p className="text-[12px] leading-4 text-ink-secondary">
        {t("shortcuts.openHintBefore")} <kbd className="rounded bg-control px-1 py-0.5 font-mono text-[11px]">?</kbd> {t("shortcuts.openHintAfter")}
      </p>
    </>
  );
}
