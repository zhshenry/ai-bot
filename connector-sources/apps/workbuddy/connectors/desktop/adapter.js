export default (operation, input) => {
  if (operation === "messageLayouts") return ["direct", "nestedByRole", "nested"];
  if (operation === "versionFolders") return input.map(folder => folder.replace(/^(?:app-|v)/, ""));
  throw new Error("Unsupported operation");
}
