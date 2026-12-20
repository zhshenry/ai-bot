import type { Candidate, CaptureTurn } from "./memory-capture.ts";
import { alwaysCore, factIdentity, notebookIdentities, parseMemoryEntries } from "./memory-entries.ts";
import { groundedDetails } from "./memory-fact-checks.ts";
import { journalMemoryWrite, readMemoryJournal } from "./memory-journal.ts";
import { lastingStatement } from "./memory-learning.ts";
import { reviewCandidates } from "./memory-review.ts";
import { readMemoryDoc } from "./memory-store.ts";
import { captured } from "./memory-upgrade.ts";
import { recallTerms } from "./message-search.ts";
import { redactSecretsInText } from "./redact.ts";
import { memoryDate, memoryEntry, memoryOverBudget } from "./workspace.ts";

const sensitive = /权限|授权|批准|同意|只读|确认|禁止|安全|密码|密钥|隐私|凭据|过敏|药物|疾病|\b(?:approve|consent|permission|access|authorize|read.only|secret|password|safety|security|never|must)\b/iu;
const changed = /改为|改成|改到|改用|不再|不用发|取消|调整为|换成|\b(?:instead|change|replace|no longer|switch)\b/iu;

export function revisePreference(botId: string, threadId: string, turns: CaptureTurn[], item: Candidate, snapshot: string | undefined, source: string, now: Date) {
  const previous = item.replaces;
  const quote = item.evidence;
  const latest = turns.at(-1);
  if (!previous?.length || !snapshot || !quote || !latest?.sourceId || !latest.owner || latest.room || !latest.person.includes(quote)
    || item.kind !== "preference" || item.until || item.noted || !(lastingStatement(quote) || changed.test(quote))
    || /本次|今天|这次|临时|这轮|仅限|忘记|忘掉|[?？]|\b(?:today|this time|temporary|forget)\b/iu.test(latest.person)) return false;
  if ([...previous, item.text, quote].some(text => sensitive.test(text) || alwaysCore(text) || redactSecretsInText(text) !== text)
    || !groundedDetails(item.text, [quote, ...previous].join("\n")) || /~~| · (?:until|from|superseded) /u.test(item.text)) return false;
  const terms = new Set(recallTerms(item.text).filter(term => /\p{L}/u.test(term) && !/^(?:the|person|prefers?|user|用户|偏好|以后|希望)$/iu.test(term)));
  const quoted = new Set(recallTerms(quote));
  if (previous.some(text => !recallTerms(text).some(term => terms.has(term) && quoted.has(term)))) return false;
  const path = item.topic ? "memory/" + item.topic : "MEMORY.md";
  const doc = readMemoryDoc(botId, path);
  if (doc.text !== snapshot || notebookIdentities(doc.text).has(factIdentity(item.text))) return false;
  const added = captured(doc, readMemoryJournal(botId, 100), Infinity, false);
  const allowed = reviewCandidates(doc.text);
  const entries = parseMemoryEntries(doc.text).filter(entry => previous.includes(entry.body));
  if (entries.length !== previous.length || previous.some(text => entries.filter(e => e.body === text).length !== 1)
    || entries.some(e => !allowed.has(e.line) || !added.has(e.raw) || e.until || e.raw !== e.prefix + e.body)) return false;
  const lines = doc.text.split("\n");
  for (const e of entries) lines[e.line] = e.prefix + "~~" + e.body + "~~ · superseded " + memoryDate(now);
  const body = lines.join("\n");
  const next = body + (body.endsWith("\n") ? "" : "\n") + memoryEntry(item.text, { source, now }) + "\n";
  if (item.topic ? Buffer.byteLength(next) > 64 * 1024 : memoryOverBudget(next)) return false;
  journalMemoryWrite(botId, path, next, { actor: "upkeep", via: "capture", threadId, expectedHash: doc.hash });
  return true;
}
