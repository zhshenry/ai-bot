export default (operation, input) => {
  if (operation !== "versionFolders") throw new Error("Unsupported operation");
  return input.map(folder => folder.replace(/^(?:app-|v)/, ""));
}
