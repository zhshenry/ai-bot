// Security: the private folder, inside a bot's own workspace or Local VM workspace, where a secret the person gave for the
// bot's commands lives for a day. Nothing that syncs, backs up, moves, links, attaches, publishes, uploads or snapshots
// workspace files may carry anything under it.
import { SECRET_FOLDER_NAMES } from "../shared/storage-identity.mjs";

export const SECRET_FOLDER = SECRET_FOLDER_NAMES[0]!;

export const SECRET_FILE_REFUSAL =
  "That file holds a secret the person gave for your own commands only: it cannot be opened from chat, attached, published, uploaded or read by a helper.";

export function inSecretFolder(path: string): boolean {
  return path.split(/[\\/]/).some((part) => SECRET_FOLDER_NAMES.includes(part));
}
