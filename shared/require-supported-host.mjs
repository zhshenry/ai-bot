export function requireSupportedHost(platform = process.platform) {
  if (platform === "linux") throw new Error("Linux host support has been retired. Use the Windows version of AI Bot.");
}

requireSupportedHost();
