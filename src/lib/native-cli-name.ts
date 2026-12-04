import { t } from "./i18n";

export function nativeCliName(name: string): string {
  return name.replace(" (formerly Cursor)", t("nativeCli.formerCursor"));
}
