export default Object.assign((operation, input) => {
  if (operation === "sessionMapping") return { title: ["title", "displayTitle", "sessionTitle"] };
  if (operation !== "versionFolders") throw new Error("Unsupported operation");
  return input.map(folder => folder.replace(/^(?:app-|v)/, ""));
}, { operations: ["sessionMapping"] })
