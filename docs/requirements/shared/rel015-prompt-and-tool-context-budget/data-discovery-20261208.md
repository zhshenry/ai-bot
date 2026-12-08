# REL015 · 数据工具按需发现

2026-12-08 发行补记：本文当前已实现范围已随 [v0.2.3-rc.6](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3-rc.6) 在 main 发布；准确候选、完整 Windows、草稿／公开真实安装及 RC5／v0.2.2 内置升级见 [RC6 发行验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md). 真实账号／厂商／模型质量及尚未实现部分保持各专项边界；下文保留开发阶段原始状态与证据。

2026-12-08；[需求入口](proposal.md)。

## 交付范围

用户批准第二轮第 2 步。内置 Data 的 5 个工具从默认首轮完整定义改为现有 MCP 目录的搜索、完整定义及调用入口；搜索命中内置 Data 时返回完整参数与说明，后续复用同一目录名称。登录、凭据、外发等其他能力及其规则保持原路径。第 3 步说明加载、Bot 自定义职责、上下文窗口、历史压缩、工具退役和新发行不在本轮。

根目录 `dev` 从干净 HEAD `44e164b57873bf0062c1ac8c32a9d081551d8b3e` 开始。显式工具选择沿用原直挂和过滤路径；目录不能恢复禁用能力、越权目标或绕过参数／账号／授权检查。内置和自定义同名服务保持其真实来源，未知／无效参数不执行；关闭、取消和模型工具数量重排仍须兼容。

## 验收契约

| 旧行为 | 新行为 | 必须保留 |
| --- | --- | --- |
| 默认首轮列出 5 个 Data 完整定义 | 通过现有目录取得并调用 | 原数据服务、参数校验、真实名称、授权与结果 |
| 通用搜索仅返回摘要及参数签名 | 内置 Data 命中附带完整定义 | 外部 MCP 搜索保持原契约和大小边界 |
| 工具数量不足时才使用目录 | Data 主动按需提供 | 模型上限、其他服务器预算及晚到服务名称稳定 |
| 显式工具选择直接提供允许的工具 | 沿用该路径 | 禁用项不可见／不可执行，不经目录扩大权限 |

完成条件：主助手、普通 Bot、30 技能三组实际 SDK 请求的完整首轮开销降低；数据导入、结构检查、SQL、图表和导出能在隔离服务执行；记录搜索返回、总模型轮次及整项任务输入的增量；直接／目录参数、许可和调用结果一致。真实分词、模型自主规划质量与完整发行门禁分别记录，不用脚本模型 usage 充当真实读数。

## 任务

- [x] 采集修改前实际请求，并补充能复现旧行为的回归。
- [x] 接入现有目录、内置 Data 完整搜索结果及来源／权限校验。
- [x] 迁移受影响预期和夹具，核对 CI 与打包消费入口。
- [x] 复测首轮预算和完整数据任务，完成相关类型、Lint 和隔离回归。
- [x] 保存原件及边界，同步任务、入口与总表，并保存本轮代码提交。

## 实测与状态

本地实现与专项隔离验收完成，交付在根目录 `dev`，尚未推送或发布。7 文件 450 项最终专项回归全部通过，服务端类型、9 文件 Lint 和服务打包冒烟通过；准确候选与边界见下文。服务／会话仅使用临时数据和回环模型的自有隔离夹具，不操作用户真实账号、应用或数据。

106 份原始请求、流程、失败／复验报告和日志按原字节 gzip 保存，解压一致性与 SHA-256 已核对；索引见[证据说明](evidence/data-discovery-20261208/README.md)和[清单](evidence/data-discovery-20261208/manifest.json)。失败报告保留历史原件，最终终态见 `isolated-final-clean.json.gz` 和 `validation-summary.json.gz`。临时材料保留于 `.aibot-scratch/verify-evidence/data-discovery-20261208/`。

## 实现

- Data 继续连接原内置 MCP 服务；无显式工具选择且目录入口能放进模型工具上限时，首轮只提供现有 `search_tools`、`describe_tool`、`call_tool`，与其他待搜索服务器共用一个目录。工具上限过小时沿用直接提供及裁剪路径，重排后保持名称。
- 仅内置 Data 命中返回完整描述和参数；完整定义替换重复的简短签名，全部命中的扩展内容受现有 40KB describe 预算限制，超出部分可继续 describe。外部 MCP 保留原搜索结果契约。
- 直接和搜索名称共用保留集，并按客户端复用原名称；后加入的同名自定义服务器或列表／目录切换均不能接管已有名称。执行、参数验证、权限名称、授权指纹仍使用原服务器和真实工具名。
- 已配置服务器的预算统计和容量不足提示保留原契约；内置 Data 按需提供不新增每轮技术通知。其他内置工具、显式工具选择及禁用组沿用原路径。
- 目录分配函数迁入已有目录模块，保持调用方导出兼容，未提高文件大小门禁。预检覆盖目录生产入口、API／Pi 消费者及数据完整流程；新会话断言 24 个入口、无直接 Data 定义，并将默认工具定义限制在 21KB 内，原完整固定上下文 12K 粗估上限继续保留。

## 实际请求与取舍

以下是实际 Pi SDK 向自有回环服务派发的请求，按序列化 `messages` 和 `tools` 的 UTF-8 字节总数除以 4、向上取整。没有将脚本模型 usage 当作真实分词或计费。

| 新会话 | 总字节：前 → 后 | 粗估 tokens：前 → 后 | 工具入口：前 → 后 |
| --- | ---: | ---: | ---: |
| 主助手 | 41,535 → 37,155 | 10,384 → 9,289 | 26 → 24 |
| 普通 Bot | 39,829 → 35,449 | 9,958 → 8,863 | 26 → 24 |
| 主助手＋30 技能 | 44,164 → 39,784 | 11,041 → 9,946 | 26 → 24 |

三组均减少 4,380 字节／约 1,095 tokens。系统正文和全部消息的字节数分别保持一致；工具定义主助手 24,920 → 20,540、普通 Bot 24,854 → 20,474 字节，收益来自工具定义替换。原有 21 个非 Data 工具定义逐项完全一致，搜索取得的 5 个 Data 描述及参数与修改前实际请求完全一致。

完整数据流程在同一个临时 checkout 比较干净 RC5 基线及仅叠加本任务代码的实现：导入 3 行 CSV、检查字段、按区域统计、生成柱图、导出 CSV。前后均得到 north=15、south=20、一个 ready 图表及相同 CSV 内容。

| 完整数据流程 | RC5 基线 | 本轮实现 |
| --- | ---: | ---: |
| 模型请求次数 | 6 | 7 |
| 工具调用次数 | 5 | 6（含 1 次搜索） |
| 所有模型请求累计输入字节 | 318,284 | 380,471 |
| 累计输入 tokens 粗估 | 79,571 | 95,118 |
| 最大单次输入字节 | 55,547 | 58,387 |

该首次使用数据工具的脚本多一次模型请求，累计输入增加约 19.5%，最大单次输入约增加 710 tokens。累计输入是多轮求和，不是一个上下文窗口。模型已有本轮所需定义时可复用名称和参数，主流程没有强制再次搜索。以上只证明普通首轮变小和脚本任务结果一致，不能宣称所有任务总输入、真实费用或时延均降低；对真实模型自主发现、真实 token 和时延仍待验收。第 3 步尚未实施。

## 复现与验证边界

准确候选使用临时 detached checkout：干净 `44e164b57873bf0062c1ac8c32a9d081551d8b3e` 加上本任务 9 个源码／测试文件，文件哈希见证据中的 `source-freeze.json.gz`。根目录其他需求的未提交改动没有进入该候选。工作流比较的前后样本使用同一个 checkout，避免路径长度影响字节对照。

```powershell
pnpm exec vitest run server/drivers/chat-mcp-tools.test.ts server/drivers/openai-chat-tools.test.ts server/mcp-directory.test.ts server/context-budget.e2e.test.ts server/data-discovery.e2e.test.ts scripts/release/preflight.test.ts scripts/testing/file-size-ratchet.test.ts --maxWorkers=3
node node_modules/typescript/bin/tsc -p tsconfig.server.json
pnpm exec oxlint --deny-warnings server/drivers/chat-mcp-tools.ts server/mcp-directory.ts server/drivers/chat-mcp-tools.test.ts server/mcp-directory.test.ts server/drivers/openai-chat-tools.test.ts server/context-budget.e2e.test.ts server/data-discovery.e2e.test.ts scripts/release/preflight.mjs scripts/release/preflight.test.ts
pnpm test:packaged-server
```

工作流测试默认覆盖当前目录调用路径；仅在干净 RC5 基线测量时使用 `AI_BOT_DATA_DISCOVERY_BASELINE=1`，由相同测试改用原直接调用，不修改生产实现。`AI_BOT_DATA_DISCOVERY_EVIDENCE` 指定临时证据目录。新会话三组继续使用 `scripts/verify-context-budget.ts` 的默认、`--ordinary` 和 `--max-skills` 参数。

服务／会话验证均启动并关闭自有隔离夹具，临时验证工作树在收尾后移除。专项验证不替代完整 Windows 候选门禁、安装／升级或真实模型验收；本轮未安装、部署、推送或发布。
