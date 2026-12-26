import {
  MAX_OPTIONS,
  MAX_QUESTIONS,
  MAX_QUESTION_TEXT,
  pickedOptionLabels,
  questionAnswersByQuestion,
  type AskQuestion,
  type AskQuestionOption,
} from "../../shared/ask-question.ts";
import type { AcpQuestionRequest } from "./acp/question-requests.ts";

/** Tools that always require a human decision and must never be auto-approved in any approval mode. */
export const HUMAN_ONLY_TOOLS: ReadonlySet<string> = new Set([
  "askuserquestion",
  "ask_user",
  "request_contact_info",
  "exitplanmode",
  "exit_plan_mode",
  "request_user_input",
  "request_user_input_async",
  "elicitation",
  "elicitation_create",
]);

export function bareElicitationToolName(tool: string): string {
  return tool.replace(/^mcp__[^_]+__/, "").toLowerCase();
}

export function isHumanOnlyTool(tool: string): boolean {
  return HUMAN_ONLY_TOOLS.has(bareElicitationToolName(tool));
}

export interface ElicitationCardPayload {
  questions: AskQuestion[];
  actionUrl?: string;
  sourceApp?: string;
}

const MAX_HEADER_CHARS = 120;
const MAX_URL_CHARS = 2_048;
const MAX_INITIAL_PREVIEW_CHARS = 3_000;
const DEFAULT_CONFIRM_LABEL = "Approve";
const DEFAULT_DECLINE_LABEL = "Decline";
const DEFAULT_URL_CONFIRM_LABEL = "Completed";
const DEFAULT_PLAN_APPROVE_LABEL = "Approve plan";
const DEFAULT_PLAN_REVISE_LABEL = "Request changes";

function trimText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max).trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Accepts only credential-free https:// URLs so URL elicitations cannot smuggle javascript:, file:, or http: links. */
export function parseSafeElicitationUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_CHARS) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildConfirmElicitation(input: {
  message: string;
  header?: string;
  confirmLabel?: string;
  declineLabel?: string;
  sourceApp?: string;
}): {
  card: ElicitationCardPayload;
  parseAnswer(message: string): "accept" | "decline" | null;
} | null {
  const question = trimText(input.message, MAX_QUESTION_TEXT);
  if (!question) return null;
  const confirmLabel = trimText(input.confirmLabel, MAX_HEADER_CHARS) ?? DEFAULT_CONFIRM_LABEL;
  const declineLabel = trimText(input.declineLabel, MAX_HEADER_CHARS) ?? DEFAULT_DECLINE_LABEL;
  if (confirmLabel === declineLabel) return null;
  const header = trimText(input.header, MAX_HEADER_CHARS);
  const questions: AskQuestion[] = [{
    question,
    ...(header ? { header } : {}),
    options: [{ label: confirmLabel }, { label: declineLabel }],
    custom: false,
  }];
  return {
    card: { questions, ...(input.sourceApp ? { sourceApp: input.sourceApp } : {}) },
    parseAnswer(message: string) {
      const value = questionAnswersByQuestion(message, questions)[question]?.trim();
      if (value === confirmLabel) return "accept";
      if (value === declineLabel) return "decline";
      return null;
    },
  };
}

export function buildChoiceElicitation(input: {
  question: string;
  header?: string;
  options: readonly (string | AskQuestionOption)[];
  multiSelect?: boolean;
  allowCustom?: boolean;
  sourceApp?: string;
}): {
  card: ElicitationCardPayload;
  parseAnswer(message: string): { selected: string[]; custom?: string } | null;
} | null {
  const question = trimText(input.question, MAX_QUESTION_TEXT);
  if (!question) return null;
  const options: AskQuestionOption[] = [];
  const seen = new Set<string>();
  for (const raw of input.options) {
    const label = typeof raw === "string" ? trimText(raw, MAX_HEADER_CHARS) : trimText(raw.label, MAX_HEADER_CHARS);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const description = typeof raw === "string" ? undefined : trimText(raw.description, 400);
    options.push(description ? { label, description } : { label });
    if (options.length === MAX_OPTIONS) break;
  }
  if (!options.length) return null;
  const header = trimText(input.header, MAX_HEADER_CHARS);
  const askQuestion: AskQuestion = {
    question,
    ...(header ? { header } : {}),
    ...(input.multiSelect ? { multiSelect: true } : {}),
    options,
    ...(input.allowCustom === false ? { custom: false as const } : {}),
  };
  const questions = [askQuestion];
  return {
    card: { questions, ...(input.sourceApp ? { sourceApp: input.sourceApp } : {}) },
    parseAnswer(message: string) {
      const rawAnswer = questionAnswersByQuestion(message, questions)[question];
      if (!rawAnswer?.trim()) return null;
      const picked = pickedOptionLabels(rawAnswer, askQuestion);
      if (input.allowCustom === false && picked.other) return null;
      if (!picked.labels.length && !picked.other) return null;
      return { selected: picked.labels, ...(picked.other ? { custom: picked.other } : {}) };
    },
  };
}

export function buildMultilineElicitation(input: {
  question: string;
  header?: string;
  initialText?: string;
  sourceApp?: string;
}): {
  card: ElicitationCardPayload;
  parseAnswer(message: string): string | null;
} | null {
  const prompt = trimText(input.question, MAX_QUESTION_TEXT);
  if (!prompt) return null;
  const initial = trimText(input.initialText, MAX_INITIAL_PREVIEW_CHARS);
  const fullQuestion = (initial ? `${prompt}\n\nCurrent value:\n${initial}` : prompt).slice(0, MAX_QUESTION_TEXT);
  const header = trimText(input.header, MAX_HEADER_CHARS);
  const questions: AskQuestion[] = [{
    question: fullQuestion,
    ...(header ? { header } : {}),
    options: [],
  }];
  return {
    card: { questions, ...(input.sourceApp ? { sourceApp: input.sourceApp } : {}) },
    parseAnswer(message: string) {
      const answer = questionAnswersByQuestion(message, questions)[fullQuestion];
      return typeof answer === "string" && answer.trim().length > 0 ? answer : null;
    },
  };
}

export function buildUrlElicitation(input: {
  message: string;
  url: unknown;
  header?: string;
  confirmLabel?: string;
  declineLabel?: string;
  sourceApp?: string;
}): {
  card: ElicitationCardPayload;
  parseAnswer(message: string): "accept" | "decline" | null;
} | null {
  const safeUrl = parseSafeElicitationUrl(input.url);
  if (!safeUrl) return null;
  const prompt = trimText(input.message, MAX_QUESTION_TEXT) ?? "Open the link below to complete verification, then confirm.";
  const confirm = buildConfirmElicitation({
    message: prompt,
    header: input.header ?? "External verification",
    confirmLabel: input.confirmLabel ?? DEFAULT_URL_CONFIRM_LABEL,
    declineLabel: input.declineLabel ?? DEFAULT_DECLINE_LABEL,
    sourceApp: input.sourceApp,
  });
  if (!confirm) return null;
  return {
    card: { ...confirm.card, actionUrl: safeUrl },
    parseAnswer: confirm.parseAnswer,
  };
}

export function buildPlanApprovalElicitation(input: {
  plan: string;
  title?: string;
  sourceApp?: string;
  approveLabel?: string;
  reviseLabel?: string;
}): {
  card: ElicitationCardPayload;
  parseAnswer(message: string): { approved: boolean; feedback?: string } | null;
} | null {
  const plan = trimText(input.plan, MAX_QUESTION_TEXT);
  if (!plan) return null;
  const approveLabel = trimText(input.approveLabel, MAX_HEADER_CHARS) ?? DEFAULT_PLAN_APPROVE_LABEL;
  const reviseLabel = trimText(input.reviseLabel, MAX_HEADER_CHARS) ?? DEFAULT_PLAN_REVISE_LABEL;
  if (approveLabel === reviseLabel) return null;
  const header = trimText(input.title, MAX_HEADER_CHARS) ?? "Execution Plan";
  const askQuestion: AskQuestion = {
    question: plan,
    header,
    options: [{ label: approveLabel }, { label: reviseLabel }],
  };
  const questions = [askQuestion];
  return {
    card: { questions, ...(input.sourceApp ? { sourceApp: input.sourceApp } : {}) },
    parseAnswer(message: string) {
      const value = questionAnswersByQuestion(message, questions)[plan]?.trim();
      if (!value) return null;
      if (value === approveLabel) return { approved: true };
      if (value === reviseLabel) return { approved: false };
      return { approved: false, feedback: value };
    },
  };
}

interface EnumOptionMapping {
  label: string;
  value: string;
}

type FormFieldKind =
  | { kind: "boolean" }
  | { kind: "enum"; options: EnumOptionMapping[] }
  | { kind: "multi-enum"; options: EnumOptionMapping[] }
  | { kind: "string"; minLength?: number; maxLength?: number }
  | { kind: "number"; integer: boolean; minimum?: number; maximum?: number };

interface ParsedFormField {
  name: string;
  required: boolean;
  question: AskQuestion;
  spec: FormFieldKind;
}

function readEnumOptions(schema: Record<string, unknown>): EnumOptionMapping[] | null {
  const fromConstList = (list: unknown): EnumOptionMapping[] | null => {
    if (!Array.isArray(list) || !list.length) return null;
    const out: EnumOptionMapping[] = [];
    const seenLabels = new Set<string>();
    for (const item of list) {
      if (!isRecord(item) || typeof item.const !== "string") return null;
      const label = trimText(item.title, MAX_HEADER_CHARS) ?? trimText(item.const, MAX_HEADER_CHARS);
      if (!label || seenLabels.has(label)) return null;
      seenLabels.add(label);
      out.push({ label, value: item.const });
      if (out.length > MAX_OPTIONS) return null;
    }
    return out;
  };
  if (Array.isArray(schema.oneOf)) return fromConstList(schema.oneOf);
  if (Array.isArray(schema.anyOf)) return fromConstList(schema.anyOf);
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const names = Array.isArray(schema.enumNames) ? schema.enumNames : [];
    const out: EnumOptionMapping[] = [];
    const seenLabels = new Set<string>();
    for (let i = 0; i < schema.enum.length; i += 1) {
      const raw = schema.enum[i];
      if (typeof raw !== "string") return null;
      const label = trimText(names[i], MAX_HEADER_CHARS) ?? trimText(raw, MAX_HEADER_CHARS);
      if (!label || seenLabels.has(label)) return null;
      seenLabels.add(label);
      out.push({ label, value: raw });
      if (out.length > MAX_OPTIONS) return null;
    }
    return out;
  }
  return null;
}

function parseFieldSpec(schema: Record<string, unknown>): FormFieldKind | null {
  const enumOptions = readEnumOptions(schema);
  if (enumOptions) return { kind: "enum", options: enumOptions };
  if (schema.type === "boolean") return { kind: "boolean" };
  if (schema.type === "string" || schema.type === undefined) {
    return {
      kind: "string",
      ...(typeof schema.minLength === "number" ? { minLength: schema.minLength } : {}),
      ...(typeof schema.maxLength === "number" ? { maxLength: schema.maxLength } : {}),
    };
  }
  if (schema.type === "number" || schema.type === "integer") {
    return {
      kind: "number",
      integer: schema.type === "integer",
      ...(typeof schema.minimum === "number" ? { minimum: schema.minimum } : {}),
      ...(typeof schema.maximum === "number" ? { maximum: schema.maximum } : {}),
    };
  }
  if (schema.type === "array" && isRecord(schema.items)) {
    const itemOptions = readEnumOptions(schema.items);
    if (itemOptions) return { kind: "multi-enum", options: itemOptions };
  }
  return null;
}

export type SchemaFormResponse =
  | { action: "accept"; content: Record<string, string | number | boolean | string[]> }
  | { action: "decline" };

/** Translates MCP / ACP JSON Schema elicitation forms into AskQuestion[] and validates typed answers back. */
export function buildSchemaFormElicitation(input: {
  message?: string;
  requestedSchema?: unknown;
  header?: string;
  sourceApp?: string;
}): {
  card: ElicitationCardPayload;
  parseAnswer(message: string): SchemaFormResponse | null;
} | null {
  const schema = isRecord(input.requestedSchema) ? input.requestedSchema : {};
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const requiredNames = new Set(
    Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : [],
  );
  const propEntries = Object.entries(properties);
  for (const requiredName of requiredNames) {
    if (!Object.hasOwn(properties, requiredName)) return null;
  }

  if (propEntries.length === 0) {
    const confirm = buildConfirmElicitation({
      message: trimText(input.message, MAX_QUESTION_TEXT) ?? "Allow this request to continue?",
      header: input.header,
      sourceApp: input.sourceApp,
    });
    if (!confirm) return null;
    return {
      card: confirm.card,
      parseAnswer(message: string) {
        const decision = confirm.parseAnswer(message);
        if (decision === "accept") return { action: "accept", content: {} };
        if (decision === "decline") return { action: "decline" };
        return null;
      },
    };
  }

  if (propEntries.length > MAX_QUESTIONS) return null;

  const intro = trimText(input.message, 1_000);
  const fields: ParsedFormField[] = [];
  const usedQuestionTexts = new Set<string>();

  for (let index = 0; index < propEntries.length; index += 1) {
    const [name, rawProp] = propEntries[index]!;
    if (!isRecord(rawProp)) return null;
    const spec = parseFieldSpec(rawProp);
    if (!spec) return null;
    const required = requiredNames.has(name);
    const title = trimText(rawProp.title, MAX_HEADER_CHARS) ?? trimText(name, MAX_HEADER_CHARS) ?? `Field ${index + 1}`;
    const description = trimText(rawProp.description, 400);
    const hints: string[] = [];
    if (spec.kind === "number") hints.push(spec.integer ? "integer" : "number");
    if (!required) hints.push("optional");
    if (rawProp.default !== undefined && (typeof rawProp.default === "string" || typeof rawProp.default === "number" || typeof rawProp.default === "boolean")) {
      hints.push(`default: ${String(rawProp.default)}`);
    }
    const labelLine = `${title}${hints.length ? ` (${hints.join(", ")})` : ""}`;
    const parts = [
      index === 0 && intro ? intro : undefined,
      labelLine,
      description,
    ].filter((part): part is string => Boolean(part));
    let questionText = parts.join("\n").slice(0, MAX_QUESTION_TEXT);
    if (usedQuestionTexts.has(questionText)) {
      questionText = `${questionText} [${name}]`.slice(0, MAX_QUESTION_TEXT);
    }
    usedQuestionTexts.add(questionText);

    let question: AskQuestion;
    if (spec.kind === "boolean") {
      question = { question: questionText, header: title, options: [{ label: "Yes" }, { label: "No" }], custom: false };
    } else if (spec.kind === "enum") {
      question = { question: questionText, header: title, options: spec.options.map((opt) => ({ label: opt.label })), custom: false };
    } else if (spec.kind === "multi-enum") {
      question = { question: questionText, header: title, options: spec.options.map((opt) => ({ label: opt.label })), multiSelect: true, custom: false };
    } else {
      question = { question: questionText, header: title, options: [] };
    }
    fields.push({ name, required, question, spec });
  }

  const questions = fields.map((field) => field.question);
  return {
    card: { questions, ...(input.sourceApp ? { sourceApp: input.sourceApp } : {}) },
    parseAnswer(message: string): SchemaFormResponse | null {
      const answers = questionAnswersByQuestion(message, questions);
      const content: Record<string, string | number | boolean | string[]> = Object.create(null);
      for (const field of fields) {
        const raw = answers[field.question.question]?.trim();
        if (!raw) {
          if (field.required) return null;
          continue;
        }
        switch (field.spec.kind) {
          case "boolean": {
            const lower = raw.toLowerCase();
            if (lower === "yes" || lower === "true") content[field.name] = true;
            else if (lower === "no" || lower === "false") content[field.name] = false;
            else return null;
            break;
          }
          case "enum": {
            const match = field.spec.options.find((opt) => opt.label === raw || opt.value === raw);
            if (!match) return null;
            content[field.name] = match.value;
            break;
          }
          case "multi-enum": {
            const picked = pickedOptionLabels(raw, field.question);
            if (picked.other || !picked.labels.length) return null;
            const values: string[] = [];
            for (const label of picked.labels) {
              const match = field.spec.options.find((opt) => opt.label === label);
              if (!match) return null;
              values.push(match.value);
            }
            content[field.name] = values;
            break;
          }
          case "number": {
            const num = Number(raw);
            if (!Number.isFinite(num)) return null;
            if (field.spec.integer && !Number.isInteger(num)) return null;
            if (field.spec.minimum !== undefined && num < field.spec.minimum) return null;
            if (field.spec.maximum !== undefined && num > field.spec.maximum) return null;
            content[field.name] = num;
            break;
          }
          case "string": {
            if (field.spec.minLength !== undefined && raw.length < field.spec.minLength) return null;
            if (field.spec.maxLength !== undefined && raw.length > field.spec.maxLength) return null;
            content[field.name] = raw;
            break;
          }
        }
      }
      return { action: "accept", content };
    },
  };
}

/** Standard ACP `elicitation/create` request adapter supporting form, confirm, and https:// URL modes. */
export function createAcpElicitationRequest(): AcpQuestionRequest {
  return {
    cancelled: { action: "cancel" },
    parse(params: unknown) {
      if (!isRecord(params)) return null;
      const mode = typeof params.mode === "string" ? params.mode : "form";
      const message = trimText(params.message, MAX_QUESTION_TEXT);
      if (mode === "url") {
        const built = buildUrlElicitation({
          message: message ?? "Complete verification in your browser and confirm.",
          url: params.url,
        });
        if (!built) return null;
        return {
          questions: built.card.questions,
          actionUrl: built.card.actionUrl,
          answered(reply: string) {
            const decision = built.parseAnswer(reply);
            if (decision === "accept") return { action: "accept" };
            if (decision === "decline") return { action: "decline" };
            return null;
          },
        };
      }
      if (mode !== "form") return null;
      const built = buildSchemaFormElicitation({
        message,
        requestedSchema: params.requestedSchema,
      });
      if (!built) return null;
      return {
        questions: built.card.questions,
        answered(reply: string) {
          return built.parseAnswer(reply);
        },
      };
    },
  };
}

/** Guarantees any delegated question request yields AskQuestion[] so run_cli never falls back to Allow/Deny. */
export function normalizeDelegatedQuestion(request: {
  summary: string;
  questions?: readonly AskQuestion[];
  choices?: readonly string[];
}): AskQuestion[] {
  if (request.questions?.length) return [...request.questions];
  const prompt = trimText(request.summary, MAX_QUESTION_TEXT) ?? "Please answer the delegated application's question.";
  if (request.choices?.length) {
    const options: AskQuestionOption[] = [];
    const seen = new Set<string>();
    for (const choice of request.choices) {
      const label = trimText(choice, MAX_HEADER_CHARS);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      options.push({ label });
      if (options.length === MAX_OPTIONS) break;
    }
    if (options.length) return [{ question: prompt, options }];
  }
  return [{ question: prompt, options: [] }];
}
