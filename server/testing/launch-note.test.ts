import { expect, it } from "vitest";
import { piInstructions, splitLaunchNote, withoutPiContext } from "./launch-note.ts";

const prefix = "Context from AI Bot updated since this conversation started; it replaces any earlier copy:";
const clock = "Current time when this message was sent: then";
const wrapped = (note: string, text: string) => ({ role: "user", content: prefix + "\n\n" + note + "\n\n" + text });

it("reads the delivered Pi note and preserves the clock and original input", () => {
  const prompt = wrapped("CURRENT_SCOPE", clock + "\n\nMessage.");
  expect(splitLaunchNote({ message: prompt })).toEqual({ note: "CURRENT_SCOPE", prompt: { message: { role: "user", content: clock + "\n\nMessage." } } });
  expect(withoutPiContext(prompt.content)).toBe(clock + "\n\nMessage.");
  expect(piInstructions({ systemPrompt: "Stable", prompt })).toBe("Stable\n\nCURRENT_SCOPE");
});
it("uses the latest SDK context receipt while resuming without a new one", () => {
  expect(piInstructions({ systemPrompt: "Stable", messages: [wrapped("OLD_SCOPE", clock + "\n\nOne."), wrapped("NEW_SCOPE", clock + "\n\nTwo.")], prompt: { role: "user", content: "Three." } })).toBe("Stable\n\nNEW_SCOPE");
});
it("reads a slash-command note using the exact input suffix from the actual turn", () => {
  expect(piInstructions({ systemPrompt: "Stable", prompt: wrapped("SKILL_RULE", "/skill trigger"), text: "/skill trigger" })).toBe("Stable\n\nSKILL_RULE");
});
it("keeps a user's ordinary mention of a context note as user input", () => {
  const copy = "Quoted: " + wrapped("USER_COPY", clock + "\n\nOne.").content;
  expect(withoutPiContext(copy)).toBe(copy);
  expect(piInstructions({ systemPrompt: "Stable", prompt: { role: "user", content: copy } })).toBe("Stable");
});
