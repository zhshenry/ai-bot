import { describe, expect, it } from "vitest";

import { FINAL_ACTIONS, SECRET_FIELDS } from "../../server/saved-steps/screen-words";
import { localeChoices } from "./index";

describe("the words saved steps look for on another app's screen", () => {
  it("cover every language the app ships, so a new language never lets a final action or a secret field through", () => {
    const shipped = localeChoices.map(({ code }) => code).sort();
    expect(shipped).toEqual(["en", "zh"]);
    expect(Object.keys(FINAL_ACTIONS).sort()).toEqual(Object.keys(SECRET_FIELDS).sort());
    expect(Object.keys(FINAL_ACTIONS).length).toBeGreaterThanOrEqual(15);
    for (const code of shipped) {
      expect(FINAL_ACTIONS[code]).toBeDefined();
      expect(SECRET_FIELDS[code]).toBeDefined();
    }
  });
});
