import { assertLocalWorkspaceEnvironment } from "../shared/retired-workspaces.ts";

assertLocalWorkspaceEnvironment(process.env);
export const BOOT_CLOUD_SECRETS: Readonly<Record<string, string>> = Object.freeze({});
