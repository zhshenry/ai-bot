import { describe, expect, it, vi } from "vitest";
import { CONTROL_WAITED_HELD } from "./control-client.ts";

import { askToUseYourComputer, cancelYourComputerAsks, claimWithYourComputerConsent, resolveYourComputerAsk, waitForComputerConsent, yourComputerCallFrom, YourComputerDeclined, YOUR_COMPUTER_WAITING, type YourComputerBus } from "./your-computer-consent.ts";

describe("waiting on one local computer card", () => {
  const owner = { threadId: "thread", generation: "turn" };
  function open() {
    const messages: { card: { requestId: string } }[] = [];
    const store = {
      groupByThread: () => undefined, messagesFor: () => messages, patchMessage: vi.fn(),
      appendMessage: (_: string, message: typeof messages[number]) => { messages.push(message); return message; },
    } as unknown as YourComputerBus["store"];
    const done = askToUseYourComputer({ store }, undefined, owner).catch(error => error);
    return { messages, done, id: messages[0].card.requestId };
  }
  it.each([6, 46, 95])("resumes without replaying a stale action after %i seconds", async seconds => {
    vi.useFakeTimers();
    try {
      const { messages, done, id } = open();
      const signal = new AbortController().signal;
      expect(YOUR_COMPUTER_WAITING).not.toMatch(/take a screenshot/i);
      expect(waitForComputerConsent({ ...owner, generation: "other" }, YOUR_COMPUTER_WAITING, signal)).toBeUndefined();
      expect(waitForComputerConsent(owner, "unrelated failure", signal)).toBeUndefined();
      const waiting = seconds > 45 ? waitForComputerConsent(owner, YOUR_COMPUTER_WAITING, signal) : undefined;
      await vi.advanceTimersByTimeAsync(seconds * 1000);
      expect(messages).toHaveLength(1);
      expect(resolveYourComputerAsk(id, "allow")).toBe(true);
      await expect(waiting ?? waitForComputerConsent(owner, CONTROL_WAITED_HELD, signal)).resolves.toBe("allowed");
      expect(waitForComputerConsent(owner, YOUR_COMPUTER_WAITING, signal)).toBeUndefined();
      expect(resolveYourComputerAsk(id, "allow")).toBe(false);
      await done;
    } finally { cancelYourComputerAsks(owner.threadId); vi.useRealTimers(); }
  });
  it.each(["abort", "deny", "end"])("closes the pending request on %s", async outcome => {
    const { done, id } = open();
    const controller = new AbortController();
    const waiting = waitForComputerConsent(owner, YOUR_COMPUTER_WAITING, controller.signal);
    if (outcome === "abort") controller.abort();
    else if (outcome === "deny") resolveYourComputerAsk(id, "deny");
    else cancelYourComputerAsks(owner.threadId, owner.generation);
    await expect(waiting).resolves.toBe(outcome === "deny" ? "denied" : "ended");
    expect(resolveYourComputerAsk(id, "allow")).toBe(false);
    await expect(done).resolves.toBeInstanceOf(YourComputerDeclined);
  });
});

describe("claimWithYourComputerConsent", () => {
  const run = (levels: boolean[], answer: "allow" | "deny" = "allow") => {
    const steps: string[] = [];
    let reads = 0;
    const askNow = () => levels[Math.min(reads++, levels.length - 1)];
    const ask = async () => { steps.push("ask"); if (answer === "deny") throw new YourComputerDeclined("no"); };
    const bind = async () => { steps.push("bind"); };
    return { steps, done: claimWithYourComputerConsent(askNow, ask, bind) };
  };

  it("never asks at Full access, before or after the wait", async () => {
    const { steps, done } = run([false, false]);
    await done;
    expect(steps).toEqual(["bind"]);
  });

  it("asks once, before the wait, below Full access", async () => {
    const { steps, done } = run([true, true]);
    await done;
    expect(steps).toEqual(["ask", "bind"]);
  });

  it("asks after the wait when the thread dropped to Ask while it waited", async () => {
    const { steps, done } = run([false, true]);
    await done;
    expect(steps).toEqual(["bind", "ask"]);
  });

  it("fails the claim when the person denies after the wait", async () => {
    const { steps, done } = run([false, true], "deny");
    await expect(done).rejects.toBeInstanceOf(YourComputerDeclined);
    expect(steps).toEqual(["bind", "ask"]);
  });
});

describe("what a call on the person's computer asks about", () => {
  it("asks about their files for a file call, and about the app or site otherwise", () => {
    expect(yourComputerCallFrom(new URLSearchParams("files=1"))).toEqual({ files: true });
    expect(yourComputerCallFrom(new URLSearchParams("files=1&app=Chrome"))).toEqual({ files: true });
    expect(yourComputerCallFrom(new URLSearchParams("files=yes&app=Chrome"))).toEqual({ app: "Chrome" });
    expect(yourComputerCallFrom(new URLSearchParams(""))).toBeUndefined();
  });
});
