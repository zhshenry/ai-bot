import { describe, expect, it, vi } from "vitest";
import { OfficeCommandError, officeRunner } from "./cli.ts";
import { z } from "zod";
import { officeFailure, OfficeOperationError } from "./errors.ts";
import { callWelink } from "./tools.ts";
import { WeclawFailure, WECLAW_REASONS } from "./weclaw-gateway.ts";

const signal = () => new AbortController().signal;
const read = { service: "im", subcommand: "query-history-message", args: ["--user-account", "peer"] };
const write = { service: "im", subcommand: "send-to-user", args: ["--receiver", "peer", "--text", "hello"] };
const status = "UID: owner\nUser Token: valid";

describe("safe office diagnostics", () => {
  it.each(WECLAW_REASONS)("preserves the safe %s reason and preflight outcome", reason => {
    const result = officeFailure(new WeclawFailure("PRIVATE_SECRET", { reason, stage: "mapping_check", preflight: true }), "WECLAW_SESSION_SEND", 18);
    expect(result).toMatchObject({ reason, outcome: "not_started", retryable: false, stage: "mapping_check", requestId: 18 });
    expect(result.message).toContain("No office write was started");
    expect(JSON.stringify(result)).not.toContain("PRIVATE_SECRET");
  });

  it("preserves gateway HTTP metadata without turning a post-dispatch error into not_started", () => {
    expect(officeFailure(new WeclawFailure("PRIVATE_SECRET", { httpStatus: 503, availability: true, stage: "receipt" }), "WECLAW_SESSION_SEND")).toMatchObject({ httpStatus: 503, outcome: "unknown", stage: "receipt", retryable: false });
  });
  it.each([
    [new OfficeCommandError("Bearer PRIVATE_SECRET", { timedOut: true }), "timeout"],
    [new OfficeCommandError("PRIVATE_SECRET", { cancelled: true }), "cancelled"],
    [new OfficeCommandError("PRIVATE_SECRET", { status: 429 }), "rate_limited"],
    [new OfficeCommandError("PRIVATE_SECRET", { code: "ECONNREFUSED" }), "connection_failed"],
    [new OfficeCommandError("PRIVATE_SECRET", { code: "ENOENT" }), "cli_missing"],
    [new OfficeCommandError("PRIVATE_SECRET", { status: 401 }), "authentication_required"],
    [new Error("PRIVATE_SECRET not permitted"), "permission_denied"],
    [new Error("PRIVATE_SECRET account changed"), "account_changed"],
    [new Error("PRIVATE_SECRET"), "operation_failed"],
  ])("preserves category without exposing raw diagnostics", (error, code) => {
    const result = officeFailure(error, "WELINK_READ", 17);
    expect(result).toMatchObject({ code, requestId: 17 });
    expect(JSON.stringify(result)).not.toContain("PRIVATE_SECRET");
  });

  it("classifies every confirmed session write as not retryable", () => {
    for (const tool of ["WECLAW_SESSION_CREATE", "weclaw__WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP", "WECLAW_AGENT_TASK"]) {
      expect(officeFailure(new OfficeCommandError("token=PRIVATE_SECRET", { code: "ECONNRESET" }), tool)).toMatchObject({ code: "connection_failed", retryable: false, outcome: "unknown" });
      let invalid: unknown; try { z.object({}).strict().parse({ extra: true }); } catch (error) { invalid = error; }
      expect(officeFailure(invalid, tool)).toMatchObject({ code: "invalid_arguments", retryable: false, outcome: "not_started", stage: "validation" });
    }
    expect(officeFailure(Object.assign(new Error("Employee Assistant account changed"), { reason: "account-mismatch", preflight: true }), "WECLAW_SESSION_SEND")).toMatchObject({ code: "account_changed", reason: "account-mismatch", outcome: "not_started", retryable: false });
    expect(JSON.stringify(officeFailure(new OfficeCommandError("token=PRIVATE_SECRET", { code: "ECONNRESET" }), "WECLAW_SESSION_SEND"))).not.toContain("PRIVATE_SECRET");
  });

  it("preserves safe process metadata and never offers a write retry", () => {
    const error = new OfficeCommandError("token=PRIVATE_SECRET", { status: 429, exitCode: 7, stage: "operation" });
    expect(officeFailure(error, "WELINK_WRITE")).toMatchObject({ code: "rate_limited", httpStatus: 429, exitCode: 7, stage: "operation", retryable: false, outcome: "unknown" });
  });

  it("an account check or permission rejection after dispatch cannot mean a write never started", () => {
    expect(officeFailure(new OfficeOperationError("account_changed", "account_check"), "WECLAW_SESSION_SEND")).toMatchObject({ outcome: "unknown", retryable: false });
    expect(officeFailure(new OfficeCommandError("permission denied", { status: 403, stage: "operation" }), "WECLAW_SESSION_SEND")).toMatchObject({ outcome: "unknown", retryable: false });
  });

  it("preserves spawn failure metadata from the real CLI runner", async () => {
    try { await officeRunner("welink", "C:/missing-office-fixture/welink-cli.exe").run(["auth", "status"], 1000, signal()); throw new Error("unexpected success"); }
    catch (error) { expect(officeFailure(error, "WELINK_READ")).toMatchObject({ code: "cli_missing", stage: "account_check" }); }
  });
});

describe("bounded read recovery", () => {
  it.each(["rate_limited", "connection_failed"]) ("retries one transient read and verifies the account again", async code => {
    let attempts = 0;
    const run = vi.fn(async (args: string[]) => {
      if (args[0] === "auth") return status;
      if (++attempts === 1) throw new OfficeCommandError("private", code === "rate_limited" ? { status: 429 } : { code: "ECONNRESET" });
      return "messages";
    });
    expect(await callWelink({ run }, "owner", "WELINK_READ", read, signal())).toMatchObject({ output: "messages", partial: false });
    expect(attempts).toBe(2);
    expect(run.mock.calls.filter(([args]) => args[0] === "auth")).toHaveLength(3);
  });

  it("stops after the second read failure", async () => {
    let attempts = 0;
    const run = async (args: string[]) => { if (args[0] === "auth") return status; attempts++; throw new OfficeCommandError("private", { status: 429 }); };
    await expect(callWelink({ run }, "owner", "WELINK_READ", read, signal())).rejects.toBeInstanceOf(OfficeCommandError);
    expect(attempts).toBe(2);
  });

  it("never retries a failed write or runs after cancellation", async () => {
    let attempts = 0;
    const controller = new AbortController();
    const run = async (args: string[]) => { if (args[0] === "auth") return status; attempts++; controller.abort(); throw new OfficeCommandError("private", { status: 429 }); };
    await expect(callWelink({ run }, "owner", "WELINK_WRITE", write, signal())).rejects.toBeInstanceOf(OfficeCommandError);
    expect(attempts).toBe(1);
    attempts = 0;
    await expect(callWelink({ run }, "owner", "WELINK_READ", read, controller.signal)).rejects.toBeDefined();
    expect(attempts).toBe(0);
  });

  it("does not retry a timeout or cross an account change", async () => {
    let attempts = 0, checks = 0;
    const timed = async (args: string[]) => { if (args[0] === "auth") return status; attempts++; throw new OfficeCommandError("private", { timedOut: true }); };
    await expect(callWelink({ run: timed }, "owner", "WELINK_READ", read, signal())).rejects.toBeInstanceOf(OfficeCommandError);
    expect(attempts).toBe(1);
    attempts = 0;
    const changed = async (args: string[]) => { if (args[0] === "auth") return ++checks === 1 ? status : "UID: another\nUser Token: valid"; attempts++; throw new OfficeCommandError("private", { status: 429 }); };
    await expect(callWelink({ run: changed }, "owner", "WELINK_READ", read, signal())).rejects.toThrow("account changed");
    expect(attempts).toBe(1);
  });

  it.each([
    ["cannot connect to WeLink PC", "client_closed"],
    ["UID: owner\nUser Token: expired\nRefresh Token: invalid", "authentication_required"],
    ["UID: another\nUser Token: valid", "account_changed"],
  ])("distinguishes unavailable credentials from a real account switch", async (raw, code) => {
    const run = vi.fn(async () => raw);
    try { await callWelink({ run }, "owner", "WELINK_READ", read, signal()); throw new Error("unexpected success"); }
    catch (error) { expect(officeFailure(error, "WELINK_READ")).toMatchObject({ code, stage: "account_check" }); }
    expect(run).toHaveBeenCalledTimes(1);
  });
});
