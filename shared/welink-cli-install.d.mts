/** Versions refer to the selected executable at the time of the explicit check. */
export interface CliInstallState {
  path?: string;
  current?: string;
  latest?: string;
  update?: boolean;
  phase: "idle" | "checked" | "checking" | "downloading" | "verifying" | "done" | "error";
  version?: string;
  message?: string;
}
export type WelinkCliInstallState = Omit<CliInstallState, "phase"> & { phase: Exclude<CliInstallState["phase"], "checked"> };
export function cliVersion(text: string): string;
export class CompanyCliInstaller {
  constructor(app: "welink" | "codehub", directory: string, verify: (file: string) => Promise<string>, request?: typeof fetch);
  readonly file: string;
  snapshot(): CliInstallState;
  inspect(path: string, online?: boolean, signal?: AbortSignal): Promise<CliInstallState>;
  install(options?: {
    from?: string; expected?: string; signal?: AbortSignal;
    activate?: (path: string, version: string) => Promise<void>;
  }): Promise<CliInstallState>;
}
export const WELINK_CLI_REGISTRY: string;
export class WelinkCliInstaller {
  constructor(directory: string, request?: typeof fetch, onState?: (state: WelinkCliInstallState) => void, verify?: (file: string) => Promise<void>);
  snapshot(): WelinkCliInstallState;
  install(): Promise<WelinkCliInstallState>;
}
