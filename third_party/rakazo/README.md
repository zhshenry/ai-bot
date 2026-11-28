# Rakazo history cursor algorithms

Source: https://github.com/elie222/rakazo

Pinned commit: `1b3a8b826f6a771a3b17f1e3992397f15d236b04`.

Original file: `packages/adapters/src/runtime/context/history-compaction.ts`.

`server/history-progress.ts` adapts `nextCompactionBatchRange` and the contiguous
sequence check inside `selectCompactedHistory`. Changes: extract the sequence
check as a reusable pure function and use the batch cursor for OnOBot's bounded
history segments. OnOBot retains its token-budget compaction, storage and access
checks; no Prisma, queue or semantic-memory provider is imported.

Rakazo source is licensed under Apache-2.0; the complete license is in LICENSE.
The upstream NOTICE describes the unrelated Grok Bot import module, which is not
copied by this adaptation.
