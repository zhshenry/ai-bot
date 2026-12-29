export default Object.assign((operation, input) => {
  if (operation === "sessionMapping") return { title: ["title", "displayTitle", "threadTitle"] };
  if (operation !== "productVersion") throw new Error("Unsupported operation");
  const release = input.find(field => field.key === "version") ?? input.find(field => field.key === "appVersion");
  return release ? release.value.replace(/^v/, "") : null;
}, { operations: ["sessionMapping"] })
