import { canonicalAppLink } from "./app-protocol.mjs";

export const USE_MY_COMPUTER_URL = "aibot://use-my-computer";

export function isUseMyComputerUrl(value: string): boolean {
  return canonicalAppLink(value)?.toLowerCase() === USE_MY_COMPUTER_URL;
}
