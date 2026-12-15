export function discoverWindowsCliRoots(runner?: (exe: string, args: string[]) => Promise<string>): Promise<string[]>;
export function isWelinkCliFile(path: unknown): boolean;
export class WelinkCli {
  constructor(directory: string | undefined, roots: string[], env?: NodeJS.ProcessEnv, discover?: () => Promise<string[]>, clock?: () => number);
  readonly selectedPath?: string;
  resolve(): string | undefined;
  select(path?: string): void;
  refresh(force?: boolean): Promise<void>;
}
