# REL019 · 发送规则与胶囊控件验收

2026-12-15。范围为用户选定的整行胶囊及新建 Bot 的发送询问默认值，不包含安装或发布。

## 实现与回归

新建普通、模板及团队 Bot 保存独立的 `outbound: { policy: "ask" }`；总权限为 full 时该规则仍优先。创建草稿使用相同值。既有 Bot 不迁移；手动选择 allow 和历史缺少规则的回退保留。

控件复用 `SettingsPrimitives.Segmented`，增加整行等宽和选项提示支持；默认紧凑用法保持原尺寸。整行模式使用最小高度，375px 窗口下长标签换行，不省略权限含义。

- 新增／调整断言先在原实现复现 7 项失败；实现后 8 文件、218 项通过、1 项 Windows 条件跳过。
- 命令：`pnpm exec vitest run server/store.test.ts src/lib/bot-creation-draft.test.ts src/components/bot-settings/PermissionsSection.test.ts src/components/SettingsPrimitives.test.ts shared/outbound.test.ts server/outbound-requests.test.ts server/outbound-hold.test.ts server/new-bot-defaults.e2e.test.ts`。
- 窄窗换行调整后重跑两份控件用例，16 项通过。
- 范围 Oxlint 与 `pnpm typecheck` 通过；后续交接记录冻结范围的实际命令及结果。

## 实际界面

使用[隔离启动器](prototype/outbound-segmented-20261215/launch.ts)，所有请求仅到该次临时数据及回环模型服务。内置 IAB 工具两次初始化均报 `failed to write kernel assets`，改用项目现有 agent-browser 封装与独立 Chrome 资料目录完成实际渲染、原生点击、键盘及截图；未访问用户运行中的应用或账号。

[实际结果](evidence/outbound-segmented-20261215/ui-result.json)记录：

- 807×726、DPR 1：轨道 661×28，两项等宽；白色选中项、0.5px 内边缘与系统 13px 字体。
- 点击直接发送后后端为 allow，点击询问后为 ask。
- Space 选择直接发送，Shift+Tab 与 Enter 切回询问；均保存成功，键盘焦点可见。
- 375×812：轨道增高到 44，两项均高 40；长标签完整换行，无水平溢出。
- 最终假 Bot 的总权限为 full，发送规则仍为 ask；控制台无 warning／error。

[桌面询问](evidence/outbound-segmented-20261215/desktop-ask.png) · [桌面直接发送](evidence/outbound-segmented-20261215/desktop-allow.png) · [窄窗](evidence/outbound-segmented-20261215/narrow-ask.png) · [完整对照](evidence/outbound-segmented-20261215/comparison-full.png) · [局部对照](evidence/outbound-segmented-20261215/comparison-focused.png) · [视觉 QA](prototype/outbound-segmented-20261215/design-qa.md)。原始浏览器操作保留于 `.aibot-scratch/verify-evidence/rel019-outbound-segmented-20261215/browser-results.jsonl`。

## 范围交接与待验

本聊天的总权限默认值及本次发送默认值合并生成[代码与需求交接](../../../../.aibot-scratch/verify-evidence/rel019-outbound-segmented-20261215-checked/receipt.json)，共享总表[单独交接](../../../../.aibot-scratch/verify-evidence/rel019-outbound-segmented-20261215-register/receipt.json)。就绪须同时核对回执状态、实际检查和最终文件指纹，先前回执原件保留，不冒充本次冻结范围。

代码交接按 schema 3 安排未来准确发行候选的 Windows 完整八片，执行本次必跑守卫、关键契约、修改测试与追加检查；未修改的自动发现消费者留到准确候选矩阵重新认证。安装包、真实厂商账号、外部发送及发布不在本次验收范围内。
