const GATE_KEY = "aibot-email-gate";

export function emailGateDone(): boolean {
  return Boolean(localStorage.getItem(GATE_KEY));
}

export function setEmailGateDone(status: "submitted" | "skipped") {
  localStorage.setItem(GATE_KEY, status);
}
