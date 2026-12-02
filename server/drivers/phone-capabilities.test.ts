import { describe, expect, it } from "vitest";

import type { BundledSkill } from "../skill-library.ts";
import { usbPhoneOffered } from "./phone-capabilities.ts";

const skill = (defaultEnabled: boolean, ...requiredCapabilities: string[]) => ({ manifest: { defaultEnabled, requiredCapabilities } }) as unknown as BundledSkill;
const engine = (phoneMcp?: boolean) => ({ adapter: { capabilities: { phoneMcp } } });

describe("USB phone tools", () => {
  it.each([
    ["an engine that mounts the phone and a default-on phone skill", engine(true), [skill(true, "phoneMcp")], true],
    ["an engine that cannot mount the phone", engine(), [skill(true, "phoneMcp")], false],
    ["a phone skill that is off by default", engine(true), [skill(false, "phoneMcp")], false],
    ["no phone skill", engine(true), [skill(true, "computerMcp")], false],
  ])("%s → %s", (_what, instance, skills, offered) => {
    expect(usbPhoneOffered(instance, skills)).toBe(offered);
  });
});
