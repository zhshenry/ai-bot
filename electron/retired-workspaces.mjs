import retirement from "../shared/retired-workspace-access.json" with { type: "json" };

export function retiredWorkspaceIpc(channel, args = [], localEnvironment = () => false) {
  if (retirement.ipcPrefixes.some(prefix => channel.startsWith(prefix)) || retirement.ipcChannels.includes(channel)) return true;
  if (["environments:switch", "workspaces:open", "rail:open"].includes(channel)) return !localEnvironment(args[0]);
  if (channel.startsWith("home:")) return channel !== "home:state";
  return false;
}

export function installRetiredWorkspaceIpc(ipcMain, localEnvironment) {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) => handle(channel, (event, ...args) => {
    if (retiredWorkspaceIpc(channel, args, localEnvironment)) throw new Error(retirement.error);
    return listener(event, ...args);
  });
}
