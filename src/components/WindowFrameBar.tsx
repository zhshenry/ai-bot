import { useEffect } from "react";

import { sayFrameDrawn } from "@/lib/chrome-rail";
import { cn } from "@/lib/cn";
import { ChromeRailToggle } from "./ChromeRailToggle";
import { captionChrome, useDesktopCapabilities, windowFrameable, windowFramed } from "./DesktopCapabilities";
import { FrameBarPinnedPages } from "./FrameBarPinnedPages";
import { NotificationBell } from "./NotificationsPanel";
import { UpdateIndicator } from "./UpdateIndicator";
import { DesktopIslandToggle } from "./island/DesktopIslandToggle";

/** A button in the frame's top bar: small, quiet, the bar's height and no more. */
export const FRAME_BAR_BUTTON = "flex size-[22px] shrink-0 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-ink/[0.07] hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";


export function WindowFrameBar({ notifications = false, sidebarUpdate = false }: { notifications?: boolean; sidebarUpdate?: boolean }) {
  const { capabilities } = useDesktopCapabilities();
  const frameable = windowFrameable(capabilities), framed = windowFramed(capabilities);
  useEffect(() => { if (frameable) sayFrameDrawn(framed); }, [frameable, framed]);
  if (!framed) return window.ogb?.island ? <div className="flex h-9 shrink-0 items-center justify-end bg-app px-3"><DesktopIslandToggle /></div> : null;
  const { dragProps } = captionChrome(capabilities.windowChrome);
  return (
    <div
      data-window-frame-bar
      {...dragProps}
      className="ml-[calc(-1*var(--rail-beside,0px))] grid h-9 shrink-0 grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center bg-frame"
    >
      {}
      <div data-frame-bar-start className={cn("flex items-center gap-0.5", "pl-[calc(var(--rail-beside,0px)+8px)]")}>
        <ChromeRailToggle bar={FRAME_BAR_BUTTON} />
        <FrameBarPinnedPages />
      </div>
      <span aria-hidden="true" />
      <div data-frame-bar-end className={cn("flex items-center justify-end gap-0.5", "pr-[140px]")}>
        <DesktopIslandToggle />
        {!sidebarUpdate && <UpdateIndicator bar={FRAME_BAR_BUTTON} />}
        {notifications && <NotificationBell bar={FRAME_BAR_BUTTON} />}
      </div>
    </div>
  );
}
