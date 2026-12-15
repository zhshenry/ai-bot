export interface WelinkCliInstallState {
  phase: "idle" | "checking" | "downloading" | "verifying" | "done" | "error";
  version?: string;
  message?: string;
}
export const WELINK_CLI_REGISTRY: string;
export class WelinkCliInstaller {
  constructor(directory: string, request?: typeof fetch, onState?: (state: WelinkCliInstallState) => void, verify?: (file: string) => Promise<void>);
  snapshot(): WelinkCliInstallState;
  install(): Promise<WelinkCliInstallState>;
}
