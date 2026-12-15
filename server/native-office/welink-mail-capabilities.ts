import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { officeFixture } from "./cli.ts";
import { mailHash } from "./welink-mail-store.ts";
import type { WelinkBinding } from "./welink-auth.ts";

const REPORTED_BUILD = "6332ceea680f0fa014d3d70f6b892624c1b8b5744f5a865d8e855197c4fa6e05";
export interface WelinkMailVerification { mailbox: string; readOnly: boolean; send: boolean; download: boolean; allowedRecipientDomains: string[] }
export interface WelinkMailSource { key: string; account: string; build: string; cliVersion: string | null; compatible: boolean; verification?: WelinkMailVerification }
export function welinkMailSource(binding: WelinkBinding, dataDir?: string): WelinkMailSource {
  let build = "unavailable";
  try { build = officeFixture() ? "isolated-fixture" : createHash("sha256").update(readFileSync(binding.executable)).digest("hex"); } catch {}
  let verification: WelinkMailVerification | undefined;
  if (officeFixture() && dataDir) {
    try { verification = z.object({ mailbox: z.email(), readOnly: z.boolean(), send: z.boolean(), download: z.boolean(), allowedRecipientDomains: z.array(z.string().min(1)) }).strict().parse(JSON.parse(readFileSync(join(dataDir, "welink-mail.fixture.json"), "utf8"))); } catch {}
  }
  return { key: mailHash([binding.account, binding.executable, build, officeFixture() ?? null]), account: binding.account, build, cliVersion: build === REPORTED_BUILD ? "1.0.16" : null, compatible: build === REPORTED_BUILD || build === "isolated-fixture", ...(verification ? { verification } : {}) };
}
export function mailCapabilities(source: WelinkMailSource) {
  return { mailboxVerified: Boolean(source.verification?.mailbox), mailbox: source.verification?.mailbox ?? null,
    reads: source.compatible, readSideEffectsVerified: source.verification?.readOnly === true,
    send: source.compatible && source.verification?.send === true && Boolean(source.verification.mailbox),
    attachmentDownload: source.compatible && source.verification?.download === true && Boolean(source.verification.mailbox),
    reply: false, replyAll: false, forward: false, drafts: false, sharedMailbox: false, delete: false, mark: false,
    pagination: "offset-best-effort", serverSnapshot: false, serverIdempotency: false, exactSendReconciliation: false,
  };
}
