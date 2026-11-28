import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { bodyName, colorName } from "@/lib/mascot-names";
import { ONO_COLORS, onoBody, onoColor } from "@/lib/ono-mascot";
import { botAvatarCharacters, botAvatarGraphics } from "../../shared/ono-avatar";
import type { Bot } from "@/state/store";
import { MausAvatar } from "./Avatar";
import { Segmented } from "./bot-panel/rows";
import type { AvatarPatch } from "./avatar-editing";

export function OnoMascotPicker({ bot, disabled = false, showShapes = true, onPatch }: { bot: Bot; disabled?: boolean; showShapes?: boolean; onPatch(patch: AvatarPatch): void }) {
  const selected = onoBody(bot.mascotBody);
  const [category, setCategory] = useState<"character" | "graphic">((botAvatarGraphics.some(({ id }) => selected === `ono-${id}`)) ? "graphic" : "character");
  useEffect(() => {
    if (selected) setCategory(botAvatarGraphics.some(({ id }) => selected === `ono-${id}`) ? "graphic" : "character");
  }, [selected]);
  const choose = (patch: AvatarPatch) => onPatch(showShapes ? { ...patch, avatarCrop: "mascot" } : patch);
  const shapes = category === "character" ? botAvatarCharacters : botAvatarGraphics;
  const picture = Boolean(bot.avatarUrl) && bot.avatarCrop !== "mascot";
  return (
    <div data-ono-picker className="space-y-3">
      {showShapes && <><Segmented attr="data-ono-kind" label={t("onoAvatar.kind")} value={category} onChange={setCategory} options={[
        { value: "character", label: t("onoAvatar.characters"), disabled },
        { value: "graphic", label: t("onoAvatar.graphics"), disabled },
      ]} />
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={t("botIdentity.body")}>
        {shapes.map(({ id }) => {
          const body = `ono-${id}` as const;
          return <button key={id} type="button" data-ono-body={body} disabled={disabled}
            aria-label={t("mascot.useBody", { name: bodyName(body) })} aria-pressed={!picture && selected === body} title={bodyName(body)}
            onClick={() => choose({ mascotBody: body, mascotMaterial: null })}
            className={cn("flex h-[54px] items-center justify-center rounded-xl transition-colors disabled:opacity-50", !picture && selected === body ? "bg-accent/10 ring-1 ring-inset ring-accent/40" : "hover:bg-ink/[0.05]")}>
            <MausAvatar color={bot.color} bodyId={body} bodyColor={bot.mascotBodyColor} size={40} animated={false} trackPointer={false} />
          </button>;
        })}
      </div></>}
      <div className="border-t border-hairline/60 pt-3">
        <div className="mb-2 text-[12px] text-ink-secondary">{t("botIdentity.color")}</div>
        <div role="group" aria-label={t("botIdentity.color")} className="flex flex-wrap items-center gap-2.5 px-1 py-0.5">
          {ONO_COLORS.map((color) => <button key={color} type="button" data-ono-color={color} disabled={disabled}
            aria-label={t("mascot.useColor", { color: colorName(color) })} title={colorName(color)}
            aria-pressed={!bot.mascotBodyColor && onoColor(bot.color).id === onoColor(color).id}
            onClick={() => choose({ color, ...(showShapes ? { mascotBody: selected ?? "ono-ring" } : {}), mascotBodyColor: null })}
            style={{ background: onoColor(color).base }}
            className={cn("size-6 shrink-0 rounded-full disabled:opacity-50", !bot.mascotBodyColor && onoColor(bot.color).id === onoColor(color).id && "ring-2 ring-accent ring-offset-2 ring-offset-menu")} />)}
        </div>
      </div>
    </div>
  );
}
