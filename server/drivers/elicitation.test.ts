import { describe, expect, it, vi } from "vitest";
import { formatQuestionAnswers } from "../../shared/ask-question.ts";
import { autoVerdict } from "../auto-approve.ts";
import { createChatToolApproval } from "./chat-tool-approval.ts";
import {
  buildChoiceElicitation,
  buildConfirmElicitation,
  buildMultilineElicitation,
  buildPlanApprovalElicitation,
  buildSchemaFormElicitation,
  buildUrlElicitation,
  createAcpElicitationRequest,
  isHumanOnlyTool,
  normalizeDelegatedQuestion,
  parseSafeElicitationUrl,
} from "./elicitation.ts";

describe("unified elicitation builders (6 interaction kinds)", () => {
  it("builds and parses plain confirm cards", () => {
    const built = buildConfirmElicitation({
      message: "Allow MCP server to inspect repository tags?",
      header: "GitHub MCP",
      sourceApp: "Claude Code CLI",
    })!;
    expect(built.card.sourceApp).toBe("Claude Code CLI");
    expect(built.card.questions).toEqual([{
      question: "Allow MCP server to inspect repository tags?",
      header: "GitHub MCP",
      options: [{ label: "Approve" }, { label: "Decline" }],
      custom: false,
    }]);
    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Approve"]]))).toBe("accept");
    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Decline"]]))).toBe("decline");
    expect(built.parseAnswer("arbitrary text")).toBeNull();
  });

  it("builds and parses single/multi-select choice cards with optional custom answers", () => {
    const strict = buildChoiceElicitation({
      question: "Select deployment target",
      options: ["staging", "production"],
      allowCustom: false,
    })!;
    expect(strict.card.questions[0]!.custom).toBe(false);
    expect(strict.parseAnswer(formatQuestionAnswers(strict.card.questions, [["staging"]]))).toEqual({ selected: ["staging"] });
    expect(strict.parseAnswer(formatQuestionAnswers(strict.card.questions, [["custom-env"]]))).toBeNull();

    const flexible = buildChoiceElicitation({
      question: "Select components",
      options: ["API", "Web"],
      multiSelect: true,
      allowCustom: true,
    })!;
    expect(flexible.parseAnswer(formatQuestionAnswers(flexible.card.questions, [["API", "CLI"]]))).toEqual({
      selected: ["API"],
      custom: "CLI",
    });
  });

  it("builds and validates structured JSON Schema forms with typed coercion", () => {
    const built = buildSchemaFormElicitation({
      message: "Configure deployment parameters",
      sourceApp: "TRAE CN CLI",
      requestedSchema: {
        type: "object",
        required: ["env", "retries", "confirmProd"],
        properties: {
          env: {
            title: "Environment",
            oneOf: [
              { const: "stg", title: "Staging" },
              { const: "prd", title: "Production" },
            ],
          },
          retries: { title: "Max retries", type: "integer", minimum: 1, maximum: 5 },
          confirmProd: { title: "Enable canary", type: "boolean" },
          regions: {
            title: "Regions",
            type: "array",
            items: { enum: ["us-east", "eu-west", "ap-east"] },
          },
          note: { title: "Release note", type: "string", maxLength: 50 },
        },
      },
    })!;

    expect(built.card.questions).toHaveLength(5);
    expect(built.card.sourceApp).toBe("TRAE CN CLI");
    expect(built.card.questions[0]!.options.map((o) => o.label)).toEqual(["Staging", "Production"]);
    expect(built.card.questions[2]!.options.map((o) => o.label)).toEqual(["Yes", "No"]);
    expect(built.card.questions[3]!.multiSelect).toBe(true);

    const validReply = formatQuestionAnswers(built.card.questions, [
      ["Production"],
      ["3"],
      ["Yes"],
      ["us-east", "ap-east"],
      ["hotfix"],
    ]);
    expect(built.parseAnswer(validReply)).toEqual({
      action: "accept",
      content: {
        env: "prd",
        retries: 3,
        confirmProd: true,
        regions: ["us-east", "ap-east"],
        note: "hotfix",
      },
    });

    // Rejects non-integer or out-of-range numeric values.
    const badRetry = formatQuestionAnswers(built.card.questions, [["Production"], ["3.5"], ["Yes"], [], []]);
    expect(built.parseAnswer(badRetry)).toBeNull();
    const outOfRange = formatQuestionAnswers(built.card.questions, [["Production"], ["9"], ["Yes"], [], []]);
    expect(built.parseAnswer(outOfRange)).toBeNull();

    // Missing required field returns null.
    const missingRequired = formatQuestionAnswers(built.card.questions, [["Production"], [], ["Yes"], [], []]);
    expect(built.parseAnswer(missingRequired)).toBeNull();

    // Unsupported nested object schema fails closed (null).
    expect(buildSchemaFormElicitation({
      message: "Nested",
      requestedSchema: { type: "object", properties: { nested: { type: "object" } } },
    })).toBeNull();

    // Undeclared required property fails closed (null).
    expect(buildSchemaFormElicitation({
      message: "Missing prop",
      requestedSchema: { type: "object", required: ["ghost"], properties: {} },
    })).toBeNull();

    // Empty schema falls back to plain confirm with empty content object.
    const emptyForm = buildSchemaFormElicitation({
      message: "Proceed with action?",
      requestedSchema: { type: "object", properties: {} },
    })!;
    expect(emptyForm.parseAnswer(formatQuestionAnswers(emptyForm.card.questions, [["Approve"]]))).toEqual({
      action: "accept",
      content: {},
    });
    expect(emptyForm.parseAnswer(formatQuestionAnswers(emptyForm.card.questions, [["Decline"]]))).toEqual({
      action: "decline",
    });
  });

  it("builds multiline/editor cards preserving newlines across serialization", () => {
    const built = buildMultilineElicitation({
      question: "Edit commit message",
      header: "Pi Editor",
      initialText: "feat: draft",
      sourceApp: "Pi CLI",
    })!;
    const reply = formatQuestionAnswers(built.card.questions, [["feat: add warm pool\n\n- isolate concurrent runs\n- evict on TTL"]]);
    expect(built.parseAnswer(reply)).toBe("feat: add warm pool\n\n- isolate concurrent runs\n- evict on TTL");
  });

  it("validates URL authorization elicitations strictly to credential-free https:// URLs", () => {
    expect(parseSafeElicitationUrl("https://auth.example.com/device?code=ABCD")).toBe("https://auth.example.com/device?code=ABCD");
    expect(parseSafeElicitationUrl("http://insecure.example.com/login")).toBeNull();
    expect(parseSafeElicitationUrl("javascript:alert(1)")).toBeNull();
    expect(parseSafeElicitationUrl("file:///C:/Windows/win.ini")).toBeNull();
    expect(parseSafeElicitationUrl("https://user:pass@example.com/login")).toBeNull();
    expect(parseSafeElicitationUrl("not-a-url")).toBeNull();

    const built = buildUrlElicitation({
      message: "Authorize Linear access in your browser.",
      url: "https://linear.app/oauth/authorize?client_id=123",
      sourceApp: "Codex CLI",
    })!;
    expect(built.card.actionUrl).toBe("https://linear.app/oauth/authorize?client_id=123");
    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Completed"]]))).toBe("accept");
    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Decline"]]))).toBe("decline");

    expect(buildUrlElicitation({ message: "Bad link", url: "javascript:void(0)" })).toBeNull();
  });

  it("builds ExitPlanMode plan approval cards supporting approve, revise, and custom feedback", () => {
    const built = buildPlanApprovalElicitation({
      plan: "1. Add warm pool\n2. Wire ACP fork\n3. Run isolated tests",
      sourceApp: "WorkBuddy Code",
    })!;
    expect(built.card.questions[0]!.header).toBe("Execution Plan");
    expect(built.card.questions[0]!.custom).toBeUndefined();

    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Approve plan"]]))).toEqual({ approved: true });
    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Request changes"]]))).toEqual({ approved: false });
    expect(built.parseAnswer(formatQuestionAnswers(built.card.questions, [["Keep step 1, skip step 3 for now"]]))).toEqual({
      approved: false,
      feedback: "Keep step 1, skip step 3 for now",
    });
  });

  it("adapts standard ACP elicitation/create for form and URL modes", () => {
    const adapter = createAcpElicitationRequest();
    expect(adapter.cancelled).toEqual({ action: "cancel" });

    const form = adapter.parse({
      mode: "form",
      message: "Enter project alias",
      requestedSchema: {
        type: "object",
        required: ["alias"],
        properties: { alias: { type: "string", title: "Alias" } },
      },
    })!;
    expect(form.questions).toHaveLength(1);
    expect(form.answered(formatQuestionAnswers(form.questions, [["alpha"]]))).toEqual({
      action: "accept",
      content: { alias: "alpha" },
    });

    const url = adapter.parse({
      mode: "url",
      message: "Complete OAuth sign-in",
      url: "https://example.com/oauth",
    })!;
    expect(url.actionUrl).toBe("https://example.com/oauth");
    expect(url.answered(formatQuestionAnswers(url.questions, [["Completed"]]))).toEqual({ action: "accept" });
    expect(adapter.parse({ mode: "url", message: "Bad", url: "http://example.com" })).toBeNull();
  });

  it("normalizes delegated question requests without structured questions so run_cli never falls back to Allow/Deny", () => {
    expect(normalizeDelegatedQuestion({ summary: "Which branch should I push to?" })).toEqual([
      { question: "Which branch should I push to?", options: [] },
    ]);
    expect(normalizeDelegatedQuestion({ summary: "Pick mode", choices: ["Fast", "Safe", "Fast"] })).toEqual([
      { question: "Pick mode", options: [{ label: "Fast" }, { label: "Safe" }] },
    ]);
  });
});

describe("human-only tool backstop across all approval modes", () => {
  const humanTools = [
    "AskUserQuestion",
    "ask_user",
    "ExitPlanMode",
    "exit_plan_mode",
    "mcp__workbuddy__ExitPlanMode",
    "request_user_input",
    "request_user_input_async",
    "elicitation",
    "elicitation_create",
  ];

  it.each(["ask", "edits", "auto", "custom", "full"] as const)(
    "never auto-approves human-only elicitation or plan tools in %s mode",
    (mode) => {
      for (const tool of humanTools) {
        expect(isHumanOnlyTool(tool)).toBe(true);
        expect(
          autoVerdict(mode, tool, { commandAllowed: true, toolAllowed: true, ownFilesRead: true }),
          `${mode}:${tool}`,
        ).toEqual({ approve: null, source: "no-grant" });
      }
    },
  );
});

describe("createChatToolApproval askDetailed and question metadata", () => {
  it("preserves always=true on askDetailed and sourceApp/actionUrl on question cards", async () => {
    const abort = new AbortController();
    const opened: unknown[] = [];
    const openedQuestions: unknown[] = [];
    const approval = createChatToolApproval({
      signal: abort.signal,
      open: (ask) => opened.push(ask),
      resolved: vi.fn(),
      openQuestion: (ask, questions) => openedQuestions.push({ ask, questions }),
      resolvedQuestion: vi.fn(),
    });

    const decisionPromise = approval.askDetailed("Read", "Read README.md", undefined, "req-1", false, {
      allowSession: true,
      sourceApp: "Codex CLI",
    });
    expect(opened[0]).toMatchObject({ id: "req-1", allowSession: true, sourceApp: "Codex CLI" });
    expect(approval.answer("req-1", "allow", undefined, true)).toBe("allowed-once");
    expect(await decisionPromise).toEqual({ allowed: true, always: true });

    const qPromise = approval.question(
      "ask_user",
      "Authorize link",
      [{ question: "Authorize link", options: [{ label: "Completed" }], custom: false }],
      "req-q1",
      { sourceApp: "Qoder CN CLI", actionUrl: "https://auth.example.com/verify" },
    );
    expect(openedQuestions[0]).toMatchObject({
      ask: { id: "req-q1", sourceApp: "Qoder CN CLI", actionUrl: "https://auth.example.com/verify" },
    });
    expect(approval.answer("req-q1", "answer", "Completed")).toBe("answered");
    expect(await qPromise).toBe("Completed");
  });
});
