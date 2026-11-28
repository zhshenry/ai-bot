import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties } from "react";
import { mascotBodyColorSchema } from "../../shared/bot-avatar";
import { avatarMarks } from "@/lib/avatar-marks";
import { MAUS_STATES, type MausState } from "@/lib/mascot";
import { onoActivity, onoColor } from "@/lib/ono-mascot";
import type { MausAvatarHandle, MausAvatarProps } from "./Avatar";
import { characterArt, graphicArt, graphicPlate, type CharacterPrimitive, type GraphicPart } from "./ono-avatar-art";
import "./ono-avatar.css";

function bodyPart(part: CharacterPrimitive, key: number, paint?: string) {
  if (part[0] === "circle") return <circle key={key} cx={part[1]} cy={part[2]} r={part[3]} />;
  if (part[0] === "rect") return <rect key={key} x={part[1]} y={part[2]} width={part[3]} height={part[4]} rx={part[5]} />;
  if (part[0] === "path") return <path key={key} d={part[1]} />;
  return <polygon key={key} points={part[1]} stroke={paint} strokeWidth={paint ? part[2] : undefined} strokeLinejoin="round" />;
}

function graphicPart(part: GraphicPart, key: number, ink: Record<"a" | "b" | "bg", string>) {
  if (part[0] === "circle") return <circle key={key} cx={part[1]} cy={part[2]} r={part[3]} fill={ink[part[4]]} />;
  if (part[0] === "ring") return <circle key={key} cx={part[1]} cy={part[2]} r={part[3]} strokeWidth={part[4]} stroke={ink[part[5]]} fill="none" />;
  if (part[0] === "rect") {
    const [, x, y, width, height, radius, color, gap] = part;
    return <g key={key}>{gap && <rect x={x - gap.gap} y={y - gap.gap} width={width + gap.gap * 2} height={height + gap.gap * 2} rx={radius + gap.gap} fill={ink.bg} />}<rect x={x} y={y} width={width} height={height} rx={radius} fill={ink[color]} /></g>;
  }
  if (part[0] === "path") return <path key={key} d={part[1]} fill={ink[part[2]]} />;
  if (part[0] === "line") return <path key={key} d={part[1]} strokeWidth={part[2]} stroke={ink[part[3]]} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
  return <polygon key={key} points={part[1]} strokeWidth={part[2]} stroke={ink[part[3]]} fill={ink[part[3]]} strokeLinejoin="round" />;
}

export const OnoAvatar = forwardRef<MausAvatarHandle, MausAvatarProps>(function OnoAvatar({
  bodyId, color, size = 44, state = "idle", motion = "none", motionKey = 0, animated, trackPointer = true,
  label, kind, bodyColor, gradient,
}, ref) {
  const node = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [beat, setBeat] = useState("none");
  const [face, setFace] = useState<MausState | null>(null);
  const [gesture, setGesture] = useState<"blink" | "spin" | null>(null);
  const activity = onoActivity(face ?? state, beat === "none" ? "none" : motion);
  const looping = ["thinking", "searching", "working", "sending", "replying", "waiting_bot"].includes(activity);
  const live = animated !== false && looping;
  const id = useId();
  const figure = bodyId?.startsWith("ono-") ? bodyId.slice(4) : "ring";
  const shape = characterArt.find((entry) => entry.id === figure);
  const graphic = graphicArt.find((entry) => entry.id === figure);
  const palette = onoColor(color);
  const custom = mascotBodyColorSchema.safeParse(bodyColor).data;
  const paint = `url(#${id}-paint)`;
  const fill = custom ?? palette.base;
  const high = custom ? `color-mix(in srgb, ${custom} 50%, white)` : palette.hi;
  const low = custom ? `color-mix(in srgb, ${custom} 75%, black)` : palette.lo;
  const soft = custom ? `color-mix(in srgb, ${custom} 12%, white)` : palette.soft;
  const eyes = palette.deep;
  const eye = shape?.eye[0] === "small" ? { gap: 18, width: 9, height: 18 } : { gap: 22, width: 10.5, height: 21 };

  useImperativeHandle(ref, () => ({
    blink: () => { clearTimeout(timer.current); setGesture("blink"); timer.current = setTimeout(() => setGesture(null), 350); },
    spin: (durationMs = 700) => { clearTimeout(timer.current); setGesture("spin"); timer.current = setTimeout(() => setGesture(null), durationMs); },
    setExpression: (index) => setFace(MAUS_STATES[index] ?? null),
  }));
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (motion === "none" || animated === false) { setBeat("none"); return; }
    setBeat(`${motion}-${motionKey}`);
    const timeout = setTimeout(() => setBeat("none"), 1100);
    return () => clearTimeout(timeout);
  }, [motion, motionKey, animated]);
  useEffect(() => {
    const element = node.current;
    if (!live || !element) return;
    let visible = true;
    const sync = () => { element.dataset.paused = String(document.hidden || !visible); };
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    observer?.observe(element);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => { observer?.disconnect(); document.removeEventListener("visibilitychange", sync); delete element.dataset.paused; };
  }, [live]);

  return (
    <span {...avatarMarks(kind, "mascot")} ref={node} className="ono-avatar" data-figure={figure}
      data-state={activity} data-loop={live} data-static={animated === false} data-blink={gesture === "blink"}
      data-spin={gesture === "spin"} data-interactive={trackPointer && animated !== false}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ "--ono-size": `${size}px` } as CSSProperties}>
      <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
        <g className="ono-avatar-interaction"><g className="ono-avatar-body">
          {shape && <>
            <defs>
              <radialGradient id={`${id}-paint`} gradientUnits="userSpaceOnUse" cx="40" cy="34" r="66" fx="33" fy="25">
                <stop offset="0" stopColor={gradient?.[0] ?? high} /><stop offset="0.48" stopColor={gradient?.[1] ?? fill} /><stop offset="1" stopColor={gradient?.[2] ?? low} />
              </radialGradient>
              <clipPath id={`${id}-clip`}>{shape.prims.map((part, index) => bodyPart(part, index))}</clipPath>
            </defs>
            <g fill={paint}>{shape.prims.map((part, index) => bodyPart(part, index, paint))}</g>
            {shape.core && <circle cx={shape.core[0]} cy={shape.core[1]} r={shape.core[2]} fill={palette.id === "graphite" ? "#15181D" : soft} stroke={low} strokeOpacity="0.22" strokeWidth="1.5" />}
            <g clipPath={`url(#${id}-clip)`}><ellipse cx={shape.hl[0]} cy={shape.hl[1]} rx={shape.hl[2]} ry={shape.hl[3]} transform={`rotate(${shape.hl[4]} ${shape.hl[0]} ${shape.hl[1]})`} fill="#FFFFFF" opacity="0.42" /></g>
            <g className="ono-avatar-eyes" style={{ transformOrigin: `50px ${shape.eye[1]}px` }}>{[-1, 1].map((side) => {
              const x = 50 + side * eye.gap / 2 - eye.width / 2, y = shape.eye[1] - eye.height / 2;
              return <g key={side} className="ono-avatar-eye" style={{ transformOrigin: `${50 + side * eye.gap / 2}px ${shape.eye[1]}px` }}>
                <rect x={x} y={y} width={eye.width} height={eye.height} rx={eye.width / 2} fill={eyes} />
                {palette.id !== "graphite" && <circle cx={x + eye.width * .66} cy={y + 4.2} r="1.8" fill="#FFFFFF" opacity="0.85" />}
              </g>;
            })}</g>
          </>}
          {graphic && <>
            <path d={graphicPlate} fill={soft} stroke={low} strokeOpacity="0.16" strokeWidth="2" />
            <g transform={graphic.offsetX ? `translate(${graphic.offsetX} 0)` : undefined}>{graphic.parts.map((part, index) => graphicPart(part, index, { a: low, b: palette.id === "graphite" ? high : fill, bg: soft }))}</g>
          </>}
        </g></g>
      </svg>
    </span>
  );
});
