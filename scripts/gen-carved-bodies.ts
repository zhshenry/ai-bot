/**
 * Bakes every festival pack into `shared/carved-bodies.ts`. Run with `pnpm gen:carved`.
 *
 * Each pack's drawings live in `scripts/mascot-bodies/<pack>.ts`, in a 240-unit square
 * centred on x = 120.
 *
 * Loaded by `node --experimental-strip-types`, so only erasable type syntax.
 */

import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { toPath } from "./mascot-bodies/draw.ts"
import type { Def, Eyes, Fill } from "./mascot-bodies/carved.ts"
import { DIWALI } from "./mascot-bodies/diwali.ts"
import { HALLOWEEN } from "./mascot-bodies/halloween.ts"

/** Picker order: each pack's ids, in its drawing order. */
const PACKS: ReadonlyArray<[string, Def[]]> = [["halloween", HALLOWEEN], ["diwali", DIWALI]]
const DEFS = PACKS.flatMap(([, defs]) => defs)

const quote = (s: string) => JSON.stringify(s)

interface Baked {
  id: string
  name: string
  paint: Def["paint"]
  bone: string | null
  eyes: Eyes
  clip: string
  parts: Array<{ fill: Fill; d: string }>
}

const BAKED: Baked[] = DEFS.map((def) => ({
  id: def.id,
  name: def.name,
  paint: def.paint,
  bone: def.bone,
  eyes: { ...def.eyes, mouth: def.eyes.mouth ?? true, mouthInk: def.eyes.mouthInk ?? def.eyes.ink, mouthY: def.eyes.mouthY ?? null },
  clip: toPath(def.face),
  parts: def.parts.map(([field, fill]) => ({ fill, d: toPath(field) })),
}))

function emitTs(): string {
  const entries = BAKED.map((body) => {
    const parts = body.parts.map((part) => `      { fill: ${quote(part.fill)}, d: ${quote(part.d)} },`)
    return [
      `  ${body.id}: {`,
      `    id: ${quote(body.id)},`,
      `    name: ${quote(body.name)},`,
      `    paint: ${quote(body.paint)},`,
      `    bone: ${body.bone ? quote(body.bone) : "null"},`,
      `    eyes: ${JSON.stringify(body.eyes).replace(/"(\w+)":/g, "$1: ").replace(/,(?=\w)/g, ", ")},`,
      `    clip: ${quote(body.clip)},`,
      `    parts: [`,
      ...parts,
      `    ],`,
      `  },`,
    ].join("\n")
  })
  const packs = PACKS.map(([pack, defs]) => {
    const upper = pack.toUpperCase()
    const type = pack[0].toUpperCase() + pack.slice(1)
    return [
      `/** Every ${type} body id, in the order the picker shows them. */`,
      `export const ${upper}_BODY_IDS = [${defs.map((def) => quote(def.id)).join(", ")}] as const;`,
      ``,
      `export type ${type}BodyId = (typeof ${upper}_BODY_IDS)[number];`,
    ].join("\n")
  })
  const all = PACKS.map(([pack]) => `...${pack.toUpperCase()}_BODY_IDS`).join(", ")
  return `/**
 * The festival bodies a bot can wear, drawn flat with a carved face.
 *
 * GENERATED FILE — do not hand-edit. Run \`pnpm gen:carved\` to rebuild it from
 * \`scripts/gen-carved-bodies.ts\`.
 *
 * Drawn flat: the bot's own colour (or a pale or fixed stand-in), a few fixed-colour accents
 * and a carved face. Paths are in a 240-unit square centred on x = 120.
 */

${packs.join("\n\n")}

export const CARVED_BODY_IDS = [${all}] as const;

export type CarvedBodyId = (typeof CARVED_BODY_IDS)[number];

export interface CarvedEyes {
  /** Rest position of the pair's centre. */
  cx: number;
  cy: number;
  /** Half the distance between the two eyes. */
  dx: number;
  /** Resting pill size. */
  w: number;
  h: number;
  /** Diameter when startled. */
  round: number;
  ink: string;
  /** False when the drawing carries its own mouth. */
  mouth: boolean;
  mouthInk: string;
  /** Where the smile sits when it can't hang under the eyes. */
  mouthY: number | null;
}

export interface CarvedBody {
  id: CarvedBodyId;
  /** Human-readable name, used for the picker and the accessible label. */
  name: string;
  /** "bot" fills with the bot's colour, "pale" with a near-white tint of it, "bone" with \`bone\`. */
  paint: "bot" | "pale" | "bone";
  bone: string | null;
  eyes: CarvedEyes;
  /** Where the eyes may show. */
  clip: string;
  /** Draw order, bottom first. "body" is the paint; "accent" is the bot's colour. */
  parts: ReadonlyArray<{ fill: string; d: string }>;
}

export const CARVED_BODIES: Record<CarvedBodyId, CarvedBody> = {
${entries.join("\n")}
};
`
}

const out = fileURLToPath(new URL("../shared/carved-bodies.ts", import.meta.url))
writeFileSync(out, emitTs())
console.log(`wrote ${BAKED.length} carved bodies to shared/carved-bodies.ts`)
