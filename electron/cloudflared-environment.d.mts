/** PATH and, on Windows, the OS plumbing variables: nothing else of the given environment. */
export function minimalCloudflaredEnvironment(environment?: NodeJS.ProcessEnv, platform?: NodeJS.Platform): NodeJS.ProcessEnv;

export function resolveCloudflaredBinary(options: { isPackaged: boolean; resourcesPath?: string; appPath?: string; platform?: NodeJS.Platform; arch?: string; environment?: NodeJS.ProcessEnv; exists?: (path: string) => boolean }): string | null;
