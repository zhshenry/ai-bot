import { botAvatarCharacters, onoBody, type OnoBodyId } from "../shared/ono-avatar.ts";
import { MAUS_COLOR_NAMES, type MausColor } from "../shared/wire.ts";

export const STARTER_COLORS: readonly MausColor[] = MAUS_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
const ROTATION: readonly MausColor[] = ["green", "blue", "red", "orange", "purple", "cyan", "pink", "yellow", "teal", "coral"];

/** The colour of the bot made `index`-th when nothing else picks one. */
export const rotationColor = (index: number): MausColor => ROTATION[index % ROTATION.length]!;

const characters = botAvatarCharacters.map(({ id }) => `ono-${id}` as const);

export function freshBody(bots: ReadonlyArray<{ mascotBody?: string | null }>, random = Math.random): OnoBodyId {
  const worn = new Set(bots.map(bot => onoBody(bot.mascotBody)));
  const unworn = characters.filter(body => !worn.has(body));
  const pool = unworn.length ? unworn : characters;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}

export function freshLook(
  bots: ReadonlyArray<{ color: MausColor; mascotBody?: string | null }>,
  random: () => number = Math.random,
): { color: MausColor; mascotBody: OnoBodyId } {
  const unworn = STARTER_COLORS.filter((color) => !bots.some((bot) => bot.color === color));
  const pool = unworn.length ? unworn : STARTER_COLORS;
  return { color: pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!, mascotBody: freshBody(bots, random) };
}
