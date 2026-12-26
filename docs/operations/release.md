# AI Bot 发布规范

AI Bot 通过 `zhshenry/ai-bot` 发布 Windows x64 安装版，产品标识为 `com.aibot.app`。后续版本只生成 NSIS 安装包，不再生成或发布便携 ZIP。每个完整版本号执行一次构建、草稿验证、完整下载、真实安装及跨版本更新，更新源固定为本产品仓库。

## 客户端更新

正式安装版使用 electron-updater 的 GitHub Releases 提供方。「设置 → 关于 → 更新」的「自动更新」默认开启，缺少新字段的旧偏好沿用开启：启动 30 秒后检查一次，此后每 4 小时检查，发现新版自动下载。关闭后取消当前下载及待安装包，忽略进行中检查的结果并等待其结束，不再后台检查和下载；手动检查仍可下载并确认安装。校验通过后由用户点击「重启并安装」，普通退出、锁屏或空闲不会自行安装。默认只接受正式版；「接收预发布更新」开启后同时接受预发布和正式版，始终禁止降级。

两个开关独立保存到本机 Electron userData 的 update-preferences.json，不属于 Bot 或工作区配置。切换通道时撤销待安装更新、取消进行中的下载并等待旧请求结束；自动更新开启时按新通道检查，关闭时仅保存所选通道。关闭预发布不回退已安装版本，后续由合适的正式版本接续。保存及安装交接期间不允许重复切换；旧桌面桥接没有对应能力时不显示空开关。自动更新开关的实现与发行边界见 [REL002](../requirements/shared/rel002-release-and-issue-workflow/auto-update-toggle-20261204.md)。

客户端同时要求打包环境和随包的 `resources/app-update.yml`，运行时把来源固定为本产品仓库，不继承上游或其他产品的更新源。开发模式及无更新配置的构建明确说明不可自动更新；暂无正式 Release 或更新文件缺失时显示可重试的发布源提示，不冒充已经检查到最新。

普通 `package:win` 和实际发版均只生成 NSIS 安装器。普通打包使用无发布源配置；实际发行应使用 `release:build:win`，让安装版携带本产品更新源。

底层使用包文件 SHA512 校验，发布阶段另验证 GitHub 资产和本地候选的 SHA256。正式跨版本安装仍按下面的独立验收要求执行，不能以夹具测试替代。

用户确认安装后显示 NSIS 默认一键安装进度，完成后自动打开应用；安装调用不启用静默模式，`oneClick: true` 保持不变。此行为随新客户端代码生效，旧客户端发起的首次升级仍沿用旧安装模式。实现与验证边界见 [REL002](../requirements/shared/rel002-release-and-issue-workflow/nsis-install-progress-20261204.md)。

## 授权与版本

日常开发使用 `dev`，生产发布使用 `main`，RC 和正式版都适用。获准发布时，将准确候选整合到 `main` 并验证，在对应 `main` 提交打版本标签。正式候选仍从冻结 RC 准备，仅包含允许的版本差异，再整合到 `main`；若与已经前进的 `main` 产品内容不一致，先处理来源冲突，不能混入后续开发功能。必要的临时候选工作树与准备分支在收尾后清理，本地回到跟踪 `origin/dev` 的 `dev`。

用户说「发布」「发版」时默认发布 `X.Y.Z-rc.N` GitHub Pre-release，N 从 1 起，修正后递增，不覆盖已发布 RC。只有用户明确说「转正式」或要求正式版时，才准备 `X.Y.Z`。默认来源是最新已发布 RC，按版本顺序选择，排除草稿；不是 GitHub releases/latest 接口返回的旧正式版，也不是随后前进的 main。具体实现与待优化项见 [RC 流程记录](../requirements/shared/rel002-release-and-issue-workflow/rc-release-policy-20261204.md)。

用户在聊天中明确要求发版，即已授权本次指定范围和通道的标准发布流程。遵守用户指定的等待条件，满足后直接执行关联补验、必要修复、整合到 `main`、验证、打标签、构建、上传、公开发布和分支同步。无需另开发布 Issue、询问是否沿用聊天授权或请用户再确认 SHA。冻结时在发布记录中写明指令来源、范围、版本、通道和完整候选 SHA。范围内修复改变候选时，更新 SHA 并重新验证。超出原范围或改变指定版本、通道时先确认。

普通功能仍按 [Issue 工作流程](issue-workflow/README.md)执行两关。仅从 Issue 发起的发布仍在独立发布 Issue 核实版本、完整候选 SHA、范围、通道和允许的步骤。合入、CI 绿色或环境变量都不能自行产生发布授权。用户只要求准备、检查或推送代码时不得据此打标签、上传或公开发布。用户说“只推代码，不发版”时也不得改版本。

开始前 fresh read 批准、当前 main、仓库、完整 SHA、未完成反馈与 CI，核实无撤回或版本漂移。产品版本号以 `package.json` 为准；pnpm 锁文件没有根版本字段，以 `pnpm install --frozen-lockfile` 验证依赖锁。保留 Apache-2.0、NOTICE 和第三方许可证。

数据格式有独立的发布基线 `server/data-format-released.json`。先在旧基线上运行 `pnpm exec vitest run server/data-format.test.ts scripts/testing/record-data-format.test.ts` 验证 N-1 兼容性，再准备获批版本并运行 `node scripts/record-data-format.mjs`，将记录与版本改动一起提交。不得通过重写基线或降低格式数字消除兼容性失败；打包和校验产物不更新此记录。

`CHANGELOG.md` 对应 `## [版本] - 日期`，日期在前的发布卡采用“日期 → What's new in 版本 → 一句话摘要 → 可展开条目 → 当前版本标记”，只描述 AI Bot 的实际改动。不要复制上游发布历史冒充本产品发布。

## 发布说明与更新弹窗

每项用户能感知的变化都应能从开发交接追溯到完整说明。发版负责人对照实现、验收和产品状态，人工核实内容真实、没有漏项或夸大。工具只能识别已登记的条目、文件与需求范围，无法从代码推断所有功能。

1. **开发时登记。** 每份 `pnpm release:handoff` 输入必须有 `releaseNotes`。每个独立变化在 `items` 里写一条，`category` 取「新增功能」「体验优化」「问题修复」「重要调整」。`text` 用 3 至 110 个字符说明用户在哪里能做什么，或什么问题得到修复。依赖账号、网络、版本的功能注明条件。原型、尚未开放的功能、仅通过模拟验证的外部能力不能写成已可用。
2. **优先说明影响。** 影响权限默认值、功能退役、数据的变化归入「重要调整」，另填 `impact` 说明用户需要做什么或原有数据如何处理。这类条目自动置前，其他重点标 `highlight: true`。旧 RC6 按顺序最多提取四条，逐项预览这四条，不能靠合并多个功能凑数。新弹窗显示全部重点，可展开其余分类，隐藏空类。纯工程变更用 `{"internalReason":"只调整测试环境，不改变用户操作"}` 替代 `items`。旧交接原件保留，新候选缺字段时重新交接。
3. **冻结前生成。** 核实本机标签与已发布版本一致，完成候选版本号和数据格式准备。运行 `pnpm release:notes --input <清单.json>` 预览。清单包含日期 `date`（YYYY-MM-DD）与 `handoffs`（相对清单的通过回执路径数组，顺序与发行计划相同）。首个 RC 对比上一正式版，后续 RC 对比上一 RC，并用 `previous` 字符串数组概述以前 RC 仍生效的变化。另查自上一正式版的累计文件清单，纯文档收尾导致的需求差异用 `excludedRequirements` 按 REL 编号注明理由。改动源码缺交接、变更需求正文或任务未说明、重复条目、重要影响缺失或旧版重点截断都会阻断。
4. **复核后提交。** 人工核对预览中的需求、范围、回执、用户文案和此前 RC 内容。复核后在原命令加 `--review <预览的 SHA256>`，将生成的 `docs/operations/release-notes.json`、`CHANGELOG.md` 和 `announcements/releases.json` 一起纳入候选。保留审核依据，摘要用于检测变动，不代表审批。候选变化后重新核对。正式化从冻结 RC 继承同一正文。
5. **发布前验收。** `release:run` 在打标签前核对计划回执与清单。预演和发布器检查正文、应用内记录、旧版提取和新版 HTML 展示。公开前用该候选文案实际渲染更新组件，展开并逐项比对类别与文字，再读取 GitHub 草稿核对正文。失败先修正并按候选规则复验。公开后再次核对。真实安装和跨版本升级仍单独验收。

交接中用户可见的示例片段如下。

```json
{
  "releaseNotes": {
    "items": [
      {"category": "问题修复", "text": "修复 TRAE 和 Qoder 签到工具无法加载的问题。", "highlight": true},
      {"category": "重要调整", "text": "签到记录停止写入表格。", "impact": "原有文件继续保留。"}
    ]
  }
}
```

## 构建与四项 Windows 产物

RC 在与最新主干整合后的候选上先运行完整 CI，再按需启动 [Windows 安装验收](../../.github/workflows/ai-bot-acceptance.yml)；正式候选按冻结 RC 的来源准备，不能因此带入后续主干。选择各自准确分支或标签，核对实际 tested SHA。两条流程均在 `windows-2022` 使用 `AI_BOT_VITEST_E2E=all`，完整矩阵八个分片各用两个 worker，包含通用端到端测试；普通 PR／push 不再自动启动安装验收的第二套全量。按 run/attempt 记录 head、base、实际 tested SHA 和通过、失败、跳过的结果。失败时按[行为变更与回归](../standards/README.md#行为变更与回归)核对预期及原基线。

同一候选安装验收时，可以复用本仓库 CI 或 Windows 验收在 push、夜间或手动运行中实际通过的八个 Vitest 分片。核对完整提交 SHA（包含依赖锁、工作流与用例）、每片实际 Windows 镜像版本、架构及 Node 完整版本。八份报告须来自同一 run/attempt，均为 Windows 2022 x64、同一 Node 完整版本，且在三天保留期内；完整矩阵固定 Node 24.22.3。允许 Windows 2022 托管镜像更新号不同，认证 proof 的 `environments` 逐片记录真实环境，`runtime` 汇总全部实际镜像更新号与唯一 Node 版本；仅相同 runner 标签不能代替真实镜像记录。工作流摘要及安装验收的 `context.json` 记录复用来源。候选、Windows 系列、架构或 Node 完整版本变更、分片失败、证据不全或读取失败时，重新运行完整套件。单一镜像自动复用选择仍采用与调用方环境完全匹配的保守条件。候选的文档与验收器后续修改单独记录源码 SHA 和验证器 SHA，不将不同 SHA 的完整结果混为一个。

重跑 CI 前，先按 run／attempt 认证并下载失败 artifact 与完整 job 日志，核对摘要后保留原始字节；仅保存 artifact ID 或旧链接不等于已归档。下载不可得时明确记录缺项，不能编造报告。恢复环境后的新完整八片须来自同一新 attempt，不拼接旧 attempt 的通过分片；重跑通过只证明本轮结果，夹具根因未修复时继续列为维护事项。

发布复盘记录两项数字。第一项是首次在发布候选阶段发现的过时测试预期数。第二项是同一候选在相同环境下重复执行完整回归的次数，复用结果单独列出。

以下命令列出在干净候选工作区执行的完整检查。`pnpm release:preflight` 与 Windows CI 共用守卫、运行器和受影响契约；本地默认比较最近版本标签，可用 `--base <SHA>` 指定基线，`--all` 执行全部关键契约。缺少可靠基线时执行全部关键契约。报告写入 `.aibot-scratch/verify-evidence/release-preflight/report.json`，记录候选 SHA、未提交状态、实际平台和命令；未提交状态不作为冻结候选结果。构建后另执行产物检查 `pnpm release:dry-run`，正式候选加 `--stable`。复用时只省去八个 Vitest 分片。Electron、打包服务、迁移及本次构建的真实安装继续验收。发布阶段还要验证实际下载的安装包和跨版本升级。

```sh
pnpm install --frozen-lockfile
pnpm release:preflight
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm check:contrast
pnpm test
pnpm test:migration
pnpm release:build:win
pnpm release:dry-run
```

一次构建形成：

1. `AI-Bot-<version>-setup.exe`
2. 同名 `.exe.blockmap`
3. `latest.yml`
4. `SHA256SUMS.txt`

`scripts/release/prepare-release.mjs` 校验元数据的版本、安装器名、大小及 SHA512，并记录前三项 SHA256；`scripts/release/release-assets.mjs` 对本地和下载文件执行相同校验。普通 `package:win` 保留无发布源配置；只有 `electron-builder.release.yml` 使用本产品 GitHub 源，打包也使用 `--publish never`。平台构建不上传发布物，不修改正式 latest。

## 草稿、安装与公开发布

RC 和正式候选先按批准推送准确 main/tag，发布时标签 `vX.Y.Z-rc.N` 或 `vX.Y.Z` 与远端 `main` 的准确候选提交一致。正式候选使用冻结 RC 准备的新提交，再整合到 `main`；发布后 `main` 可以继续前进，已发布标签和资产保持不变。在已核实批准的执行环境设置 `AI_BOT_RELEASE_APPROVED_SHA=<本次准确候选 SHA>`；正式版使用其新提交 SHA，不能沿用 RC SHA。脚本只将该变量当防误触守卫，不能当批准来源认证。

```sh
pnpm release:upload --ci-run <完整WindowsCI的runID>
```

Release 以数字 ID 识别草稿。上传只能更新草稿，已正式发布的资产不覆盖、不重新构建同版本。验证下载全部四项，逐项对照 GitHub digest、本地候选 SHA256 和 latest SHA512；网络返回成功不是校验完成。

v0.1.0 已发布的五项资产包含便携 ZIP，按原样保留。复核历史版本时使用该 tag 内的校验脚本；下载验收工作流会 checkout 输入的准确 tag，因此按对应版本的资产约定验证。后续版本使用上述四项约定，发版前需提升版本号。

从 **刚下载的草稿安装器**在一次性 Windows Actions runner 执行。不要在用户的 Windows 账号运行真安装验收，因为 NSIS 会写该账号的安装登记。可用 `.github/workflows/ai-bot-release-verification.yml`，选择准确 tag 和 draft/published；此工作流只下载已构建的字节，不重建、不发布：

```sh
node scripts/release/installed-acceptance.mjs --installer <下载的安装器> --candidate <完整 SHA>
```

脚本只支持 Windows，在独立 HOME、userData、数据目录和安装目录中运行真实安装后的程序，验证页面启动、灵动岛置物架、便利贴读写及重启恢复；报告写入 `release/metadata/installed-acceptance.json`。默认应用数据和正在使用的桌面不作测试目标。UI 证据与报告按当轮总量限制提交，不把安装包当截图附件。

```sh
pnpm release:verify-draft --actions-run <草稿下载和安装runID>
pnpm release:publish
pnpm release:verify --actions-run <公开下载和安装runID>
```

工作流完成后，优先由 `--actions-run` 自动获取对应 run/attempt 的单一证据 artifact，核对真实工作流、tag、tested SHA 和安装包 hash，再保留原始 run 链接。旧版报告字段不足时才按独立核验流程取回 installed-acceptance.json 并放入 release/metadata。正式发布前必须有匹配 candidate、版本及安装器 SHA256 的安装验收。发布后再次从公开 URL 全量下载验证。实际跨版本升级仍须用旧安装版运行内置 updater 下载新版本、重启并读回版本和原数据；不得用开发模式、手工覆盖安装或“已下载更新”冒充自动更新通过。没有旧 AI Bot 正式版时明确记“首次发布，跨版本自动更新未覆盖”，不借用 ONOSAN/上游版本。

上传／发布要求 `--ci-run <runID>`，或重验同一候选发布记录中的 CI。发布器核对准确 SHA、仓库、完整八片、同一 run/attempt、实际运行时与三天内未过期证据。发布记录位于 `.aibot-scratch/verify-evidence/release-progress/<tag>/progress.json`，同时生成 `summary.md`；每次续跑重新读取远端状态，保留失败历史。候选或产物哈希变化拒绝复用，已上传且哈希不同的资产拒绝覆盖。瞬时 TLS／连接故障最多恢复三次，每次先刷新草稿状态；权限、大小和哈希失败直接报错。

下载和安装工作流完成后，可直接消费经过 GitHub 认证的回执，省去本地重复下载安装器和人工复制报告：

```sh
pnpm release:verify-draft --actions-run <草稿下载和安装runID>
pnpm release:publish
pnpm release:verify --actions-run <公开下载和安装runID>
pnpm release:verify --upgrade-run <跨版本升级runID>
```

工作流选择准确候选 tag；发布器自动获取当前 attempt 的 artifact，核对真实下载、四项资产、Release ID、通道及安装包／应用包哈希。回执必须证明 runner 实际下载发行资产；原 ZIP 可按仓库、run、attempt、artifact ID 和 GitHub SHA256 缓存。缓存命中仍重新认证远端身份、运行状态及 ZIP 字节；缺失摘要、缓存损坏、来源或 attempt 改变直接拒绝。单次下载的首字节和停读各限 30 秒，传输故障最多尝试三次，每次重新认证；权限和哈希失败不重试。后续阶段自动重验记录中的回执，草稿证据不能代替公开下载。验收器单独修正时，随明确 run ID 提供 `--verifier-sha <完整SHA>`，同时核对原候选与验收器来源；不能用同名本地 JSON 冒充远端 artifact。旧版本工作流缺少新回执字段时仍按原流程独立核验，不宣称已经接入自动消费。

## 开发交接与自动接续

### 独立交接与复用

发布时可按关联范围合并安排补验，无需单独征求同意。每项需求保留独立清单、回执和遗留项，按下述条件复用相同检查。不得省略必要检查、完整 Windows 回归、安装或升级验收。

Codex、GrokBuild、ZCode 和人工开发使用相同的命令。每份清单只包含一项可独立验收的改动。单份输入沿用下方格式，也可将这些对象组成非空 JSON 数组。运行 `pnpm release:handoff --input <清单.json> --report .aibot-scratch/verify-evidence/<新目录>/batch.json`，数组模式在旁边的 `batch.json.parts/` 逐项保存回执。把输出的 `handoffs` 相对路径按顺序放入同目录的说明清单及发布计划，不要把索引当成回执。

同批自动核对先前成功的命令。跨批可重复传入 `--reuse <原回执.json>`。显式追加的命令和文件保护准备每次执行。工作目录、HEAD、索引、基线、平台、Node、架构、并发、运行参数与工作区输入匹配时，自动检查可复用完整的成功原件。日志损坏时阻断，不转用已复用的二手日志。

修正候选选测范围时保留原基线和回执。仅当修改限于预检的纯数据规则行及其测试、发布说明清单，其他输入与运行环境一致时，允许跨开发提交逐文件补验。重新计算必查集合和依赖，回执的 `changedDependencies` 按测试记录本次发现的变化依赖。只有不受影响的 server、src 自动关联测试可沿用。执行逻辑、版本、依赖或环境改变时重新检查。候选 Windows 证据始终绑定同一 SHA、run 和 attempt。

交接涉及预检脚本时先查所有 Windows 预检引用。推送前必须在候选执行 `pnpm release:quick --input <notes-input.json>`，按候选 Git 树复核引用与交接范围。新增的正则与文件列表规则需匹配已交接的源文件或测试。单独维护规则时将对应测试明确列入交接。复杂表达式仍需按实际差异审查。

仅自动关联的 Vitest 整文件检查允许按文件补验。批量交接先分别计算每份清单的必查项，再按验证输入分组，合并同组文件。可从多份成功回执中逐文件匹配原始结果，只执行缺失和失效的文件。已识别的局部变动按导入依赖和显式影响清单重跑消费者。公共依赖、权限、运行配置或未知源文件变化时回退到完整的本轮检查。开发交接不替代候选全量检查。

开发会话完成独立需求时用 `pnpm release:handoff --snapshot` 留下原件。同一工作区的队列按输入核对既有回执。批量补验按当前平台的历史耗时分配可用并发名额，固定测试端口时只用一个分片。各回执保留原始文件集合、本项覆盖范围、变化路径、受影响文件和日志字节摘要。消费时逐段核对，缺项、重复认领、输入漂移或日志损坏均阻断。回执中的 `avoided.files` 为避免重复执行的文件次数，`timed` 为其中有计时的次数，`testMs` 为可查的原始测试耗时之和。实际提速需另测端到端用时。

同组并发交接先等已有结果，回执仍逐项出具。快照完成文件复制和摘要核对就释放准备名额，工作树保留至本次验证退出。不同任务按下表分别排队。每次申请时按可用逻辑处理器和当前可用内存估算，取两者和上限中最小的整数，每类至少一个。资源下降时不强行中断正在执行的检查。回执的 `checks[].scheduling` 记录实际执行类别和等待名额的毫秒数。

| 类别 | 每个名额的逻辑处理器 | 每个名额的可用内存 | 并发上限 |
| --- | ---: | ---: | ---: |
| 快照准备 | 4 | 0.75 GiB | 4 |
| 轻量检查，如单文件单测、语言检查 | 2 | 1 GiB | 4 |
| 中型检查，如依赖发现、小组回归、串行 Node 测试 | 4 | 3 GiB | 2 |
| 重型检查，如端到端测试、大组回归和构建 | 4 | 4 GiB | 3 |

涉及会话菜单、面板、附件预览、资料库和语言资源时，按明确路径选择对应测试，保留关联发现、语言守卫和关键操作验证。其他未分类源码仍按保守集合检查。历史回执按原选测规则核对。

### 发布前与 CI

推送已审核候选到 main 前，在干净候选上运行 `pnpm release:quick --input <发布说明输入.json>`。它读取实时 origin/main，检查交接覆盖、完整发布说明、公告时间、模型清单、源码守卫和工程检查。缺少远端基线时先获取该提交。开发阶段可省略输入先跑快速检查，`--base <SHA>` 可复现指定比较条件。新 UI 源文件和文件大小检查包含 Git 未忽略的新文件。正常安装依赖配置的 pre-push 钩子也会按 main 推送实际接收的旧 SHA 校验公告。钩子可跳过，需以 CI 和发布入口复核为准。

CI 选中 release-verification 时，快速检查通过后，专项、构建和八片回归按选测结果并行。专项按相同基线执行剩余检查，合并迁移套件中重复的 Node 测试。未选中专项时预检仍执行完整选测。分段结果为 `phase-passed`，不能代替冻结候选的完整预检。推送后本地完整预检可与远端同时进行，打标签前仍要求同次完整 Windows 证明并重新认证交接。

交接报告、预检和发行记录保留阶段毫秒数。预检历次结果见报告同目录 `history/`，失败步骤和原因为排查入口。发行恢复时 `run.json` 的 `rework` 保存被替换的失败或中断阶段，`elapsedMs` 只计该命令流程开始后的实际跨度。并行任务时长不可相加。Windows 分片摘要按提交、运行编号、尝试次数、镜像和 Node 版本记录失败文件、用例名、时长及初步分类。结合已有重试记录和原日志复现，保留未定位的故障，禁止自动放宽时限或把重跑成功视为修复。

开发完成后在根目录 dev 准备 JSON 检查单，用 `pnpm release:handoff --input <checklist.json>` 实际运行检查。所有应用和连接器改动须填写 [connectorImpact](../standards/connectors.md#开发交接)。默认在 scratch 全新目录保留 receipt.json 和日志；显式使用 `--report` 也应选择新目录，原报告与日志不覆盖。

```json
{
  "requirement": "REL002",
  "scope": "本项完成的具体行为",
  "releaseNotes": {"internalReason": "本次只补充预检选测规则和测试。"},
  "files": ["scripts/release/preflight.mjs", "scripts/release/preflight.test.ts"],
  "checks": [["pnpm", "exec", "vitest", "run", "scripts/release/preflight.test.ts"]],
  "remaining": ["完整候选 Windows 与真实发行另验"],
  "blockers": []
}
```

files 列出本项全部改动，包括测试、删除和资源，路径相对项目根目录；checks 是追加检查的参数数组，也可为空。工具按 files 自动发现依赖消费者，并复用预检的关键守卫、新增／修改测试、相关功能契约和必要的 Windows 文件保护准备；未分类源码采用保守集合。关联发现只使用声明文件，不将其他作者未交接的改动冒充本项范围。可用 base 指定依赖比较的基线，默认当前 HEAD。

schema 2 回执记录必测清单、Node／架构／worker 配置、前后原始 SHA256、Git 过滤后的对象、日志和退出结果；消费时重新核对必测命令与实际记录。保留到 docs 下 evidence 子目录时，工具为本次目录生成 `* -text` 字节规则；已有冲突规则拒绝覆盖，应选择新目录。缺少必测项、发现或检查失败、必需测试文件不存在、检查期间文件变化、blockers 非空均不能通过。旧 schema 1 原件保留，但新候选需重新生成交接。交接只证明声明范围；冻结候选仍重新执行统一预检及完整 Windows，遗漏的候选改动、依赖变化、日志篡改和过期文件被拒绝。正常 Git CRLF 过滤不误报。

开发交接使用 `pnpm release:handoff --snapshot --input <清单.json>`。单项和批量默认读取项目 CI 的完整 Windows 八片计划，生成 schema 3。继续接受 `--cloud-regression` 和完整的 `windowsMatrix`。本地保留新增／修改测试、关键契约、Node 检查及追加检查，只将未修改的非关键关联测试交给八片。专项全本地关联检查使用 `--local-regression` 生成 schema 2，不能同时指定云端参数或矩阵。

交接命令在执行前按整批清单去重统计本地必查和追加命令中明确列出的测试文件。统计发生在分流后、结果复用前，不展开目录或通配符。超过 200 个时停止并在终端及失败回执中列出各组数量、当前项的关联发现数量和分流模式。先核对 `requiredChecks` 和追加命令，检查是否误选全本地模式。确认确需执行大范围检查后，使用新的回执路径加 `--allow-large-local`，保留提示并执行全部计划。禁止截断用例或移除必查项。

涉及共享语言资源或需求总表时可追加 `--split-shared`。共享清单按基线分别归集。同基线所有贡献项都选择完整矩阵时才继承该计划，存在未选择的贡献项则共享范围留在本地。缺片或错误配置会阻断。共享清单保留独立回执与 `i18n:check`。

本地命令不推送代码或派发云端任务。正常推送含运行时代码的 `dev` 提交后，[GitHub Actions CI](../../.github/workflows/ci.yml) 运行 Windows 八片。推送前只能报告本地检查结果。发版仍必须通过发布器重新认证准确候选的同一 Windows run／attempt、实际镜像、Node 与架构。开发分支结果不能替代不同 SHA 的候选验证。

手动的 [开发交接工作流](../../.github/workflows/ai-bot-development-handoff.yml)在冻结分支上生成上述范围回执，使用一个 worker、只读仓库权限，不构建或发布。输入准确 base 和唯一 request_id；结果未知先按请求编号查原运行，不重复派发。与完整 Windows 并行后，消费已认证的单一 artifact，再由原发布入口继续。本轮实现、真实结果与遗留见 [REL002](../requirements/shared/rel002-release-and-issue-workflow/handoff-windows-matrix-20261209.md)。

通过 `preflight-vitest.mjs` 启动的交接或预检，每个并发运行用独立回环端口标记保留一个验证服务端口范围，进程结束时释放。显式指定 `AI_BOT_TEST_PORTS` 的专项仍按指定范围运行。隔离服务只在健康响应中的应用和 PID 与启动的子进程一致后继续。

开发交接与发布预检共用[影响范围选测](../../scripts/release/preflight.mjs)。例如共享审批默认值变化时，必跑创建、聊天、签到、邮件、例行任务、文件和恢复场景。关键用例与新增或修改用例合并去重，即便安排了完整 Windows 八片也须在交接时执行。选测表覆盖已知依赖，开发者仍需核对具体变更影响。

预检合并必跑守卫、显式关键契约、新增／修改测试及 Vitest 实际发现的依赖消费者；未分类源码采用完整关键集合，选测失败先阻断。全关键模式仍保留实际变更清单；删除测试不作为不存在的文件执行，消费者及保守检查继续保留。

委派预算命名子集只执行尚未被整文件检查覆盖的文件；整文件覆盖一半时保留另一半。交接允许额外已通过的检查，但当前必测及回执声明的必测项都必须有实际通过记录。根完整矩阵继续包含全部评测测试；独立行为任务只保留类型检查、普通／黄金 CLI 的各一个代表场景和 live 关闭守卫。修改及实际边界见 [重复验证与逐项审查](../requirements/shared/rel002-release-and-issue-workflow/test-dedup-and-case-review-20261209.md)。

取得明确 RC 发布授权后，先完成旧数据格式兼容、版本及更新记录准备，把准确干净候选整合到 main。main 推送启动 CI，记录准确 run ID。准备发行计划，候选／基线使用完整 SHA；交接及模板路径相对计划文件目录，closing.root 为日常 dev 的绝对路径：

```json
{
  "tag": "vX.Y.Z-rc.N",
  "candidate": "完整候选SHA",
  "base": "完整前版SHA",
  "ciRun": 123456,
  "handoffs": ["handoff/receipt.json"],
  "fromVersions": ["前一RC版本号", "正式版本号"],
  "closing": {
    "root": "日常dev的绝对路径",
    "documents": [{
      "path": "docs/requirements/shared/rel002-release-and-issue-workflow/发行记录.md",
      "template": "close/release.md",
      "templateSha256": "模板原始字节的64位SHA256",
      "expectedSha256": null
    }]
  }
}
```

以上是结构示例，执行者必须填入真实版本、SHA、run 及摘要。documents 包含相关需求入口、任务、QA、总表和 REL002 发行记录的最终 Markdown 模板。expectedSha256 是 dev 现有文件的原始摘要，新文件为 null。模板支持 `{{release.tag}}`、`{{release.version}}`、`{{release.candidate}}`、`{{release.releaseUrl}}`、`{{release.ciUrl}}`、`{{release.draftUrl}}`、`{{release.publicUrl}}`、`{{release.upgrades}}`、`{{release.scopes}}`；其他厂商或产品模板原样保留。动态结果在认证验收通过后填入，自身文档 CI 结果由 close.json 保存，不在模板预写。

```sh
pnpm release:run --plan <reviewed-plan.json>
pnpm release:run --plan <reviewed-plan.json> --execute
```

第一条只显示计划。第二条仍要求已有用户发布授权及 `AI_BOT_RELEASE_APPROVED_SHA`，在准确、干净、与 origin/main 一致的 main 临时工作树执行。核对交接与预检，等待并重新认证原完整 Windows，通过后才创建／推送 tag、构建一次、上传草稿，触发并消费真实安装，然后公开 RC。公开安装和各条升级并行，回执依次由原发布器认证，避免并发改写 progress.json。

自动入口为本机预检的子进程固定 `AI_BOT_VITEST_WORKERS=1`，不继承父进程的并行实验设置；预检和交接回执保留实际 Node、架构及并发数。独立双 worker 诊断不改变发布默认，完整 Windows 八片及每片双 worker 的原门禁保持。

上传的 progress.json／summary.md 按资产和尝试次数记录 remote-check、transfer、verify 和 backoff 的状态、起止时间及 durationMs。收尾在 `.aibot-scratch/verify-evidence/release-progress/<tag>/close-timing/` 保存独立进度与摘要，区分远端身份、各分片／安装／升级证据、本地保留、前序 CI、提交、推送及文档 CI 等待。失败与恢复追加记录；父阶段含子阶段，不能把两者耗时相加。未记录细项的历史发布不能据此倒推瓶颈。

收尾的相互独立元数据读取使用异步请求并行，run／artifact 认证及 jobs／artifacts 发现等待同组全部请求结束后才继续或报错；缓存命中仍执行原有的前后身份与字节校验，不复用旧身份响应省略认证。

工作流 request_id 标识独立请求。POST 结果不明先按原身份核对，不重复派发；尚不可见时保留状态，原计划续跑。候选、计划、交接、模板或资产变化拒绝复用。构建结果不明先保留原件并定位，不自动重建同版本。

收尾在一次调用中渲染已核对文档、复用 ZIP 缓存并执行原 `release:close --submit`：校验暂存字节、原子推送 dev／main、等待文档 CI。自动入口把审核过的文档路径及渲染结果摘要交给收尾工具，只提交清单内的文档、本次认证证据和对应的字节保护规则。未暂存的其他设计文档留在原处。源码、无关暂存、影响字节转换的规则或目标文件发生冲突时停止并保留现场。单独调用 `release:close --submit` 未传清单时仍会纳入所有待提交文档，须先核对工作区。原件归档到 dev 的 `.aibot-scratch/archive/<tag>/` 后，只移除 Codex worktrees 下本次独立、干净的 main 工作树及已合入的本地 main，根目录保持 dev。

接续记录与日志在 dev 的 `.aibot-scratch/verify-evidence/release-progress/<tag>/run.json` 及 logs/；原发布器记录独立保存。进程互斥避免重复执行，已成功阶段核对后复用，回执下载失败继续原阶段。记录保存原工作树位置；删除工作树后若回执写入中断，可在 dev 使用原计划继续，只核对已通过收尾与归档字节并完成清理，不重开构建。此入口处理 RC；正式化仍遵循已有冻结 RC 流程。隔离验证入口为 `pnpm test:release-flow`，实际发行与耗时另验，见 [REL002](../requirements/shared/rel002-release-and-issue-workflow/release-readiness-20261208.md)。

### 云端 RC 与下一版并行开发

收到发版请求时，先记录本轮需求范围及用户等待条件。用 `pnpm release:status --scope <scope.json>` 区分待交接和范围外的需求。用户要求等所有会话时，完成条件仍是实际会话均已结束。新增工作单列，不擅自扩大发版范围。把核准清单作为计划的 `releaseScope`，冻结和云端均核对每份交接。

`check` 返回 `next=publish` 时，已授权的日常 RC 直接派发一次发布，完整预检与候选 CI 并行。两者均通过且交接、同次 Windows 八片重新认证后，才能打标、构建一次并验收。首次接入、工具链变化、专项要求或无法确认基线时返回 `next=rehearse`，先执行同一冻结输入的只读演练，保留加密的完整预检、CI 证明和构建原件。检查结果不授予发布权限。

仅同一 RC 可按[云端操作](../requirements/shared/rel002-release-and-issue-workflow/cloud-rc-20261219.md)复用通过认证的演练。发布前重新验证来源、候选和输入、单 worker 全部步骤、运行环境、交接、同次 Windows 证据和四项产物。首次发布遇镜像或运行环境不同，重新预检和构建。原件缺失、摘要变化或来源不明时停止核对。草稿、公开安装及各来源升级仍须实测。正式版仍从已发布 RC 冻结提交另行构建。

公开安装和全部升级路径通过后立即向用户报告版本可用。`publish` 派发后自动启动本地跟踪，云端收尾成功后自动取回原件。中断时使用 `follow --background` 恢复，已确认成功运行编号时也可用 `collect --run <id> --background`。下载失败只续传原运行。仅在原件验证和本地同步都完成后报告归档完成。

在干净的候选 `main` 工作树上执行 `pnpm release:cloud --plan <reviewed-plan.json>`。本地 `dev` 先包含该候选。首次检查核对发布范围、原件、交接及模板，在本机忽略目录固定本次输入。检查通过后，发版会话告知候选 SHA 和“可以继续开发”。从此可在项目根目录 `dev` 修改、提交并正常推送下一版，包括在演练期间。保留发版工作树、计划和冻结输入，后续演练、发布都从同一个候选工作树派发。切勿将下一版合入正在发版的 `main`。候选需要修复时重新冻结、验证和交接。

仅云端 RC 使用独立的收尾工作树。收尾仍认证准确候选、已审文档、原始证据和实际前序 CI。若远端 `dev` 已在候选之上继续开发，先在候选上生成纯文档收尾提交，再将该提交合入最新 `dev`，只允许改动审核清单内的文档并保留原始证据。原子推送时 `main` 只接收发布记录，`dev` 保留下一版提交。两个目标 SHA 不同须分别通过对应分支的文档 CI。禁止强推、回退开发提交或使用下一版的 CI 证明当前候选。

开发分支前进时重新确认其历史和前序 CI。历史分叉、同处文档冲突或证据不符时保留现场，先协调开发会话处理再续接原发布。已公开版本只续办未完成阶段。归档后取回远端记录，保护本地独有提交和未提交改动，再安全同步本地 `dev`。本机直接执行 `release:run`、独立收尾和转正式版仍沿用各自流程。详见[云端操作与恢复](../requirements/shared/rel002-release-and-issue-workflow/cloud-rc-20261219.md)。

## 证据与文档收尾

收尾用标准输入传递以 NUL 分隔的路径，普通文档按相同 Git 转换规则计算对象并重新暂存，原始证据逐字节核对。推送前原子写入 `close.json`。网络瞬断最多尝试三次，推送响应不明时先查询两条远端分支。用原计划恢复时重新核对候选、发行身份、文档摘要和本地提交。两条远端都已指向收尾提交时，只续验该提交的文档 CI，避免重复提交或把开发分支推回候选。认证失败、内容不符或分支分歧均停止。每次修复新的发布故障，都要在隔离测试中保留复现场景和拒绝错误结果的断言。

发布、公开安装及所有必需升级路径通过后，在根目录 `dev` 执行：

```sh
pnpm release:close --tag vX.Y.Z-rc.N --from-version X.Y.Z-rc.M --from-version X.Y.W
```

此步骤只准备证据。默认读取原发布器的 `progress.json`；原记录仍在构建工作树时用 `--progress <原记录路径>` 指定，不手工改写身份。工具重新认证公开 Release、冻结 tag、完整 CI、草稿／公开安装及逐项升级回执，导出到 REL002 的新 evidence 目录并自动增加该目录的 `-text` 规则。大文本压缩保留原始大小和 SHA256。已有目录内容不同直接停止，不覆盖原件。

补齐对应需求、任务、总表后，在已有发布授权及 `AI_BOT_RELEASE_APPROVED_SHA` 匹配准确候选时，执行同一命令加 `--submit`。工具只接受文档范围，先等待 `origin/dev` 和 `origin/main` 的实际前序 CI 通过，再核对工作文件及 Git 暂存对象；证据额外逐字节校验。全部材料一次提交，以原子推送更新 dev／main，等待该提交的文档 CI，确认构建被跳过且没有完整八片。缺少可靠基线时停止交接，CI 自身的保守回退保持。推送／CI 中断后保留提交、缓存和原证据，可用同一命令续接；收尾状态写入忽略目录 `release-progress/<tag>/close.json`，不再为状态回执追加提交。此命令不构建、打标签或发布 Release。

确需取消重复 CI 时只使用以下受保护入口；保留运行必须已经通过、属于同一仓库、工作流和完整 SHA。不同提交可能承担后继基线，工具拒绝取消。

```sh
pnpm release:close --cancel-run <重复runID> --keep-run <同提交已通过runID>
```

草稿读取仅为 `downloaded-installer` job 配置 `contents: write`，顶层保持只读。工作流从自身准确 revision 取得验收脚本，应用源码仍 checkout 输入的 tag；报告分别记录 candidate 与 verifier，验收器修正不需要重建既有安装包。令牌只提供给下载发行文件和验收器的步骤，不传给安装后的应用。修改草稿或正式发布时明确携带 `tag_name`，再按数字 ID 核对实际标签。

## 预发布与转正式

预发布统一使用 RC，例如 `v0.2.2-rc.1 → v0.2.2-rc.2`，GitHub Pre-release 为 true。版本号自动决定通道，不引入 Alpha／Beta 发行序列。仍生成四项资产和 GitHub 默认的 latest.yml；该文件在各 tag 内，不等于正式 latest 指针。更新器兼容 RC 通道的元数据回退，并覆盖 RC 到正式版。以下命令在现有发布授权及候选验收条件满足后默认发布 RC：

```sh
pnpm release:upload --ci-run <完整WindowsCI的runID>
pnpm release:verify-draft --actions-run <草稿下载和安装runID>
pnpm release:publish
pnpm release:verify --actions-run <公开下载和安装runID>
```

「Verify AI Bot release bytes」工作流从准确 tag 自动判定 RC／正式，不再单独输入 prerelease；channel 仍选择 draft 或 published。升级验收接受稳定版或 RC 作为旧版本，并通过旧安装版的真实偏好接口启用预发布。v0.2.1 没有该接口，首次安装包含此能力的版本可使用手动安装或后续正式更新，不能宣称旧版已支持 RC 订阅。

用户明确「转正式」后，先从最新已发布 RC 准备独立候选：

```sh
pnpm release:promote
```

此命令只创建本机工作树，不上传或发布；记录来源 tag、SHA、Release ID 到新工作树的 release/metadata/source-rc.json。移除 package.json 中的 RC 后缀、更新对应 CHANGELOG 标题／日期及数据格式发布版本。已有本轮 RC 应用内记录时，仅同步其版本并递增历史清单更新时间，冻结正文和其余历史保持一致。进入输出的工作树后提交这些变化，推送该准备分支及新正式 tag，再按新候选重新构建、下载和验收，正式发布显式使用：

```sh
pnpm release:upload --stable --ci-run <完整WindowsCI的runID>
pnpm release:verify-draft --actions-run <草稿下载和安装runID>
pnpm release:publish --stable
pnpm release:verify --actions-run <公开下载和安装runID>
```

发布器重读原 RC、最新已发布 RC 和远端 tag，核对 source-rc.json；出现更新 RC、来源漂移或三项版本文件之外的产品改动时停止。正式候选和 RC 的安装包及 app.asar 均不同，必须取得匹配新候选、新安装包哈希的安装验收；不得复用 RC 安装报告，也不得仅修改 RC 的标记或文件名。原 RC tag 和四项资产保持原样。真实的完整回归复用仍遵循前文已有 SHA／环境限制，RC→正式的受限版本差异复用尚未接入流水线。

## 失败与恢复

草稿阶段可用同编号、同字节继续 upload/verify；发布结果未知先按数字 ID 查询，禁止盲目再次发布。安装/校验失败保留候选、报告和草稿，阻止 publish。正式版发现问题发新修复版本，不替换旧资产。发布完成后，反馈单只有在实际修复验收通过、准确版本已发布后，才可设置 `status:resolved` 与唯一 `fixed-in:<version>` 并关闭。

## v0.2.1 整合与升级验收

本轮发布授权来自用户明确要求「把所有新功能合入主分支，并发布 v0.2.1」。整合候选包含本地功能快照、v0.2.0 修正和独立升级验收分支。

已发布后在 release-verification 工作流设置 upgrade=true、from_tag=v0.2.0，并提供刚下载草稿安装器的 installed-acceptance.json 中 installedBundleSha256，验证旧安装版下载、替换安装包、自动重启及原便利贴 ID。默认 upgrade=false 执行完整下载与真实安装验收。

2026-12-03：v0.2.1 已按上述四项资产正式发布，公开下载、真实安装及 v0.2.0 自动更新和原便利贴 ID 持久化通过；见[准确 SHA、run/attempt 与原始报告](../requirements/shared/rel002-release-and-issue-workflow/release-v0.2.1-20261202.md#v021-最终发行结果2026-12-03)。首次升级因验证器清理进程报错失败，修正后以独立 verifier 重跑通过，正式资产未重建。
