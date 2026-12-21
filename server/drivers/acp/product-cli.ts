import { NATIVE_CLIS } from "../../../shared/native-cli.ts";
import { createAcpDriver } from "./core.ts";

export const productCliDrivers = NATIVE_CLIS.flatMap(({ driverKind, name, command }) => {
  if (driverKind !== "traeAgent" && driverKind !== "qoderCnAgent" && driverKind !== "workbuddyCodeAgent") return [];
  return [createAcpDriver({
    driverKind, displayName: name, defaultCli: command, nativeSource: command + ".acp",
    models: { default: "agent-default", options: [{ id: "agent-default", label: "Agent default" }] },
    spawnArgs: () => [driverKind === "traeAgent" ? "acp" : "--acp"],
    selectModel: { configId: "model", agentDefault: "agent-default", allowLegacy: true },
    loginNote: `Sign in to ${name} CLI in a terminal.`,
    skipsAuthenticate: () => true, pickAuthMethod: () => null, authFailure: "fail", isAuthenticated: () => false,
  })];
});
