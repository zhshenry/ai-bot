import { isDeepStrictEqual } from "node:util";

import type { InstanceConfigMap } from "./contracts.ts";

type Entry = InstanceConfigMap[string];

const engineSettings = ({ hidden: _hidden, cliTaskModel: _cliTaskModel, cliTaskModelScope: _scope, ...rest }: Entry) => rest;

export function sameEngineEntry(a: Entry | undefined, b: Entry | undefined): boolean {
  return a !== undefined && b !== undefined && isDeepStrictEqual(engineSettings(a), engineSettings(b));
}

export function keepsLoadedEngine(instanceId: string, saved: InstanceConfigMap, before: Entry | undefined, after: Entry | undefined): boolean {
  return Object.hasOwn(saved, instanceId) && sameEngineEntry(before, after);
}
