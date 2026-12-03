// electron-updater 6.8.9 treats rc as a custom channel and otherwise skips its corresponding stable release.
export function patchRcUpdater(source) {
  const condition = "if (isNextPreRelease) {";
  if (source.split(condition).length !== 2) throw new Error("Expected one GitHub custom-channel selection in the updater bundle.");
  return source.replace(condition, 'if (isNextPreRelease || (currentChannel === "rc" && hrefChannel === null)) {');
}
