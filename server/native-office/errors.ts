import { isNativeOfficeWrite } from "../../shared/native-office.ts";
import { OfficeCommandError } from "./cli.ts";

export type OfficeFailureCode = "timeout" | "cancelled" | "rate_limited" | "connection_failed" | "cli_missing" | "client_closed" | "authentication_required" | "account_changed" | "permission_denied" | "invalid_arguments" | "operation_failed";
const messages: Record<OfficeFailureCode, string> = {
  timeout: "The office command timed out.",
  cancelled: "The office command was cancelled.",
  rate_limited: "The office service is rate limited. Try the read again later.",
  connection_failed: "The office service could not be reached.",
  cli_missing: "The office command-line component could not be started.",
  client_closed: "The WeLink desktop client is not connected.",
  authentication_required: "The office login is unavailable or expired. Reconnect the app.",
  account_changed: "The office account changed; reconnect the app before continuing.",
  permission_denied: "Office command is not permitted.",
  invalid_arguments: "The office command arguments are invalid.",
  operation_failed: "The office operation failed. Check the app and operation result.",
};

const weclawMessages: Record<string, string> = {
  "gateway-unverified": "Employee Assistant Desktop gateway could not be verified. Keep read-only access; open the app or check its trusted process and listener.",
  "account-mismatch": "Employee Assistant CLI and Desktop account or environment do not match. Reconnect the intended account.",
  "source-changed": "Employee Assistant process or session mapping changed. Refresh the session list before another confirmed action.",
  "mapping-ambiguous": "This Agent belongs to multiple Desktop groups. Select the intended chat by title, project and time from the list; reuse its session ID internally.",
  "mapping-missing": "The selected chat has no current Desktop Agent/session mapping. Refresh the session list.",
  "target-mismatch": "The selected Desktop Agent and execution session do not match. Refresh the intended chat selection.",
  "group-routing-unsupported": "The native Agent/group slot is missing or unverified. Refresh the registered session mapping before sending; history remains readable.",
  "chat-identity-unverified": "Desktop Chat UUID has not been verified for this account. Execution history remains separate; Desktop titles and visible registration are unverified.",
  "trigger-unsupported": "This turn has no verified native request context. Only a direct human interaction is supported by the current Desktop contract; no task was sent.",
  "unsupported-schema": "This Employee Assistant data format is unsupported. Verify the installed version and database schema.",
  "database-busy": "Employee Assistant's mapping database is busy. No database changes were made.",
  "status-unsupported": "This Employee Assistant version does not expose the required verified operation.",
  "offline-source-unverified": "Saved Employee Assistant history could not be verified for this account and installation.",
  "message-not-observed": "No exact native message has been observed for this task. A session or dispatch trace does not prove completion.",
};

export class OfficeOperationError extends Error {
  readonly code: OfficeFailureCode;
  readonly stage: "account_check" | "operation";
  constructor(code: OfficeFailureCode, stage: OfficeOperationError["stage"] = "operation") { super(messages[code]); this.code = code; this.stage = stage; }
}

export function officeFailure(error: unknown, tool: string, requestId?: string | number) {
  const command = error instanceof OfficeCommandError ? error : undefined;
  const detail = command?.details;
  const diagnostic = command?.diagnostic ?? (error instanceof Error ? error.message : "");
  const named = error instanceof Error ? error.name : "";
  let code: OfficeFailureCode = "operation_failed";
  if (error instanceof OfficeOperationError) code = error.code;
  else if (detail?.cancelled || named === "AbortError") code = "cancelled";
  else if (detail?.timedOut || named === "TimeoutError" || detail?.code === "ETIMEDOUT") code = "timeout";
  else if (detail?.code === "ENOENT" || detail?.code === "EACCES") code = "cli_missing";
  else if (detail?.status === 429 || /\b429\b|rate.?limit|too many requests|限流|读取过于频繁/i.test(diagnostic)) code = "rate_limited";
  else if (["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EHOSTUNREACH", "EAI_AGAIN"].includes(String(detail?.code)) || /ECONNREFUSED|ECONNRESET|ENOTFOUND|connection refused/i.test(diagnostic)) code = "connection_failed";
  else if (/account changed/.test(diagnostic)) code = "account_changed";
  else if (detail?.status === 403 || /not permitted/.test(diagnostic)) code = "permission_denied";
  else if (named === "ZodError" || (typeof error === "object" && error !== null && "code" in error && error.code === "invalid_arguments")) code = "invalid_arguments";
  else if (detail?.status === 401 || /not.authenticated|unauthenticated|token[^\n]*(?:expired|invalid)|未登录|登录失效/i.test(diagnostic)) code = "authentication_required";
  const failure = typeof error === "object" && error !== null ? error as { availability?: boolean; preflight?: boolean; reason?: unknown; stage?: unknown; httpStatus?: unknown } : {};
  if (failure.availability === true && code === "operation_failed") code = named === "TimeoutError" || detail?.timedOut || /timed out/i.test(diagnostic) ? "timeout" : "connection_failed";
  const write = isNativeOfficeWrite(tool);
  const weclawStage = typeof failure.stage === "string" && ["gateway_check", "mapping_check", "dispatch", "receipt"].includes(failure.stage) ? failure.stage : undefined;
  const stage = error instanceof OfficeOperationError ? error.stage : detail?.stage ?? weclawStage ?? (named === "ZodError" || !command && code === "permission_denied" || code === "invalid_arguments" ? "validation" : code === "account_changed" ? "account_check" : "operation");
  const preflight = failure.preflight === true || stage === "validation";
  const reason = typeof failure.reason === "string" && Object.hasOwn(weclawMessages, failure.reason) ? failure.reason : undefined;
  const httpStatus = detail?.status ?? (Number.isInteger(failure.httpStatus) && Number(failure.httpStatus) >= 100 && Number(failure.httpStatus) <= 599 ? Number(failure.httpStatus) : undefined);
  return { code, message: `${write && preflight && reason ? "No office write was started. " : ""}${reason ? weclawMessages[reason] : messages[code]}`, stage,
    retryable: !write && (code === "rate_limited" || code === "connection_failed"),
    ...(detail?.exitCode !== undefined ? { exitCode: detail.exitCode } : {}),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(requestId !== undefined ? { requestId } : {}),
    ...(reason ? { reason } : {}),
    ...(write ? { outcome: preflight ? "not_started" : "unknown", instruction: preflight ? "No office operation was started. Correct the command or permissions first." : "Check the original operation in the app before repeating a write. Never automatically retry it." } : {}),
  };
}
