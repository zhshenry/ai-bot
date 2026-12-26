# Verifying AI Bot

主聊天 Bot 收发聚合、跨任务双方原话、恢复来源及宽窄窗返回状态见 [REL014 本地验收](../requirements/shared/rel014-bot-exchange-timeline/qa.md)。该功能尚未发布，完整候选门禁与文件符号链接权限限制单独记录。

系统提示词预算、Pi 工具按需发现和 USB Android 控制退役的本地结果见 [REL015 验收](../requirements/shared/rel015-prompt-and-tool-context-budget/qa.md)。下方旧 USB 工具链记录保留历史范围，不能恢复退役能力。

多人云端工作区、外部访客借用与跨工作区迁移已退役。当前本机登录、历史读取、导出和权限边界以 [2026-12-02 退役验收](../requirements/shared/rel005-upstream-retirement-and-identity/workspace-retirement-20261202.md) 为准；下方旧云团队与借用指南仅保存历史说明，不能用于恢复这些执行路径。

手动网址快捷入口退役、旧记录保留及聊天页面固定保留见 [2026-11-29 常用网页退役验收](../requirements/shared/rel005-upstream-retirement-and-identity/qa.md#常用网页退役)。

AI 图像、语音、实时通话及高级设置的单层卡片、分隔行和同行操作见 [2026-11-29 布局验收](../requirements/shared/rel005-upstream-retirement-and-identity/qa.md#ai-设置卡片层级)。

收件箱「最近已读」命名、纯欢迎对话过滤及发送消息后恢复正常展示见 [2026-11-29 隔离验收](../requirements/shared/rel005-upstream-retirement-and-identity/qa.md#收件箱最近已读)。

当前入口、内部命名和退役能力以 [REL005 清理验收](../requirements/shared/rel005-upstream-retirement-and-identity/qa.md) 为准。下面的带日期记录保存当时事实，不能用于恢复已下线的设备配对、旧反馈或上游安装流程；当前隔离验证命令使用 `pnpm control:ai-bot`。

已移除的文件引用使用删除线，并注明不能作为当前验证入口；代码块内的命令仍按可执行内容检查，不以删除线豁免。没有随仓归档的历史截图或附件明确标为“未归档”，不作为当前通过证据。当前链接、命令、源码和接口引用继续逐项检查。

[文档入口](../README.md) · [需求总表与资料规则](../requirements/README.md) · [本次文档整理验收](../requirements/shared/rel004-requirements-and-documentation/qa.md)

根目录分组、构建输出统一、可选扫描与赞助配置移除，以及空间占用分析见
[2026-11-29 项目目录整理](project-layout-20261129.md)。

根目录预览入口整理、开发指引来源与缓存位置调整见[2026-11-29 清理核查](root-preview-cleanup-20261129.md)。

Windows v0.1.0 的发行来源、真实安装、完整文件校验和未通过的回归见[2026-11-29 发布验收](release-v0.1.0-20261129.md)。

AI Bot 的 Pi 主运行时、CLI 应用和持续聊天改造见[本地验收记录](ai-bot-pi-runtime.md)。
本机电脑授权在 Vault 解锁期间丢失的修复、OpenMausBot 源码对照和隔离截图工具验收见[启动授权同步](desktop-computer-grant-20261129.md)。
AI Bot 的当前产品文案、Bot 身份与兼容名称边界见[品牌文案验收](ai-bot-branding.md)。
侧栏 Bot 菜单按截图移除指定操作、空「更多」入口和多余分隔线见[菜单精简验收](sidebar-menu-20261129.md)。
默认数据目录统一为 `.aibot` 的行为与隔离启动结果见[数据目录验收](aibot-data-dir-20261128.md)。
Windows Codex Desktop 与独立 CLI 的发现、来源选择及模拟委派见[Codex Desktop 验收](codex-desktop-20261129.md)。
Windows Cursor、DSH 和 Claude Code 的桌面引擎发现、来源选择及模拟委派见[三家 Desktop 连接验收](native-desktop-20261129.md)。
CLI 与桌面端内置引擎的独立连接、旧来源迁移和最新界面结果见 [REL006 验收](../requirements/shared/rel006-native-cli-and-desktop-connections/qa.md)；当前两组分开管理。
应用详情「当前连接状态」的独立折叠、整行悬停、连接器入口、窄窗和英文版式见 [REL026 验收](../requirements/desktop/rel026-app-detail-connection-status/qa.md)，未发布。
内置 Skills 的中文触发、当前产品说明、旧指南移除与 Pi USB 手机工具链路见[Skills 整理验收](builtin-skills-20261129.md)。
国内图片、语音回复及实时通话供应商补齐见[2026-11-28 国内服务验收](domestic-services-20261128.md)。
国内图片单图编辑与图生图补齐见[2026-11-28 图片编辑验收](native-image-edits-20261128.md)。
对话答复卡片的参考样式、真实组件截图及隔离验证见[2026-11-28 卡片验收](answer-cards-20261128.md)。
普通答复归并为选择／填写两类后的类型清单、兼容行为与验证见[答复卡片归并](answer-card-consolidation-20261128.md)。
设置、右侧 Bot 面板精简及服务退役见[2026-11-28 验收记录](settings-consolidation-20261128.md)；当前完成数量、逐条状态与上游依赖修复见[完成度复核](settings-completion-audit-20261128.md)。

AI Bot has one development control surface: `pnpm control:ai-bot`. This local
command alias runs the headless verbs (docs/headless-cli.md), which call the
MCP tools in `scripts/mcp-server.ts`, so verification uses the same URL
validation, task pinning, bounded transcripts, wait states, and redaction as
external MCP clients and scripts.

独立服务、协议包、原生标识和旧手机链路的清理结果及必要存量兼容边界见[2026-11-28 兼容清理完成记录](compat-cleanup-20261128.md)。

剩余远程手机 App、旧发布脚本、内部身份续清，以及 Windows CLI 退出和 Pi 端到端夹具独立修复见[续清验收](compat-residue-cleanup-20261128.md)。

参考 OnoSan 接入本产品 GitHub Releases、手动重启安装与便携包更新边界见[2026-11-29 自动更新验收](github-updates-20261129.md)。该记录更新了此前“自有更新尚未接入”的源码状态，正式跨版本安装仍须在发版后验收。

反馈公网接收与 GitHub 建单的[2026-11-29 真实核查与修复](feedback-live-20261129.md)：生产接收端已支持 `ai_bot`，服务器持久化、唯一私有 Issue、客户端回执及同编号去重通过真实验收；测试单已关闭，WeLink 与 GrokBot 接管仍未验收。

AI Bot 的 16 套模板适配与导入验证见[模板适配记录](ai-bot-template-adaptation.md)。

## Launch

Start a fixture in one terminal:

```sh
node --experimental-strip-types scripts/control-ai-bot.ts launch
```

Run the foreground launcher directly rather than through `pnpm`; this ensures
it receives Ctrl-C and can stop its child before removing the temporary data.

The launcher gives the child a temporary home and data directory and chooses
free harness/webhook ports. Ordinary Bot turns use the real Pi SDK with the
repository's loopback model fixture. Native CLI application tests use owned
stand-ins separately; their launch records do not represent Pi turns. The
printed URL, PID and persistent log belong to that exact child. The user's
running app and personal data stay outside the fixture.

Scripted Pi evidence in `room-plan.json.evidence.jsonl` records the actual SDK
prompt and tool result. Tool entries contain `message` and the matching runtime
`event`, bound by thread, instance and tool-call ID; read `event.ok` and
`event.output`. Do not construct a CLI launch record or an MCP response envelope
for an in-process Pi turn. Required context, unexpected extra turns and tool
failures must fail the fixture unless the plan explicitly expects that failure.

Use the current launcher and its explicit test options to script replies,
gates and tool calls. A historical fake CLI setting does not switch the
primary chat runtime. For Live calls, `AI_BOT_OPENAI_LIVE_URL` is forwarded only
when it is a loopback
`http://127.0.0.1:PORT` (the fake GPT-Live that
`node --experimental-strip-types server/testing/fake-openai-live.ts` prints),
and `AI_BOT_OPENAI_LIVE_KEY` crosses only with it, so that key can only ever
reach the fake.

Pass the printed URL explicitly from a second terminal:

```sh
pnpm control:ai-bot doctor --url http://127.0.0.1:PORT
```

Mutating commands refuse silent port discovery. This prevents a verification
recipe from sending messages to the user's running app by accident.

## Drive

Use only mapped, tested commands:

- [The headless command line](headless-cli.md)
- [Chat turns](chat-turns.md)
- [OpenAI reply readout](openai-readout.md)
- [Conversation context compaction](context-compaction.md)
- [Work summaries and engine hooks](digests.md)
- [OpenAI-compatible structured tools](openai-tools.md)
- [Per-bot tool selection and local-model checks](tool-selection.md)
- [OpenCode model variants through ACP](opencode-variants.md)
- [Bot setup, model scope, and file continuity](bot-continuity.md)
- [Reviewed Chief team setup and scoped deletion](team-setup.md)
- [MausBot, everyone's helper](mausbot.md)
- [Profile proposal and credential-card lifecycle](proposal-cards.md)
- [Full Access without duplicate approvals](full-access.md)
- [Bots changing app settings, and the guards Full access cannot skip](app-settings.md)
- [Gmail draft creation, send approval and revision](gmail-drafts.md)
- [Exact command allowlist UI and saved rules](command-allowlist.md)
- [The safety floor: a never-list no grant can allow](safety-floor.md)
- [Waiting for an occupied desktop](computer-wait.md)
- [Chat UI, driven headlessly](chat-ui.md)
- [Computer panel focus hand-off](computer-panel-focus.md)
- [Taking control of a bot's computer](take-control.md)
- [Saved steps: repeating a computer task without AI](saved-steps.md)
- [Native dictation retention and send-to-stop](dictation.md)
- [Proactive routines and the brief](proactive-routines.md)
- [Waits: tell me when, with no AI while waiting](waits.md)
- [Check-backs: a bot comes back later by itself](check-backs.md)
- [Hand-off status: who's working on what](handoff-status.md)
- [A new Cloud's first hour](first-hour.md)
- [Chat widgets](widgets.md)
- [Pages and apps in a room](room-pages.md)
- [The Inbox on every plan](inbox.md)
- [Reactions](reactions.md)
- [Chat widgets: prompts to try with a real bot](widget-prompts.md)
- [Phone web app installation and safe areas](phone-web-app.md)
- [Welcome flow and guided tour](onboarding.md)
- [Channels](channels.md)
- [In-chat team coordination](room-coordination.md)
- [Retired remote Bot API teammates](remote-teammates-retired.md)
- [Question cards: a teammate's question, in its chat and the person's inbox](question-cards.md)
- [Chief authority over additional departments](team-access.md)
- [Engines and Doctor](engines.md)
- [Pi shell timeout bounds and recovery after tool errors](pi-shell-timeouts.md)
- [Cline engine and native loopback qualification](cline.md)
- [Grok steering a running turn](grok-steering.md)
- [Claude coordination and turn-scoped tools](claude-tool-lifecycle.md)
- [Codex bot instructions](codex-instructions.md)
- [Codex browser routing and native search](codex-browser-routing.md)
- [Codex helper event isolation](codex-helpers.md)
- [Qwen model route selection](qwen-models.md)
- [Kimi subscription and Platform model selection](kimi-models.md)
- [Team backups](team-backups.md)
- [Sharing a whole team](team-sharing.md)
- [The organization library](org-library.md)
- [Preset bots](presets.md)
- [Teams and shared instructions](teams.md)
- [Full workspace backups](workspace-backups.md)
- [Optional company cloud backups](company-backups.md)
- [Organization library: the desktop channel](desktop-library.md)
- [Fleet: many workspaces on one server](fleet.md)
- [Workspaces screen and the fleet agent](workspaces.md)
- [Hosted workspace sign-in and revocation](hosted-workspaces.md)
- [Shared-workspace trust: loopback, card answerers, decision log](shared-workspace-trust.md)
- [Shared-workspace governance: bot visibility and admin activity](shared-workspace-governance.md)
- [Who can see, chat with and change each team bot](team-bot-access.md)
- [Usage ledger](usage-ledger.md)
- [Bounded built-in tool results](tool-results.md)
- [Memory: recall, upkeep and the tidy-up](memory-layer.md)
- [Spend cap and sell prices](spend-cap.md)
- [Enterprise layer loading and license expiry](enterprise-license.md)

`control-ai-bot ui` ([Chat UI, driven headlessly](chat-ui.md)) drives the real
renderer in a headless Chrome by accessible name, so composer sends, transcript
rows, tool chips and server feature flags are provable from the command line.
Other renderer-only behavior—Settings, sidebar drag-and-drop, the VM modal, the
built-in browser panel, and updater UI—is still not proven by the harness. Use
the relevant Electron/package smoke test and state that limitation. Add a map
entry only after the shared control surface can really drive it.

The [switchable local environments recipe](local-environments.md) verifies
creating, switching between and recovering named local environments by hand on
a packaged desktop install; the control surface cannot drive it, so it is not
in the map above.

The [talk shortcut recipe](talk-shortcut.md) checks hold-to-talk from any app, the
reply box and the Quick asks chat by hand on a packaged side-by-side build; the
control surface cannot drive a global shortcut or the microphone, so it is not
in the map above.

The [move to My Cloud fixture](cloud-send.md) runs this computer's server and a
Cloud home with the desktop's own wiring between them, and runs and checks the
one-time move as main does.

The [server of the person's own as home fixture](own-home.md) runs this
computer's server and servers of the person's own with main's wiring for
**Make <server> my home**: the move, routines that run once, this computer then
lent to that server by itself, and none of it for a server shared with others.

The [MCP sign-in fixture](mcp-sign-in.md) checks remote sign-in, callback URL
paste-back, MCP tools and logout cancellation through the real settings panel
and a synthetic OAuth provider in a disposable workspace.

The [Whop fixture](whop.md) checks its one-click setup, cancellation, denied
consent, discovery failures, reconnect and disconnect using that same registry
and a synthetic provider, without accessing a real Whop account.

The [bot contact cards fixture](bot-contact-cards.md) checks the AgentMail,
AgentPhone, Vapi and Telnyx cards: a pasted key that is refused, replaced and
deleted on Disconnect, kept in a header and out of every listing, against a
loopback stand-in for Vapi.

The [Postiz fixture](postiz.md) checks the Apps page's Postiz card in the Social
category: Postiz Cloud's sign-in and an API key for a person's own Postiz, the
bot's turn getting the `postiz` tools with the token kept out of every answer,
transcript and log, plain refusals, revocation and disconnect, against loopback
stand-ins for Postiz.

The [X card fixture](x-connector.md) checks the Apps page's X card: a plan's
included calls with the month's use, the person's own treg key (saved, tested,
removed, used first) and a used-up month, against loopback stand-ins for treg
and the relay.

The [Connected Apps OAuth fixture](connected-apps-oauth.md) checks blocked-popup
recovery, safe authorization links and abandoned-account retries through real
renderer components and isolated HTTP routes.

The [desktop server connection smoke](desktop-server-connection.md) mounts the
real Settings connection component in disposable Electron windows.

The [loading screen and tray smoke](startup-tray.md) checks the startup close
button, hidden handoff, tray restore, and Quit in a disposable Electron profile.

The [optional organization connection smoke](organization-settings.md) checks
the real Settings panel and production desktop client against a synthetic
Admin server, including cancellation, revocation and unchanged normal startup.

The [personal Cloud account smoke](cloud-account.md) checks optional browser
sign-in, server-verified Pro status and sign-out in a disposable Electron profile.

The [rail of Clouds](cloud-rail.md) checks the session's list of Clouds, which
pages may read the rail, opening a place by its id, hiding the rail, and buying
another Cloud, with a loopback Admin and the real app in a disposable preview.

The [embedded server recovery smoke](desktop-server-recovery.md) crashes real
Electron-owned fixture servers, verifies bounded recovery and private access,
and proves quit cancels recovery without replaying an interrupted fixture turn.

The [external runtimes recipe](external-runtime.md) proves a bot's standing
comms capability from `external-runtimes.json` against a disposable server and
the fake engine: scope, on-demand token reads, `coordinate_bots` roots polled
through `assignment_status`, and immediate dispatch to a free teammate.

The [cloud preview fixture](cloud-preview.md) mounts the real Computer panel
against an isolated server for image decoding, loading, and recovery UI checks.

The [VPS recovery fixtures](vps-recovery.md) reproduce preview/startup contention
and Docker-over-SSH timeout cleanup without contacting a real server.

The [live browser fixture](browser-live.md) mounts the real Browser panel with
an explicitly selected native engine and Chrome in a disposable home, covering
watching, takeover, input, and profile switching.

The [page health and recorded browser steps check](browser-steps.md) drives the
real engine against a fixture page with failing requests and page errors, and
reads the recorded steps back through the server.

The [Local VM resume fixture](local-vm-resume.md) checks idle stop, restart
recovery, guarded resume and the stopped-to-ready Computer panel flow.

The [local computer launch regression](local-computer-launch.md) starts the
host CUA gate through real Electron in a disposable home, without opening the
desktop app or controlling the user's computer.

The [remote desktop viewer fixture](desktop-viewer.md) checks the bundled
noVNC page, authenticated WebSocket proxy, desktop input, reconnect and logout
against an isolated server, synthetic desktop and VPS SSH forward.

The [bot settings fixture](bot-settings.md) checks profile saves, standing
instructions, history restore, skill/memory refresh, and stale-response isolation.

The [hosted Slack management fixture](hosted-slack-management.md) checks the
agent settings link to Admin: hosted-only availability, the member-readable
route module, and stale-response isolation.

The [Slack for Team Clouds fixture](team-slack.md) checks a Slack message handed over with a member's own session:
a channel's shared conversation, a direct message's private chat, who may ask and stop, and the signed reports a
stand-in Admin takes; and the same on a My Cloud, where both are the owner's ordinary conversations. It reaches no
Slack workspace and no real Admin.

The [chat and settings polish fixture](chat-polish.md) exercises attachment
galleries, opt-in video playback, persisted tool details, and responsive settings
through the real renderer in an isolated fake-engine workspace.

The [rich tables fixture](rich-tables.md) checks Markdown tables and message-scoped
CSV/TSV previews, large-file virtualization, sorting, search, export and keyboard
interaction in a disposable workspace.

The [recent files fixture](computer-files.md) mounts the Files panel with synthetic
digest rows and real message-scoped downloads from a disposable workspace.

The [Data viewer fixture](data.md) checks real DuckDB loading, querying, export,
restart persistence, result history and the full renderer's 100,000-row grid
in a disposable workspace with synthetic data.

The [people invitation fixture](people.md) checks hosted workspace sign-in,
roles and device revocation through the real HTTP API with a stubbed email
service. It does not drive the People settings UI through `control-ai-bot`.

The [sidebar fixture](sidebar.md) checks archive and delete confirmations, their
default focus, keyboard wrapping and focus return against two disposable bots;
its departments recipe drags bots to reorder them and into new departments.

The [sidebar attention geometry fixture](sidebar-attention.md) measures the
Active Threads popover's width and inset in the open sidebar and its column of
avatars in a headless Electron window, so the menu never crosses the window's
left edge and loses its title.

The [avatar provider fixture](avatar-providers.md) checks image-provider settings,
keyless local generation, saved-key handling, and safe errors with a local fake API.

The [independent threads fixture](threads.md) checks nested sidebar navigation,
per-thread models, simultaneous direct conversations and thread-scoped Stop.

The [custom ACP model fixture](custom-acp-models.md) checks native model and
thinking choices, independent bot defaults and thread overrides, and retained
settings and catalogs after restart with an offline ACP engine.

The [GitHub Copilot engine checks](copilot-engine.md) cover its ACP catalog,
model and effort selection, sign-in detection, and moving a bot or conversation
between Claude, Copilot and a custom ACP agent with fake engines.

The [mobile generated-image checks](mobile-generated-images.md) cover native image
attachments and message-scoped download authorization using isolated fixtures.

The [guarded external messages fixture](guarded-messages.md) checks atomic
branch and approval preconditions, retry receipts, and refusal to queue or
steer messages from external interfaces. It also verifies bounded request
lineage snapshots, Chief continuations and exact-execution Stop without
interrupting a newer request.

The [Live calls fixture](live-calls.md) checks the call id on spoken requests,
the one "call" row a finished call leaves, its generated title and the desktop's
record row, against the fake GPT-Live in a disposable workspace. `control-ai-bot`
cannot start a call, so the recipe also calls the harness's own routes. It
proves no real audio, OpenAI key or phone.

The [right-to-left fixture](bidi.md) checks per-block direction in bot replies
and per-line direction in sent turns, with code pinned left-to-right.

The [routines fixture](routines.md) checks confirmed proposals, manual and
scheduled runs, central run logs, List/Calendar views, and bot-scoped routines
using the real renderer and an isolated fake-engine server.

The [interval restrictions recipe](interval-restrictions.md) checks weekday and
time-window limits on scheduled routines in that same disposable fixture.

The [automation reports recipe](automation-reports.md) checks that every run
reports into the bot's chat as one captioned bot message, that quiet runs write
nothing, that a run's question is answered in that chat, and the concurrency
rule with the person's own turn, in the real renderer and end to end.

The [server settings recipe](server-settings.md) checks browser provider sign-in
with an offline CLI and custom-domain validation without touching live accounts.

The [engine library fixture](engines-ui.md) checks onboarding and Settings cards,
responsive layouts, theme contrast, and status refreshes without losing drafts.

The [Claude account recipe](claude-account.md) checks sign-out, cancellation and
retry against an offline Claude CLI confined to a disposable home.

The [Claude custom endpoints](claude-endpoint.md) checks a per-bot DeepSeek/GLM
endpoint in Settings and its turn against the fake Claude CLI: its own
directory, its model and routing, the token kept out of the engine list, and
edits that keep the saved token.

The [provider recovery recipe](provider-recovery.md) verifies real Grok image
transport and Claude authentication against loopback APIs, plus scoped thread
approvals and provider safety errors in an isolated desktop UI.

The [chat model backup retirement fixture](automatic-recovery.md) checks that legacy
backup settings and failover records cannot switch models, and that failures stay
on the selected model while explicit manual model changes remain available.

The [skill approval lifecycle recipe](skill-approval-lifecycle.md) checks Deny,
missing staged records and active-thread deletion in two isolated app windows,
including the surviving conversation and sending again without deleting the bot.

The [Codex account recipe](codex-account.md) checks account switching against an
offline Codex CLI whose identity is synthetic and whose credential directory is empty.

The [ChatGPT plan recipe](chatgpt-plan.md) checks the separate official OAuth
flow, credential rotation, account ownership, and native Responses routing.

The [mention fixture](mentions.md) checks candidate selection, composer highlighting,
sent mentions, multiline scrolling and responsive wrapping in real chat views.

The [Group and Goal Local VM recipe](group-local-vm.md) checks per-speaker
desktop routing, cancellation, and computer authority cleanup.

## Evidence

The [Gemini speech fixture](gemini-speech.md) checks write-only credentials,
voice selection and WAV synthesis against an offline provider in an isolated
server, with manual steps for real Google access and playback.
The [DeepSeek speech fixture](deepseek-speech.md) checks the shared DeepSeek
key, the Stella/Tide choice, WAV synthesis and DeepSeek transcription against an
offline provider in an isolated server.

The [persistence responsiveness benchmark](persistence-performance.md) measures
synthetic message/log bursts and history scans, with isolated chat, visibility
and packaged-worker checks. It is not a production capacity qualification.

The [backup responsiveness benchmark](backup-responsiveness.md) compares in-process
and worker exports using synthetic data, with isolated backup workflow checks.

The [Japanese desktop font recipe](japanese-desktop.md) checks real Firefox and
XFCE glyph rendering in disposable managed desktops, including fresh recreation.

The optional [Podman full-stack acceptance recipe](podman-self-hosting.md)
checks the Compose deployment with a fresh home, fake engine, and two desktops.
It includes workspace ownership, persistence, and proxy authentication checks.

The [Podman Firefox sandbox recipe](podman-firefox.md) checks the capability set a
managed desktop keeps so Firefox can start, with before/after acceptance evidence.

The [Hetzner launch record](hetzner-launch-2026-09-07.md) is a dated self-hosting
run on a disposable VPS: what passed, what was corrected, and what it does not prove.

Keep the JSON from `wait` and `messages`, the exact command sequence, and the
fixture's printed log path. Evidence must show both the action and the resulting
state. A green unit test alone does not prove a user workflow.

## Cleanup

Interrupt the `launch` process with Ctrl-C. It stops the exact child it owns and
removes only its temporary data directory. The server log remains at the
printed path. Never kill processes by name and never delete a broad temp root.

桌面灵动岛、主 Bot 对话、私有反馈及发版工作协议迁移见 [2026-11-28 迁移验收](island-feedback-release-20261128.md)。

## 补充验收记录

- [AI 服务设置验证](ai-service-settings.md)
- [AI Bot MCP 页面排版验收](design-qa.md)
- [国内图片接入验收](domestic-images-20261128.md)
