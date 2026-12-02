# 项目目录整理与空间核查（2026-11-29）

本轮按已同意的范围整理仓库目录。开始时在 `main`，HEAD 为
`6ba6a39cb071e6c45639c30aad90999059064dd1`，只有一个工作树。保留了开始前
README、验收索引、反馈验收记录及反馈接收端 README 的未提交修改。

## 目录调整

| 原位置 | 当前位置 |
| --- | --- |
| `AI-BOT.md`、`CLA.md`、`LICENSING.md` | `docs/` 下的同名文件 |
| `deploy/` | `ops/deploy/` |
| `evals/` | `tests/evals/` |
| `tooling/feedback-receiver/` | `scripts/feedback-receiver/` |
| `tooling/` 下的发布与验收脚本 | `scripts/release/` |
| `dist/` | `.aibot-scratch/build/ui/` |
| `dist-server/` | `.aibot-scratch/build/server/` |
| `dist-native/` | `.aibot-scratch/build/native/` |

同步修改了构建、Electron 资源来源、开发启动、npm 打包、Compose 构建上下文、
CI、评测、脚本和文档引用。容器内的 `/app/dist*`、npm 包内的 `dist*` 以及
安装后的 Electron 资源目录仍使用各自的运行时布局。旧标签的发行验收保留
`tooling/publish.mjs` 入口回退，新标签使用 `scripts/release/publish.mjs`。

`dev/`、`public/`、`shared/`、`third_party/`、`skills/` 保留现有位置。
根目录 `build/` 是维护的安装器素材，和新的构建缓存目录用途不同，继续保留。
README、AGENTS、DESIGN 等项目入口，以及 GitHub 社区文件和工具配置保留根目录。

未发现脚本或 CI 引用可选的上游 `.oss-scanner/`；移除了其中的 Docker 配置和
陈旧威胁模型。按要求移除了仅含上游赞助清单地址的 `.well-known/`。两处原文件
均有本轮备份，动态服务端的 `/.well-known/` 路由不受影响。

## 数据保留与空间

迁移前核对了 497 个移动文件的 SHA-256，移动后、修订引用前全部一致。
23 个评测数据 JSON 保持原始内容；另一个 JSON 为更新继承路径的 tsconfig。
历史验收截图、原始执行记录、发行文件及 Git 回退资料未删除。

统计按普通文件的逻辑长度累加，跳过符号链接和目录联接；硬链接可能重复计数，
因此与资源管理器显示的实际分配空间可能不同。整理后测得 5,313,299,209 字节，
约 **4.95 GiB**：

| 项目 | 大小 | 说明 |
| --- | ---: | --- |
| `.aibot-scratch/` | 2,586.78 MiB | 临时构建、验收资料、旧工作树资料、Git 回退备份、发行文件 |
| `node_modules/` | 1,640.42 MiB | 开发依赖，按要求保留 |
| `.git/` | 749.18 MiB | Git 历史与对象包，包括合并同步时补齐的上游对象 |
| 其余内容 | 90.78 MiB | 源码、文档、静态资源、安装器素材与配置 |

前三项约占总量的 98%。本轮主要改变摆放位置，并没有通过搬目录释放空间。
以下是目录调整完成时的分析结论，后续清理见下一节：

| 临时资料 | 大小 | 建议 |
| --- | ---: | --- |
| `main-consolidation-20261129/` | 1,306.38 MiB | 分开保留发行凭据、Git 回退资料，评估旧测试副本 |
| 其中最终发行文件 | 约 601 MiB | 安装包与便携包各剩一份，建议保留或转存长期归档 |
| 其中旧发行工作树资料 | 437.82 MiB | 先提取报告、截图和需要的夹具，再清理可重建副本 |
| `archive/legacy-experiments/` | 558.22 MiB | 历史实验包含浏览器可执行文件和压缩包；按引用与用途拆分 |
| 当前 `build/` 缓存 | 160.24 MiB | 可通过构建恢复；原生工具可能需要重新下载，当前保留 |
| 若干旧 UI 输出和 Vite 缓存 | 至少约 147 MiB | 可作为下一批清理候选，先确认对应实验已结束 |

最后一项包括旧卡片实验的 product-build、fixture-build、Vite 缓存，旧 Bitwarden
移除实验的 Vite 缓存及静态 UI，以及预览清理实验的旧 dist。未将开发依赖列入
本轮删除范围。Git 分支删除后对象包仍可存在；本轮未执行 `git gc`、历史改写或
删除 Git 回退包。

## 已同意的缓存清理

2026-11-29 经同意清理了以下 6 个旧目录，共 **1,578 个文件、154,152,323 字节
（147.01 MiB）**：

- `.aibot-scratch/card-style-adoption-20261128/product-build/`
- `.aibot-scratch/card-style-adoption-20261128/fixture-build/`
- `.aibot-scratch/card-style-adoption-20261128/vite-cache/`
- `.aibot-scratch/remove-bitwarden-20261127/vite-cache/`
- `.aibot-scratch/remove-bitwarden-20261127/static-ui/`
- `.aibot-scratch/preview-cleanup-20261129/dist/`

删除前确认目标及其父目录均无符号链接或目录联接，目标中无硬链接文件；进程
命令行没有引用这三组旧实验目录，维护脚本也未引用这些旧输出。删除后目标均
已不存在。其余临时目录的 **18,930 个文件**及 37 个链接在前后核对中一致，
文件内容参与 SHA-256 汇总；当前构建、发行文件、回退包、截图和原始验收资料
保留。开发依赖与 Git 目录没有清理。

按相同的逻辑文件长度口径，项目从 **4.9497 GiB 降至 4.8062 GiB**。本次只删除
生成物，没有产品代码修改，也没有重新运行应用测试。原始清单、校验与空间
统计位于 `.aibot-scratch/verify-evidence/scratch-cleanup-20261129/`。

上一轮核查的候选如下；浏览器与旧测试资料的后续清理结果见下一节，当前构建继续保留：

| 内容 | 大小 | 后续处理 |
| --- | ---: | --- |
| 历史实验中的浏览器展开文件及下载压缩包 | 428.76 MiB | 可作为下一批缓存清理候选；先保留固定版本、校验和与来源记录 |
| 旧工作树测试资料 | 437.82 MiB | 包含原始验收资料、夹具和链接，应先提取证据再删副本 |
| 当前构建产物 | 160.24 MiB | 可重建，删除后运行或打包前需要重建并可能重新下载原生工具；当前保留 |

浏览器候选位于
`.aibot-scratch/archive/legacy-experiments/upstream-remediation-20261128/dist-native/`
下的 `browser/` 和 `browser-archives/`，不包含修改前的源码备份或输出日志。
当前 Git 对象统计未发现 garbage；本轮未执行 Git 历史清理或对象压缩。

## 旧浏览器及工作树测试副本清理

2026-11-29 经同意清理旧浏览器展开文件、下载包及已注销工作树留下的测试副本。
删除前未发现进程引用这些目录，删除范围仅为此前列明的三处，合计
**908,678,316 字节（866.58 MiB）**。

先提取并逐文件校验了 **2,302 个文件、31,455,072 字节（约 30 MiB）**，保留
全部 697 个原始验收记录、散落的文本报告和图片，以及浏览器原始 manifest、
版本、来源与许可证。两个浏览器下载文件的实测 SHA-256、长度均与原 manifest
一致，校验记录另存。已保存的文件保持原内容，未将原始日志里的旧路径改写。

测试副本中的 36 个链接仅解除引用，没有递归进入链接目标。当前构建的 368 个
文件、发行包和 Git 回退资料在前后内容校验中一致。按要求保留了全部当前构建
产物，没有重新构建或启动应用，也未清理实际开发依赖或 Git 对象。

保留资料与映射位于
`.aibot-scratch/verify-evidence/archive-cache-cleanup-20261129/preserved/`，
其中 `tests/.aibot-scratch/test-temp/openmausbot-verification-evidence/` 保存原始
验收记录；同目录外的 `preserved-files.json` 记录原位置、现位置及 SHA-256。
`browser-versions-and-downloads.json` 保存两个下载包的版本、来源及实测校验和。

删除旧副本后，项目逻辑文件长度统计为 **4.0177 GiB**。统计包括新保留的证据
及本轮清单；`usage-before.json` 是完成证据提取后、删除前的统计，并非净释放
空间的起点。不同轮次之间另有资料整理，以本节实测为准。

| 当前内容 | 大小 | 占用原因 |
| --- | ---: | --- |
| 开发依赖 | 1,640.42 MiB | Electron、图表包、原生库和开发工具链 |
| Git 历史 | 750.72 MiB | 完整历史与上游对象，不随工作树、分支名称的减少而立即消失 |
| 发行包及发行验收 | 603.21 MiB | 已保留的安装包、便携包及对应资料 |
| 归并回退备份 | 265.36 MiB | bundle、补丁及修改前备份 |
| 当前构建产物 | 160.24 MiB | 按明确要求保留，内容校验一致 |
| 其他临时资料、实验和缓存 | 603.29 MiB | 截图、日志、历史实验、隔离预览依赖及其他留存资料 |
| 源码、文档和其他资源 | 90.90 MiB | 当前源码、文档、配置、图标与安装器素材 |

开发依赖中，Electron 包为 361.42 MiB、Mermaid 为 116.62 MiB、Cloudflare
workerd 为 92.46 MiB。`pnpm-workspace.yaml` 同时配置 x64 和 arm64，安装的
DuckDB、CUA、TypeScript 等原生包因此包含两个 CPU 架构。这里只解释组成，
没有判定或删除未使用的依赖。统计不递归目录链接，硬链接仍可能重复计入文件
长度，与物理分配空间不完全相同。

## 继续缩减空间的核查

该轮仅核查、测量；下一节记录随后按批准执行的结果。当前构建、开发依赖、
发行文件和回退内容继续保留。

- 另有 6 处旧实验 UI 输出约 67.6 MiB，位于 card-type-consolidation、
  card-followthrough、card-input-spacing 和 card-reference-preview 的临时目录；
  不包括当前 `.aibot-scratch/build/`。
- compat-residue 的两份旧 smoke 服务端副本约 76.4 MiB，desktop-grant 的旧
  Electron 调试夹具约 58.7 MiB。清理前需要检查活动进程，保留其日志、截图和
  测试结果。card-followthrough/tmp 下的约 8.3 MiB 为验收日志，未计作垃圾。
- 两份 root-working 补丁各为 43.23 MiB，SHA-256 完全相同。内存试压表明，
  分别保存 gzip 压缩版约为每份 14.64 MiB，保留两份可省约 57.20 MiB；压缩后
  应验证解压内容、同步原路径引用。没有改变现有备份格式。
- 6 个 Git pack 中有 88,815 个重复对象、88,986 份额外副本。根据对象偏移区间
  计算，重复存储约为 173.37 至 194.70 MiB。仓库保留了部分克隆配置，3 个 pack
  带有 `.promisor` 标记；[Git 官方文档](https://git-scm.com/docs/git-repack)
  说明这类包会单独重打包，因此该数字不能直接当作常规压缩的可回收量。需要先
  校验本地完整性，再评估对象包整合；本次没有执行 repack、gc 或删除对象。

前三项候选合计约 260 MiB，提取证据后净收益可能略少。Git 的可能收益另计。
明细与内存压缩结果在
`.aibot-scratch/verify-evidence/archive-cache-cleanup-20261129/further-reduction.json`。

## 批准后的输出、补丁及 Git 整理

2026-11-29 按批准执行，结果如下：

| 操作 | 实际结果 |
| --- | --- |
| 清理旧 UI、服务端测试及桌面调试副本 | 删除 10 个目录、202.72 MiB 旧输出；先保留 162 个文件、3.34 MiB 日志、截图和记录 |
| 压缩回退补丁 | 两份分别保存为同名 `.patch.gz`，各 14.64 MiB，减少 57.20 MiB；解压 SHA-256 与原件一致 |
| 整理 Git 对象包 | Git 目录从 750.75 MiB 降至 564.64 MiB，减少 186.12 MiB；6 个 pack 变为 2 个 |

删除前检查活动进程，未发现引用目标。当前 `.aibot-scratch/build/` 的 368 个
文件前后内容一致；开发依赖、发行文件、回退 bundle 和已有验收资料未清理。
`card-followthrough/tmp` 中的约 8.3 MiB 验收日志继续保留。

补丁原字节内容未丢失，两份压缩件均保留。原路径与现路径、原 SHA-256 及压缩件
SHA-256 映射位于 `main-consolidation-20261129/patch-compression.json`；同目录
`PATCH-BACKUPS.md` 说明格式变化。历史日志和已完成实验脚本保留执行时的原文。

Git 整理前，逐文件复制对象库到临时回退目录，并验证覆盖全部 167,547 个对象。
使用 `git repack -a -d --keep-unreachable --no-write-bitmap-index`，未改部分克隆
配置、未过期 reflog、未执行 prune、未改写提交历史或访问远端。
整理后再次确认：

- 167,547 个原对象全部存在，包括不可达对象；
- 现有引用全部保留，包括 main、远端跟踪、发行标签及 Codex 回退引用；
- HEAD 保持 `6ba6a39cb071e6c45639c30aad90999059064dd1`，分支保持 main；
- 8,143 个工作文件的内容及链接快照一致，未提交修改保留；
- 整理前后 `git fsck --full --strict` 均返回 0；日志中的 dangling 提示为保留的不可达对象；
- 全部通过后，才删除本轮临时对象库回退副本。

以上操作在扣除提取的资料后减少约 442.70 MiB，未扣除新增核查清单。最终项目
逻辑文件长度为 **3.6347 GiB**，比上一轮 4.0177 GiB 的统计减少约 392.18 MiB。
期间另有 `openmausbot-aibot-full-audit-20261129` 新增约 44.62 MiB 审计输出，
以及本轮清单和校验记录，均保留，没有将它们再次作为垃圾删除。

本轮原始结果位于 `.aibot-scratch/verify-evidence/final-space-cleanup-20261129/`，
其中 `files-result.json`、`patch-compression.json`、`git-before.json`、
`git-after.json` 和 `summary.json` 分别记录文件清理、压缩、对象库验证和统计。
只做了缓存、备份格式和本地 Git 存储整理，没有修改产品代码、重新构建、提交、
推送或发布安装包。

## 剩余资料的试压缩

该轮只在内存中试压缩；后续按批准实施的结果见下一节。当前构建和开发依赖
继续保留。
166 个大于 100,000 字节的日志、JSON 清单及历史源码快照合计 **179.88 MiB**，
gzip level 6 后为 **39.53 MiB**，可减少约 **140.35 MiB**。每个文件均试解压
并确认原字节内容一致，保存了 SHA-256，未将试压结果替换原件。

收益主要来自全量核查清单约 40.54 MiB、旧验收记录约 28.15 MiB，以及归档
源码快照约 19.29 MiB。真正归档前需确认资料已结束写入，维护路径映射和引用。
截图原件不属于这一批文本压缩范围。

另发现 card-style-adoption 验收 profile 中五个可重建浏览器缓存目录，合计
约 **74.64 MiB**：`Cache`、`Code Cache`、`DawnGraphiteCache`、
`DawnWebGPUCache`、`GPUCache`。它们与截图、报告和 profile 的其余状态分开；
本次未删除，清理前仍需确认没有进程使用该旧 profile。

两项候选合计约 215 MiB，实施后预计项目可至约 3.4 GiB。对安装包、便携 ZIP、
Git 回退 bundle 各取三个 4 MiB 区段进行 gzip 试压，抽样收益约为 0.22%、
1.18%、0.05%，不构成完整文件压缩率保证。它们未被重新打包或修改。

还确认两份压缩补丁字节完全一致，重复量为 14.64 MiB；现有两个回退名称继续
保留，没有自动去重。详细文件、试压结果、缓存清单及重复文件信息位于
`.aibot-scratch/verify-evidence/final-space-cleanup-20261129/compression-assessment.json`。

## 文本归档及旧浏览器缓存清理结果

2026-11-29 按批准实施：

- 166 份已完成记录由 179.88 MiB 无损压缩为 39.53 MiB，减少 140.35 MiB；
- 清理旧验收 profile 的五个缓存目录，减少 74.64 MiB；
- 两项合计减少约 214.98 MiB，新增清单等元数据另计。

实施前比对了全部原文件 SHA-256，内容与试压时一致；未发现进程引用这些目录。
全部压缩件先写入并验证解压结果，再移除原件。原始字节内容、修改时间与路径
映射保存于 `.aibot-scratch/archive/compressed-records-20261129/manifest.json`，
归档说明见同目录 `README.md`。已更新 1 处现行 Markdown 链接；原始日志与
历史脚本中的记录没有改写，需要重跑时可按原名恢复所需资料。

从项目根目录验证全部压缩件：

```powershell
node .aibot-scratch/verify-tools/evidence-compression-20261129/records.mjs verify
```

`read <原路径>` 可直接读取，`restore <原路径>` 可按原名恢复，`restore --all`
可恢复全部原件。恢复工具已在隔离目录验证：内容一致，遇到现有不同内容时拒绝
覆盖。恢复会重新增加原件占用，压缩件仍保留。

五个缓存目录仅为旧 profile 的 `Cache`、`Code Cache`、`DawnGraphiteCache`、
`DawnWebGPUCache`、`GPUCache`。截图、报告及其余 profile 状态保留；当前构建
368 个文件、发行包和回退备份在前后校验中一致。开发依赖没有清理或压缩。

最终实测逻辑文件长度约 **3.5288 GiB**。与上一轮统计相比减少约 108.51 MiB；
同期其他文件变化与新增归档清单合计抵消约 106.47 MiB，因此总量没有到试算的
约 3.4 GiB。这些其他工作产生的文件未纳入本轮删除范围。

清单、保护校验、恢复测试和空间统计位于
`.aibot-scratch/verify-evidence/evidence-compression-20261129/`。本轮没有修改产品
代码、重新构建、操作真实用户数据、提交、推送或发布。

## 验证

- 前端、服务端、评测类型检查通过，前端和服务端从新目录重新构建成功。
- CLI 的源码、工作区构建、npm 包布局共 3 项检查通过。
- 临时夹具验证清理脚本只删除构建输出、保留验收资料，并拒绝目录联接重定向。
- npm 暂存读取新输出，仍生成正确的包内 CLI、页面、技能和服务端目录。
- 工作流 YAML 可解析，迁移后 Compose 的构建上下文正确指向仓库。
- 独立服务返回主页面、侧栏页面及其引用资源，13 次 HTTP 请求均成功。
- 最新服务端产物通过无 node_modules 的独立启动、13 个代理入口、MCP、CLI、
  加密备份、信任边界及桌面入口重复启动检查。
- 抽查 185 条文档相对链接，没有新增失效项；7 条原有失效链接记录在原始结果中。

回归结果没有全绿，具体边界如下：

| 检查 | 结果 | 对照 |
| --- | --- | --- |
| 路径与打包相关 Vitest（8 个文件） | 239 通过、8 失败、5 跳过 | 与移动前的失败用例一致；Caddy 报错中的文件路径随迁移改变 |
| CLI 布局 | 3 通过 | 覆盖源码、仓库构建、npm 包 |
| Node 发布、反馈与原生资源检查 | 25 通过、1 失败 | 移动前后均为 Windows 创建文件符号链接的 EPERM |
| 补充运行时与容器配置回归 | 87 通过、6 失败、5 跳过 | 3 个 Docker 失败与上述基线重复；另 3 个来自未改动的旧名称／sentinel 用例 |
| 行为评测 | 91 通过、9 失败 | 原始评测文件在旧目录布局中复核，同为 91／9，失败名称一致 |

行为评测的对照使用迁移前保存的完整 `evals/` 文件及原目录布局，与迁移后的
评测共用当前服务端源码、隔离数据和模拟模型；未创建 Git 工作树。9 个失败为
6 个 tier-1 场景、golden handoff、Local VM 技能热加载和 skill bench 的任务
等待失败。其中一个超时的错误措辞存在差异，失败用例没有变化。这不是完整旧版
应用的重新验收。现有失败未通过跳过、放宽断言或修改业务行为处理。

容器仅检查了配置与源路径，未实际构建或部署镜像。Podman Containerfile 中仍有
迁移前就存在的 `cloudflare/control-plane/package.json` 引用，属于后续需要处理
的部署问题。未执行完整 Electron 安装器打包或 GitHub Actions。

未发布安装包，未提交或推送本轮修改，未操作用户正在使用的应用与数据目录。

原始测试与统计结果位于 `.aibot-scratch/verify-evidence/project-layout-20261129/`；
移动清单、原文件和预存修改备份位于 `.aibot-scratch/archive/project-layout-20261129/`。
