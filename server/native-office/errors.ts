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
  const failure = typeof error === "object" && error !== null ? error as { availability?: boolean; preflight?: boolean; reason?: unknown } : {};
  if (failure.availability === true && code === "operation_failed") code = named === "TimeoutError" || detail?.timedOut || /timed out/i.test(diagnostic) ? "timeout" : "connection_failed";
  const write = isNativeOfficeWrite(tool);
  const stage = error instanceof OfficeOperationError ? error.stage : detail?.stage ?? (named === "ZodError" || !command && code === "permission_denied" || code === "invalid_arguments" ? "validation" : code === "account_changed" ? "account_check" : "operation");
  const preflight = failure.preflight === true || stage === "validation";
  const reason = typeof failure.reason === "string" && ["gateway-unverified", "account-mismatch", "source-changed", "status-unsupported", "message-not-observed", "offline-source-unverified", "unsupported-schema", "database-busy"].includes(failure.reason) ? failure.reason : undefined;
  return { code, message: messages[code], stage,
    retryable: !write && (code === "rate_limited" || code === "connection_failed"),
    ...(detail?.exitCode !== undefined ? { exitCode: detail.exitCode } : {}),
    ...(detail?.status !== undefined ? { httpStatus: detail.status } : {}),
    ...(requestId !== undefined ? { requestId } : {}),
    ...(reason ? { reason } : {}),
    ...(write ? { outcome: preflight ? "not_started" : "unknown", instruction: preflight ? "No office operation was started. Correct the command or permissions first." : "Check the original operation in the app before repeating a write. Never automatically retry it." } : {}),
  };
}
