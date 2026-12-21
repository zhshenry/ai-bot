import { z } from "zod";
import type { ConnectorProblem } from "../../shared/connector-packages.ts";

export class ConnectorFailure extends Error {
  readonly problem: ConnectorProblem | undefined;
  constructor(problem: ConnectorProblem | undefined, message: string) {
    super(message);
    this.problem = problem;
  }
}

export function connectorProblem(error: unknown): ConnectorProblem | undefined {
  if (error instanceof ConnectorFailure) return error.problem;
  if (error instanceof z.ZodError && error.issues.length && error.issues.every(issue => issue.path.at(-1) === "signature")) return "signature";
  for (let depth = 0; error instanceof Error && depth < 4; depth++, error = error.cause) {
    const code = (error as NodeJS.ErrnoException).code ?? "";
    if (error.name === "TimeoutError" || /ETIMEDOUT|_TIMEOUT$/.test(code)) return "timeout";
    if (/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return "certificate";
    if (/HTTP\/\S+ 407\b/.test(error.message)) return "proxyAuth";
  }
}

export async function checkDownloadResponse(response: Response, desktop = false) {
  if (response.ok) return;
  const reason = desktop && response.headers.get("x-ai-bot-network");
  const problem = response.status === 407 || reason === "proxy-auth" ? "proxyAuth"
    : reason === "tls" ? "certificate" : reason === "timeout" || reason === "proxy" ? reason : undefined;
  if (!problem) return;
  await response.body?.cancel();
  throw new ConnectorFailure(problem, "Connector download failed");
}
