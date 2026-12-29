export default Object.assign((operation) => {
  if (operation === "sessionMapping") return { title: ["name", "displayTitle", "sessionTitle"] };
  if (operation !== "titleFields") throw new Error("Unsupported operation");
  return ["summary", "name"];
}, { operations: ["sessionMapping"] })
