

import fs from "node:fs";

export function createDownloadMarker({ platform = process.platform, write = fs.writeFileSync } = {}) {
  return async function markDownloaded(file) {
    try {
      if (platform === "win32") write(`${file}:Zone.Identifier`, "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=about:internet\r\n");
    } catch {}
  };
}
