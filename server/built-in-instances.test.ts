import { describe, expect, it } from "vitest";

import { BUILT_IN_INSTANCE_DRIVERS } from "../src/lib/built-in-instances.ts";
import { instanceConfigs } from "./config.ts";

describe("the built-in instances the app's analytics names without the instance list", () => {
  it("are this server's seven native CLI instances", () => {
    const fleet = Object.fromEntries(Object.entries(instanceConfigs({})).filter(([, entry]) => entry.driver !== "pi-agent").map(([id, entry]) => [id, entry.driver]));
    expect(BUILT_IN_INSTANCE_DRIVERS).toEqual(fleet);
    expect(Object.keys(fleet)).toHaveLength(7);
    expect(instanceConfigs({})["pi-agent"]).toMatchObject({ driver: "pi-agent" });
  });
});
