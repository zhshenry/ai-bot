# Orca

`server/browser/cookies/policy.ts` adapts the list of Google cookies that are never
imported from Orca's `src/main/browser/cookies/policy/cookie-import-exclusions.ts` at
commit `ffadf731`, https://github.com/stablyai/orca, MIT License, Copyright (c) 2026
Lovecast Inc. The full license text is in [LICENSE](LICENSE) and is named at the top
of the adapted file.

`server/drivers/acp/fork.ts` adapts ACP `session/fork` capability probing, CLI
version-scoped caching, and session-fork verification from Orca's
`src/main/acp/capabilities/acp-fork-support.ts` and
`src/main/acp/conversation-copy/acp-conversation-copy.ts` (`main` branch),
https://github.com/stablyai/orca, MIT License, Copyright (c) 2026 Lovecast Inc.

`server/drivers/acp/grok-task-control.ts` adapts Grok ACP background task and
subagent events and stop responses from Orca's
`src/main/acp/acp-dialects/grok-background-tasks.ts`, `grok-background-task-stop.ts`,
`grok-subagents.ts` and `grok-subagent-stop.ts` at
[7119ce004ee0eb4cedb3c5d793131f9c9777d453](https://github.com/stablyai/orca/commit/7119ce004ee0eb4cedb3c5d793131f9c9777d453),
MIT License, Copyright (c) 2026 Lovecast Inc. See [LICENSE](LICENSE).
