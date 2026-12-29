export default Object.assign((operation, input) => {
  if (operation === "sessionMapping") return { title: ["custom_title", "title", "displayTitle", "display_title"] };
  if (operation === "messageLayouts") return ["direct", "nestedByRole", "nested"];
  if (operation === "versionFolders") return input.map(folder => folder.replace(/^(?:app-|v)/, ""));
  throw new Error("Unsupported operation");
}, { operations: ["sessionMapping"] })
