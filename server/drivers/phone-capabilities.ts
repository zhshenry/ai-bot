import type { BundledSkill } from "../skill-library.ts";

export function usbPhoneOffered(instance: { adapter: { capabilities: { phoneMcp?: boolean } } }, skills: readonly BundledSkill[]): boolean {
  return instance.adapter.capabilities.phoneMcp === true &&
    skills.some(({ manifest }) => manifest.defaultEnabled && manifest.requiredCapabilities.includes("phoneMcp"));
}
