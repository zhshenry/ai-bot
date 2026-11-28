// Local presentation for saved server entries.
// The buying sheet's main-process side: the email sign-in, the kept checkout page, the Cloud's name and colour, and
// "{name} is ready". Every handler takes the page's words as plain text and checks them here; no token, checkout
// address or account leaves main (Copy link writes the clipboard from here).
import environments from "./environments.cjs";

import { CLOUD_HOME_NAME } from "./cloud-home.mjs";

import { dotIcons } from "./color-dot.mjs";


export const CLOUD_COLORS = environments.ENTRY_COLORS;

export const DEFAULT_CLOUD_COLOR = "blue";

export const CLOUD_NAME_MAX = 28;

/** Each colour in the default skin (src/lib/mascot.ts MAUS_COLORS), for the native menu's dot; the page uses the skin's own. */
export const CLOUD_COLOR_HEX = Object.freeze({ blue: "#377FE6", teal: "#01A492", purple: "#8057C8", orange: "#E78531", red: "#D94B52", yellow: "#D8A729" });

// oxlint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/;


export function cleanCloudName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name && [...name].length <= CLOUD_NAME_MAX && !CONTROL.test(name) ? name : null;
}

export const cleanCloudColor = value => (CLOUD_COLORS.includes(value) ? value : null);


/** The native switcher's dot for a saved colour (14 pt, sharp at 2x), drawn once per colour; null where it cannot be drawn. */
export const colorDotIcons = nativeImage => dotIcons(nativeImage, CLOUD_COLOR_HEX);


const listedOf = saved => (saved.listed === null || typeof saved.listed === "string" ? { listed: saved.listed } : {});


/** The name and colour chosen while the Cloud is set up, kept for its account (userData), with the name the Admin
 * listed it under then (`listed`, null while it listed none). */
export function lookFile(file, fs) {
  let cached;
  return {
    read() {
      if (cached !== undefined) return cached;
      try {
        const saved = JSON.parse(fs.readFileSync(file(), "utf8"));
        cached = typeof saved?.accountId === "string" && cleanCloudName(saved.name) && cleanCloudColor(saved.color)
          ? { accountId: saved.accountId, name: cleanCloudName(saved.name), color: saved.color, ...listedOf(saved) } : null;
      } catch { cached = null; }
      return cached;
    },
    write(value) {
      cached = value;
      try { fs.writeFileSync(file(), JSON.stringify(value), { mode: 0o600 }); } catch {}
    },
  };
}


/** One answer to "what is this Cloud called, in which colour": its Servers entry once listed, else what was chosen, else My Cloud. */
export function createCloudLook({ store, accountId, homeEntry, saveEntry, listedName = () => null }) {
  const chosen = () => { const saved = store.read(); return saved && saved.accountId === accountId() ? { name: saved.name, color: saved.color } : null; };
  const current = () => {
    const entry = homeEntry();
    if (entry) return { name: entry.name, color: cleanCloudColor(entry.color) ?? DEFAULT_CLOUD_COLOR };
    return chosen() ?? { name: CLOUD_HOME_NAME, color: DEFAULT_CLOUD_COLOR };
  };
  return {
    /** For the Servers entry made when the Cloud is ready (cloud-home.mjs withCloudHome). */
    pending: chosen,
    current,
    save(name, color) {
      const look = { name: cleanCloudName(name), color: cleanCloudColor(color) };
      if (!look.name || !look.color) throw new Error(`Choose a name of up to ${CLOUD_NAME_MAX} characters and one of the colours.`);
      const id = accountId();
      if (id) store.write({ accountId: id, ...look, listed: listedName() ?? null });
      const entry = homeEntry();
      if (entry) saveEntry(entry.origin, look);
      return current();
    },
    /** The name My Cloud's entry carries while the Admin lists it as `listed`: the one chosen here, until the Admin's
     * name differs from the one it had when it was chosen (renamed there), which from then on is the one answer. */
    homeName(listed) {
      const saved = store.read();
      if (!saved || saved.accountId !== accountId() || !("listed" in saved)) return listed;
      if (saved.listed === listed) return saved.name;
      if (saved.listed === null) { store.write({ ...saved, listed }); return saved.name; }
      const { listed: _before, ...chosen } = saved;
      store.write({ ...chosen, name: cleanCloudName(listed) ?? saved.name });
      return listed;
    },
  };
}
