export default (operation) => {
  if (operation !== "titleFields") throw new Error("Unsupported operation");
  return ["summary", "name"];
}
