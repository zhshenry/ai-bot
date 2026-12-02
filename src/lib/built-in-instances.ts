import { NATIVE_APPS } from "../../shared/native-cli.ts";

export const BUILT_IN_INSTANCE_DRIVERS: Readonly<Record<string, string>> = Object.fromEntries(
  NATIVE_APPS.map(({ instanceId, driverKind }) => [instanceId, driverKind]),
);
