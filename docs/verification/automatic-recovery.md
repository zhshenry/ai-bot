# Chat model backup retirement

AI Bot keeps the selected chat model when a provider cannot start, reaches its usage limit, or requires sign-in. There is no global recovery setting, per-bot backup list, quota-switch card, automatic resend on another AI, or automatic return to a previous AI. Manual model selection and ordinary same-model retries remain available.

Stored `automaticRecovery` configuration is ignored and removed on the next normal config save. A bot's stored `fallback` field is removed on registry load. New configuration patches for either field are refused. Old failover records cannot change the selected model. Saved messages remain intact; legacy quota-card metadata is readable but cannot apply a model change.

Run the isolated Pi fixture and the related configuration and limit-notice checks:

```sh
node_modules/.bin/vitest run server/chat-model-backups-retired.e2e.test.ts server/host/model-limits.test.ts server/config.test.ts server/pi-runtime-migration.test.ts server/limit-notices.test.ts server/routine-recovery.test.ts server/routines-limit-reset.test.ts
```

The fixture injects both old configuration layers and an old failover record into its temporary home, then returns startup and quota failures from a loopback model. It checks that only the selected model is contacted, both obsolete write APIs are rejected, no quota-switch card appears, and an explicit manual model change still succeeds. It uses no real model account, personal app data, desktop input, or production service.

Settings navigation and bot model controls are covered by ~~`SettingsWindow.peek.dom.test.ts`~~（已移除，仅为当时记录，不是当前验证入口） and `src/components/bot-settings/ModelSection.test.ts`. The English and Chinese catalogs omit the retired controls. Image-generation fallback and background helper model selection are independent of chat backup configuration.

Verified on 2026-11-27: the Pi retirement fixture and continuous-chat fixture passed; the related regression runs covered 801 passing cases, two skipped cases and three existing failures. Read-only overrides using the pre-change snapshots reproduced all three failures: config shadow-fleet membership, retained credential-instance membership, and the Settings places label. Type checks, the full build, both locale catalogs and typography passed. The scoped UI audit added no findings; three existing findings remain.

The isolated browser preview confirmed removal from the AI page, the compact Bot settings and the full Model section. English settings search returned no match for “backup model”; the narrower viewport had no horizontal document overflow. Historical quota-switch cards render as expired without model-change actions. The personal app was not restarted or replaced.
