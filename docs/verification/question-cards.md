# Question cards

Verify questions only against an isolated local fixture. The retired hosted workspace and inbox-copy workflow is not a current product path.

## Typed answers and pending questions

Run:

~~~sh
pnpm exec vitest run server/question-card-typed-line.e2e.test.ts server/late-question-today.e2e.test.ts server/late-question-source.e2e.test.ts
~~~

These tests use the actual local server, Pi runtime, persisted cards and question routes.

- Typing in the Bot's own chat answers a waiting free-text question with exactly those words. Repeating a send ID is idempotent; changing its text is rejected.
- A multi-part Pi question remains open when a line is typed; that line reaches the running turn instead.
- An unanswered question stays on Today after the turn ends. A late answer wakes the original Bot and clears the pending item.
- Deleting a room asker never redirects a late answer to whichever Bot is currently speaking.

## Permission and coordination boundaries

~~~sh
pnpm exec vitest run server/host/question-routing.test.ts server/host/ask-cards.test.ts server/teammate-follow-ups.e2e.test.ts
~~~

The host tests verify Full access and Ask behavior, who may relay an answer, how a Chief answers for the person, sign-in prompts, stopped cards and concurrent sends. The local integration suite verifies that follow-ups reach the original assignment and that results return to the requester.

Keep human approval separate from a Bot's own message. Preserve sender, Bot and thread ownership when answering or forwarding a question. An external event cannot acquire the person's authority.

## Component preview

Run the development preview:

~~~sh
pnpm exec vite --port 5287
~~~

Open [the shared question-card preview](../../dev/previews/question-cards-preview.html). It uses the actual card components with fixed fixture data. The preview demonstrates visual states; it does not replace server or permission verification.

Component coverage: [QuestionCard](../../src/components/QuestionCard.test.ts), [answers](../../src/components/QuestionCard.answer.test.ts) and [AskCard](../../src/components/AskCard.test.ts).
