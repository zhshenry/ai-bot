process.on("message", message => {
  if (message === "aibot-fixture-stop") process.emit("SIGTERM");
});
