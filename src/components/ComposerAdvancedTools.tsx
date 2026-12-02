import { personPin, type Place } from "@/lib/place";
import type { Bot, Task } from "@/state/store";
import { GoalToggle } from "./ComposerPlusMenu";
import { ModelPicker } from "./ModelPicker";
import { PhonePlus } from "./PhonePlus";
import { PlaceChip } from "./PlaceChip";

export function ComposerAdvancedTools({ bot, task, locked, remoteClient, onAttach, goal, teach, callBotId, onPin }: {
  /** The bot as this conversation runs it; undefined in a room. */
  bot?: Bot;
  task?: Pick<Task, "surface" | "surfaceAuto"> | null;
  locked: boolean;
  remoteClient: boolean;
  onAttach: () => void;
  goal?: { on: boolean; onToggle: () => void; solo?: boolean };
  teach?: () => void;
  callBotId?: string;
  onPin: (surface: Place | null) => void;
}) {
  const place = bot && !remoteClient ? { bot, task, disabled: Boolean(bot.busy), onPin } : undefined;
  return (
    <div data-composer-tools className="flex min-w-0 flex-wrap items-center gap-1">
      {!locked && (
        <PhonePlus quiet onAttach={onAttach} goal={goal} teach={teach} callBotId={callBotId}
          place={place} />
      )}
      {bot && <ModelPicker key={bot.threadId} bot={bot} threadId={bot.threadId} quiet />}
      {!locked && goal?.on && <GoalToggle {...goal} />}
      {!locked && place && personPin(task) && <PlaceChip bot={place.bot} task={task} live={place.disabled} disabled={place.disabled} onPin={onPin} />}
    </div>
  );
}
