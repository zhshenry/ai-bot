# REL022 验收与本轮审查记录

[v0.3.0-rc.4](../rel002-release-and-issue-workflow/release-v0.3.0-rc.4-20261222.md#rc-发行结果) 已包含自动签到授权恢复和保存失败后解除聊天等待。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

## 自动签到授权恢复

2026-12-22 · 单项审批。改动前隔离环境复现了保存失败后仍保留确认按钮、卡片显示原始错误。修改后 `server/routine-change.e2e.test.ts` 用模拟 WorkBuddy 在创建时让授权文件不可读、在修改确认前断开连接。两种情况均结束等待，旧确认返回 409，下一条消息可正常收发，无新增或改写任务，无实际领取。`src/components/TriggerCard.test.ts` 核对单一失败提示和应用入口。隔离 Chrome 实际点击确认后可继续输入，可从原卡片打开本机 AI 应用。仅本地验证，未发版，安装升级与真实账号另验。

2026-12-22 · 开发版。新增的两个隔离登录用例在原实现复现了保留桌面连接时签到重连仍沿用旧授权的问题。模拟 WorkBuddy 真正删除连接后还复现了共用任务密钥被清理、恢复请求返回 409 的问题。

修复后 13 个专项测试文件共 659 项通过。隔离服务和模拟 WorkBuddy 的重连用例确认，旧任务被拦截且模型消耗为零，确认后任务 ID、指令、计划、下次时间及旧记录保留，恢复时领取次数为零。另验同账号刷新、不同账号逐项确认、旧密钥缺失、权限变化及过期确认。真实组件在隔离 Chrome 的 1120 × 880 浅色和 375 × 720 深色下验证，稍后处理没有提交，确认仅提交所列任务，按钮无裁切。类型和双语词条检查通过。

未操作用户任务、账号或签到奖励。完整 Windows 回归、安装升级、真实厂商登录与发布另验。

[v0.3.0-rc.2](../rel002-release-and-issue-workflow/release-v0.3.0-rc.2-20261221.md#rc-发行结果) 已包含GitHub 查询恢复及员工助手会话修复。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

## GitHub 查询超时与自动重连

2026-12-21 · Windows 开发环境。以本机模拟 MCP 子进程、HTTP 响应和隔离 Pi 服务验证。修改前新增用例中 7 项失败，包括说明超时后连接被关闭、缺失说明时重复查询未拦截和失效会话无法恢复。修改后使用 Vitest 筛选 GitHub、审批超时和说明完整性用例，5 个文件 20 项通过。模拟 skydive 查询首次返回会话失效，检查重新初始化未携带旧会话、仅一次审批、一次成功查询和一个成功结果。

保留普通执行超时后的停止策略，验证取消、非官方地址、无会话的 404、鉴权、限流、证书错误和写操作均不自动重放。未使用真实 GitHub 凭据，未操作已安装应用，发行候选另验。

## 员工助手会话收发与状态

2026-12-21 · 对照内网 WeClaw Desktop 7.12.42-1230.1、OpenCode 1.3.14、pro 的只读样本。旧测试把空对象当作接口不支持，首发错误可在本地复现。会话在已核实的项目快照缺项时显示空闲，异常或离线仍未知。当前页同目录合并查询。账号 UUID、桌面登记与映射完整时发送不依赖状态接口。旧版缺少这些依据时保留原有校验。排队和空闲均不证明完成。停止只提交一次，通过目标会话的新增中断事件与空闲快照核实，缺少中断证据只报告会话状态。

网关包装与旧数组分别覆盖空历史、分页、精确回复和跨会话拒绝。仅提取文本，保留独立的 Desktop 历史入口。卡片按当前可见对话内的轮次、操作者、Bot 和执行会话匹配首次发送，项目和标题相同不作为依据。发送未开始与结果未知分开，合并展示不增加任务成功证据。沿用宽窄窗原卡片及可关闭详情，保留创建、发送两条操作。

隔离验证采用 Vitest 的 weclaw-* 测试、server/host/application-task、src/lib/application-sessions、activity-runs 和 ApplicationSessions.dom。覆盖真实 Pi 与模拟 MCP 办公服务、回环 HTTP 和 SSE、临时 SQLite 及 DOM。内网真实首发、空闲续发、多个项目、运行中追加排队、停止、实际界面及安装发行仍需独立验证。

2026-12-20 · [v0.2.4-rc.11](../rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) 支持按授权查询 GitHub 本人仓库，调整网页切换确认和代理处理。企业环境另验。

## GitHub 仓库可见范围与浏览器切换

2026-12-20 · 开发环境两组定向测试分别通过 345 项和 212 项，含重复覆盖。隔离 Pi 服务分别验证旧路径调用搜索、显式允许后只查身份并读模拟仓库接口。模拟仓库覆盖跨页重复、私有派生仓库、跨时区查询、账号不符、拒绝与跳转。界面 DOM 测试验证默认不勾选和明确勾选。桌面代理使用本机模拟管道、模拟 PAC 和 CONNECT，验证固定目标 IP、407、绕行和拒绝。初次 DNS 提示影响服务器和云端，限定桌面后原断言通过。

只报告本密钥可见范围。分页没有服务端快照，重复页及扫描上限均标记 partial。未验证用户 PAT、真实企业代理、私有仓库、安装版和完整 Windows 回归。RC10 冻结后开发。

2026-12-18 · [v0.2.4-rc.8](../rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) 远程 MCP 和 GitHub 连接改进了代理选择、网络诊断及结果展示。

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) 本地 Git 回执、WeLink 会话查询、邮件和发送回执改进已随版本交付。GitHub 支持 Windows 系统代理和 PAC，网络恢复后可用已保存的密钥重新检测。真实企业账号与远端操作另验。

## WeLink 邮件卡片

2026-12-16 · [WeLink 邮件原地展开](welink-query-cards-20261216.md#邮件原地展开)，使用虚构邮件和隔离数据目录，未操作真实账号。未发版。

- [服务端 59 项](evidence/welink-mail-inline-20261216/srv2.log)覆盖原会话内补查、游标与正文来源、权限回收、缓存分段和附件字段过滤。[前端 69 项](evidence/welink-mail-inline-20261216/ui2.log)覆盖列表和详情去重、相同主题的不同往来分离、失效预览、字面显示外部内容及审批。类型和双语目录检查通过。
- [隔离 Chrome 记录](evidence/welink-mail-inline-20261216/browser2.log)。[列表](evidence/welink-mail-inline-20261216/list.png)、[折叠](evidence/welink-mail-inline-20261216/collapsed.png)、[正文](evidence/welink-mail-inline-20261216/body.png)、[详情](evidence/welink-mail-inline-20261216/details.png)、[邮件往来](evidence/welink-mail-inline-20261216/exchange.png)、[补查](evidence/welink-mail-inline-20261216/page.png)、[375 中文](evidence/welink-mail-inline-20261216/screen375.png)、[320 英文深色](evidence/welink-mail-inline-20261216/screen320.png)、[808 深色](evidence/welink-mail-inline-20261216/screen808.png)均无页面横向溢出。展开其余主题零次补查，主动补查一次请求。浏览器用模拟接口，独立服务测试走隔离聊天。待内网验证，完整 Windows 八片、安装和升级在发行候选执行。

## WeLink 嵌套卡片和补查

2026-12-16 · [WeLink 白底嵌套结果与补查](welink-query-cards-20261216.md#白底嵌套结果与补查)。仅使用隔离服务与虚构消息，未连接真实 WeLink，未发版。

- [服务端 54 项](evidence/welink-white-20261216/srv3.log)及[前端 67 项](evidence/welink-white-20261216/ui2.log)通过。包含时间范围跨页、身份变化和过期、原记录与后续游标校验、重复消息、查询历史、单会话、邮件和发送回归。前后端 TypeScript、改动范围 Oxlint 和语言检查通过。
- [隔离 Chrome](evidence/welink-white-20261216/browser3.log)验证[首屏](evidence/welink-white-20261216/result.png)、[折叠](evidence/welink-white-20261216/collapsed.png)、[展开详情](evidence/welink-white-20261216/detail.png)、[补查](evidence/welink-white-20261216/supplement.png)、[375 中文](evidence/welink-white-20261216/screen375.png)、[320 英文深色](evidence/welink-white-20261216/screen320.png)和[808 深色](evidence/welink-white-20261216/screen808.png)。首次预览启动超出 20 秒，延长等待后完成。展开其余会话零次补查请求，点击补查一次请求并显示一条新增消息。服务端与浏览器分别验证，未证明真实模型一定持续翻完全部页。
- 发行候选必须执行完整 Windows 八片，未修改的依赖消费者在该矩阵验证。真实内网、安装和升级仍待核验。

## WeLink 企业邮件读取兼容

2026-12-16 · RC6 发布后开发。仅适配现有 WeLink 企业邮件通道，独立 Email 继续管理自己的账号、IMAP 和 SMTP。工具指定 WeLink 时不能自行换邮箱。保留已有读取预算、后台读取限制、写入确认和下载限制。

- 依据用户提供的内网 1.0.16 核查，匹配现有制品哈希。模拟 77 个 displayName 文件夹并兼容 name 和 Name。层级和版本字段在内部解析，Bot 使用受限引用。历史记录未保留原始输出，无法确认特定时刻的告警。
- 列表、文件夹及按需正文读取仅在退出正常、数据结构有效时接受严格的 HTTP 429 内部重试提示。错误、截断、非预期诊断或混合输出继续拒绝。正文内的系统提示按邮件内容看待。写入与下载不使用该豁免。
- 登录恢复沿用账号检查。文件夹与列表仅对明确的短暂连接错误短暂退避后补读一次，和已有续期补读共用一次机会。最终 429 不额外重试。状态工具展示最近实际查询结果，缓存命中不更新状态，超过五分钟标为过期。仅在应用缓存 cache/welink-mail 按连接来源保留最近一条脱敏诊断和上次成功、失败时间。无额外探测，不保存邮件正文、原始诊断或目标地址。
- 首轮回归复现四项失败。修复后在 Windows 下以模拟 CLI、隔离 AI Bot 和本机模拟邮件服务器验证。通用 SMTP 的临时证书依赖 OpenSSL，首轮跳过 12 项，补入测试进程 PATH 后重新运行。Vitest 覆盖 server/native-office/welink-mail 系列、welink-recovery.e2e 和 server/email 下 client、host、service、pagination、sending、signin-disconnect，共 14 文件 151 项通过。类型和定向 lint 通过。实际内网、安装和发行另验。


2026-12-16 · [WeLink 消息发送回执与核对](welink-im-send-20261216.md)通过隔离服务、组件及浏览器验证。真实内网发送与发行未验。

2026-12-16 · [v0.2.4-rc.6](../rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) 已发布 WeLink 多会话、邮件串与正文及员工助手历史、模型和任务改进。真实内网、账号和厂商版本边界仍按专项记录核查。

2026-12-16 RC5 发行补记：通讯卡片、WeClaw 兼容与原生回执、邮件受管存储增量已发布；生产邮件发送、下载和后台读取未开放，内网协议／Chat 身份及真实写入仍待专项核查。 [v0.2.4-rc.5 发行与认证](../rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果)。以下带日期开发状态及原始失败保持历史原样。

## WeLink 邮件工具与存储（2026-12-15）

[邮件专项](welink-mail-20261215.md)对应用户同意的工具、连接器和必要存储，不新增工作台或任务专属授权。七项专用工具与旧 mail 入口共用主服务权限、来源、续期、预算及记录。生产只按已报告制品作有条件人工读取；未知 JSON／表格／stderr 失败，不包装为空邮箱。邮箱、只读、发送和下载的厂商契约尚未完成，生产后台读取和写入保持关闭，见[内网核查](welink-mail-intranet-check-20261215.md)。

隔离覆盖包括退出码零业务错误、正文分段与刷新、游标／版本／跨 Bot 拒绝、单次与累计预算、真正凭据恢复后的单次读取重试、写入前持久化、并发／重启／升级防重复、途中撤权、附件短写／类型／硬链接／目录逃逸、加密备份恢复及未知操作保留。真实 Pi 和 MCP 验证原确认卡包含最终 To／CC／BCC，Full 不跳过，拒绝零提交，同回合重复仅提交一次，撤销应用或专用工具后旧入口不能绕过，定时回合也不能借确认变成人工回合。所有收件人、文件、CLI、模型和 HTTP 均为项目隔离夹具。

打包检查先暴露验证脚本使用 `.mjs` 与实际 `.js` 入口不符，脚本已按真实打包名称修正，产品入口识别没有放宽。初轮夹具漏启用、UID 不符合既有解析契约、定时读取先等待原确认的预期失配以及全部失败原件保留在[尝试目录](evidence/welink-mail-20261215/attempts/)，不以重跑覆盖。

最后复核发现新主服务绕过了原 MCP 路径的单次限额，已在原预算器补上 8,000 字符限制，按完整条目减少预览并保留游标；头部／附件元数据过大时保留正文段并说明省略数量。同一问题涉及的真实 Pi 分页预期已按实际可见范围调整。第一轮标准交接中的 `chat-mcp-tools.ts` 自有行数超限，已提取公共挂载类型并保持原类型导出，未增加白名单；附带三项公共 UI 守卫失败的原回执保留。第二轮因新增测试缺类型标注提前失败，修正后类型／Lint 及 30 项限额与实际 Pi 检查通过。

第三轮 34 文件[准确交接](evidence/welink-mail-20261215/handoff-core-attempt-3/receipt.json)中，类型、Lint、服务构建、独立 MCP 包、脱离仓库的完整服务启动、257 项 CI 契约和文件保护准备通过。38 文件回归为 1,119 通过／1 失败：`room-roots` 的 R8 夹具启动恰逢另一聊天保存 WeLink 扫描／安装功能，`connections.ts` 已导入 `officeRoots`，`cli.ts` 当时尚未导出，发生模块启动错误。其后导出已存在，但 `cli.ts`、`connections.ts`、`shared/native-office.ts` 三份文件相对冻结范围变化，不能将回执标就绪。[原始摘要与变化指纹](evidence/welink-mail-20261215/completion-attempt-3.json)保留这一边界，不称为 1,120 项通过，也不当作准确候选的证明。

其中本批 8 文件 53 项邮件检查与[真实 Pi 权限证明](evidence/welink-mail-20261215/pi-permission-proof-attempt-3.json)全部通过。并行保存后又以当时源码单独重跑这 53 项，[结果仍通过](evidence/welink-mail-20261215/post-parallel-mail-1.json)；这只证明专项功能，不能代替冻结范围交接。此前附加办公兼容 105 项、委派预算命名场景 4 项（69 项未选择）、反馈 Node 41 项及发布 Node 70 项属于第一轮通过记录，不移作最新整合证明。待共享文件写入结束并协调后，使用新目录重新冻结；未知厂商项、完整 Windows、安装与发行继续另验。

用户明确允许向「问题反馈」协调后，对方保存并短暂冻结七份共同文件。[第四轮准确交接](evidence/welink-mail-20261215/handoff-core-attempt-4/receipt.json)及[完成摘要](evidence/welink-mail-20261215/completion-attempt-4.json)确认 34 份范围文件、四份新增依赖指纹保持不变；类型／Lint、构建、独立 MCP、无 node_modules 的完整服务启动、257 项 CI 契约及邮件专项 53 项通过。原 `officeRoots` 启动窗口问题未重现。

本轮整体交接仍失败：38 文件共用集合为 1,085 通过／37 失败，集中在三份 agents 目录／代理测试。当前目录新增 `memory_file`、`memory_offset`、`memory_revision`、`memory_view` 及描述，而固定快照、2% 大小基线和旧 schema 断言尚未对应；这些源文件不在邮件声明范围。[独立范围核对](evidence/welink-mail-20261215/independent-catalog-proof.json)保留准确名称和位置，未更新其基线或跳过断言。不能称为完整共用回归通过。

为完成未执行的检查，另存[补充结果](evidence/welink-mail-20261215/supplemental-checks/result.json)，明确不是通过的交接：CLI 发现／安装 Node 18 项、CLI 选择 2 项、办公兼容 105 项和委派预算命名场景 4 项通过；69 项未选中的场景仍标 skipped。反馈 Node 为 40 通过／1 失败，新反馈 CLI 初始化在旧无 `app` 夹具中调用 `getPath`，位于本批未修改的反馈 IPC。发布 Node 首次因补充脚本缺 `npm_execpath` 为 69 通过／1 环境失败；恢复 pnpm 入口后[同一 70 项通过](evidence/welink-mail-20261215/release-node-env-corrected.log)，原环境失败未覆盖。

公共守卫仍为 98 通过／3 失败／3 todo：附件预览 1,038 行超过原 1,025 上限，资料库直接剪贴板调用触发两项断言。本批 `chat-mcp-tools.ts` 自有超限已修复，第四轮不再列入问题。以上目录、反馈与 UI 阻塞均保留，准确整合交接仍需在对应工作完成后收口；未执行完整 Windows、安装、升级或发行，真实厂商邮箱未知项继续保持关闭。

### 最新源码与重启恢复复验

第四轮之后，其他作者的 Desktop 改动进入主服务；一次[实际邮件对话复验](evidence/welink-mail-20261215/current-host-mail-e2e.json)先因 Node strip-only 不支持构造函数参数属性而启动失败。对应作者已修正两份模块的语法，邮件测试也补齐启动失败时关闭本轮办公夹具；没有改动 Desktop 业务规则。

[第五轮](evidence/welink-mail-20261215/handoff-core-attempt-5/receipt.json)为 52 通过／1 失败，失败是同一测试进程内恢复备份时 Windows 对 `box-uploads` 重命名返回 EPERM；[单项复现](evidence/welink-mail-20261215/backup-rename-recheck-1.json)保留。原备份主契约单项通过，独立最小和完整邮件结构探针也通过，不能据此认定 Windows 占用根因已解决。

产品恢复在重启后执行，专项现改为提交恢复请求后在全新 Node 进程调用实际恢复函数，再核对原记录、受管附件、缓存排除和未知发送不重放。[新进程单项](evidence/welink-mail-20261215/backup-fresh-process-recheck-1.json)和[第六轮 53 项](evidence/welink-mail-20261215/current-source-mail-6.json)通过；未改恢复算法、增加 sleep／重试或放宽断言。两份探针原件为 [最小结构](evidence/welink-mail-20261215/backup-probe-minimal.json)和[完整邮件结构](evidence/welink-mail-20261215/backup-probe-full.json)，只包含隔离数据。

[第六轮准确交接](evidence/welink-mail-20261215/handoff-core-attempt-6/receipt.json)及[摘要](evidence/welink-mail-20261215/completion-attempt-6.json)确认 34 文件和六份依赖指纹稳定。邮件 53 项、类型、Lint、服务构建与独立邮件 MCP 包通过；完整服务包当轮因新增 Desktop `checkin` 字段与旧深比较预期不符而失败，后续必测未执行。对应作者同步预期后的[独立补验](evidence/welink-mail-20261215/supplemental-final/result.json)中，完整服务启动和 259 项 CI 契约通过；源码守卫仍为 98 通过／3 失败／3 todo，具体仍是附件预览 1,038／1,025 行和资料库两项剪贴板断言。

因此保留失败交接，不能将补验拼成通过回执；第四轮记忆目录及反馈失败属于各自历史轮次，准确整合集合仍待统一候选验证。未执行完整 Windows、安装、升级或发行；厂商邮箱身份、读取副作用、发送／附件契约继续按内网清单补证。

## WeClaw 原生协议续接（2026-12-15）

[协议专项](weclaw-protocol-20261215.md)记录内网报告来源、目标分组、200／202 回执、201 创建、目录／登记快照和可信触发来源。最终 35 文件 1,145 项关联测试、43 项历史／SSE／Agent、4 项委派命名场景、41 项反馈 Node、70 项发布 Node、257 项 CI 契约通过；69 项未选命名场景为 skipped。完整类型、全局 Lint、服务构建及独立 MCP 十项通过。23 文件前后指纹全部稳定。

[本轮核心交接](evidence/weclaw-protocol-20261215/handoff-core-attempt-1/receipt.json)前十一项通过，最后公共守卫有三项失败：`AttachmentPreview.tsx` 超出既有行数限额，`LibraryTab.tsx` 绕过复制助手导致两项断言失败；两处均不在本轮修改范围，未修改或放宽守卫，标准交接不标通过。[完成摘要](evidence/weclaw-protocol-20261215/completion.json)及[实际权限证明](evidence/weclaw-protocol-20261215/pi-permission-proof.json)保留真实结果。初轮映射快照失败已补修；新增异步权限夹具的等待／预期失败原件保留，不以重跑覆盖。

Chat 解析使用报告的完整 nullable 结构，隔离验证支持当前 UUID 标题与异步登记；生产 UUID 未核实，因此无身份零探测。真实后台 trigger 与 trace→messageId 未核实，仍明确 unsupported／unverified。没有真实 POST、厂商数据库写入或发版；请转发[UUID 只读核查](weclaw-uuid-check-20261215.md)。

## WeClaw Desktop 兼容修复（2026-12-15）

[专项范围与边界](weclaw-desktop-compatibility-20261215.md)覆盖真实层级／宿主发现、复合映射、精确选择、组路由限制、发送快照和安全错误。93 项初步定向检查、完整类型及服务构建通过；独立 bundle 检查随后发现未确认写入被错误归为 operation_failed，该问题已补修并增加真实 MCP 断言，最终复验见下文。所有账号、库和服务为隔离夹具；不以 Node 测试进程替代厂商实机。初轮网络限制、可变目标和打包失败均保留原件。

最终源码复验：24 文件 1,038 项相关契约通过，另有 43 项历史／SSE／Agent、4 项委派预算命名场景、257 项 CI 契约及 70 项 Node 发布工具检查通过；命名场景未选中的 69 项明确保留为 skipped，不计已验证。类型、范围 Lint、服务构建和[实际独立 bundle 五项](evidence/weclaw-desktop-compatibility-20261215/bundled-final-3.json)通过。新工具没有增加；原 Bot 权限、Full／例行确认及零误发均保留。

[第三次核心交接](evidence/weclaw-desktop-compatibility-20261215/handoff-core-attempt-3/receipt.json)执行完所有检查，9 项通过，最后公共守卫失败：`AttachmentPreview.tsx` 超过既有行数限额，`LibraryTab.tsx` 直接复制导致两项断言失败；与本轮 15 个文件无重合，源码指纹无变化。原 UI 聊天已修复其自有验证脚本，当前全局 Lint 已重验通过；另外两处不是该聊天所有，均未在本轮修改。保存[独立失败证据](evidence/weclaw-desktop-compatibility-20261215/independent-source-guards.json)及[实际复制守卫比对](evidence/weclaw-desktop-compatibility-20261215/independent-clipboard-proof.json)。不将标准交接标通过，也不以范围检查替代公共守卫。

真实厂商版本、创建／分组发送契约、Chat 标题／注册、厂商历史 schema、准确候选 Windows、安装／升级与发行继续待验。开发机未发送真实任务或改动用户数据。请转发[内网核查全文](weclaw-intranet-check-20261215.md)补证。

2026-12-15 发行补记：明确用户消息中的 WorkBuddy 定时签到安排、生效回执和原 CSV 补写已发布；完整候选、安装和双来源升级通过。真实账号下一次定时运行、厂商 P0 与个人数据写入仍独立待验。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-14 员工助手 Desktop 增量仍在开发。依据用户提供的路由线索，隔离验证已覆盖原生网关新建／指定 Agent 续聊、Agent/session 编号分离、未知写入不重发、映射只读 WAL 与旧工具兼容；当前 72 项回归通过，服务端类型和范围 Lint 通过。实际 Pi／MCP 的 Bot 撤权、单工具拒绝、Full 确认后一次发送及定时拒绝零发送另有隔离检查通过。最初红例和旧夹具失配原件一并保留在[进度记录](evidence/weclaw-desktop-20261214/progress.json)。开发机无可核验 Desktop，真实新建响应、Chat 可见列表／标题、厂商 schema、打包及准确范围交接未完成；待另一台电脑按[只读清单](weclaw-desktop-evidence-request-20261214.md)补证。WeLink 文件摘要保持不变，本增量未发布。

2026-12-14 [对话签到](direct-checkin-20261214.md)完成源码与隔离验证。直接用户要求可以补齐模型遗漏的签到参数、更新原签到安排并取得已生效回执。覆盖只提醒、非用户来源、撤销、并发保存、重复领取及原 CSV 保留。开发交接因并行 REL006 界面的原生下拉框触发公共守卫失败，尚未就绪，见 [回执](evidence/direct-checkin-20261214/handoff-verified/receipt.json)。真实账号和发行候选另验。

2026-12-14 发行补记：WorkBuddy Bot 签到授权、业务回执及原主 CSV 补写已随 v0.2.4-rc.3 发布；准确候选 Windows、安装与升级通过，真实账号下一次定时运行及员工助手厂商 P0 仍待核验。 [本次发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果)。带日期的开发状态和失败原件保留。

## WorkBuddy 由 Bot 签到与 CSV 补写

2026-12-13 源码在原计划更新流增加「由 Bot 签到」。用户确认后，运行时核验该例行、账号、Bot 和会话回合，给这一轮提供领取工具。回查证实的领取优先保留。主 CSV 暂时无法写入时，执行记录留有待写状态，程序在下次检查时用当前文件内容补写。

| 验收 | Windows 隔离结果 |
| --- | --- |
| 切换原计划 | 真实 Pi SDK 使用现有任务编号提出变更，确认前保持原授权，确认后定时唤起 Bot。旧固定动作仍可零模型调用执行。 |
| 领取权限 | 不同任务、不同 Bot、账号变更和撤销授权均无法借用领取权限。普通定时回合保持只读。 |
| 领取与记录 | 一次领取，经回查显示奖励 100。CSV 暂不可写时保留待写记录，恢复后更新同一个文件，保留原记录。期间 WorkBuddy 领取请求仍为一次。 |
| CSV 兼容 | 验证五列、中文和带换行备注、现有文件并行编辑、同一天去重以及保留已确认领取。 |

首次回归中的五项失败来自工具目录仍固定旧授权枚举。更新后，正常目录的 31 种配置各减少 33 字节，桥接目录实测字节数相同，两组工具名单一致。三个契约文件的 258 项检查通过。 [首次回归原始日志](evidence/workbuddy-bot-checkin-20261213/handoff/check-8.log)

范围包括原权限与调度契约、授权卡、类型、本地化和服务端打包。检查命令、输出及源码哈希见 [开发交接](evidence/workbuddy-bot-checkin-20261213/handoff-verified/receipt.json)。真实账号、安装和完整候选 Windows 八片留待发行阶段验收。

2026-12-10 WeClaw [续接验收](weclaw-remaining-implementation-20261210.md)：核心兼容 124 项、实际 Pi SDK 权限／Full／定时确认、自有 Windows 进程 7 项及 Electron 独立代理通过。新 checked handoff 的范围、退出结果、前后哈希见[回执](evidence/weclaw-remaining-handoff-20261210-attempt-3/receipt.json)，原两次中断不覆盖。本机无可核验员工助手 Desktop，真实协议／schema、准确候选完整 Windows、安装及发行仍待验；合成库不能算厂商离线能力已完成。旧记录保持原时间与范围。

2026-12-09 WeClaw [剩余优化交接方案](weclaw-remaining-plan-20261209.md)已编写，供其他 Agent 实施；包含版本／协议核验、账号与来源、准确任务状态、SSE、只读离线历史和逐项验收。新增工作全部待执行，本轮仅文档及[引用核对](evidence/weclaw-remaining-plan-20261209/doc-check.json)，没有新增产品运行、真实账号或发行通过项。既有通过与失败记录保持原范围。

2026-12-09 [工具目录与输入预算整合](tool-contracts-20261209.md)：用户确认的八项失败已复现并修复，13个文件316项通过，类型／Lint及服务打包通过。普通／桥接目录快照经语义审阅；Pi工具说明上限保持21000字节，Claude总输入各减少63字节并锁定原总额度。新的交接同时纳入REL021压缩恢复范围，实际状态以专项原始回执为准，旧失败保持。

2026-12-09 WeClaw [服务发现专项](weclaw-discovery-20261209.md)：动态端口及 49 项隔离验证、旧工具清单断言校正和原始失败分别留证。专项交接与此前整体交接分开，真实厂商与安装仍待验，未发布。

入口：[方案](proposal.md)；[任务](tasks.md)；[连接器矩阵](connector-audit.md)。原方案与接入层审查记录保留在第 1 节；新增实施的实际结果见第 4 节和 [实施记录](implementation-20261209.md)。第 2 节是完整验收目标，不能将尚未执行的厂商、恢复或发行用例认作通过。

## 1. 本轮实际范围

- 当前 dev 源码、内置应用目录、普通例行 schema、权限与审批判定、现有回执及导出规则。
- WorkBuddy 现场的诊断沿用已核对事实，不将用户账号、Bot ID、完整聊天或私有 CSV 复制到本需求 evidence。
- 选择现有隔离用例核对方案依赖的权限、确认与回执契约；不创建真实任务、不执行签到、发送、下单、删除或控制原会话。
- 代码与第三方账号审查分开；GitHub／餐饮／出行／Gmail 的实际厂商功能、权限和确认清单仍需受控联调。

本轮现有契约复核共 10 个测试文件、223 项：219 项通过、4 项跳过、0 失败。通过项覆盖 WorkBuddy 权限、WeLink 恢复、WeClaw 受理回执、Gmail 确认、出行确认、通用策略、邮件权限、来源与托管连接计数。这些是当前规则的隔离检查，不是新方案实现后的通过项。4 项邮件回合终止场景因 SMTP 夹具证书不可用而按测试条件跳过，该部分仍待验证，跳过项不计通过。

原始 [Vitest 报告](evidence/contracts.json)、[源码版本与摘要](evidence/source-audit.json)、[本轮检查摘要](evidence/review-checks.json)保留实际结果。没有运行约四万项全量测试、完整 Windows、安装或发布。

文档检查覆盖本需求及登记／关联入口的 55 条本轮相对路径，均可定位；43 个源码／测试文件的摘要与 dev 起点一并留存，审查期间这些文件无改动。相对路径检查不等于远端链接或 Markdown 锚点验收。

## 2. 实施后的验收矩阵

| 场景 | 必须观察到的结果 |
| --- | --- |
| 仅连接 WorkBuddy，创建无授权的每日领取 | 创建时明确缺项，不伪报已具备自动领取能力 |
| 用户确认指定账号／主机的签到授权 | 保存精确范围，原 Bot 任务中可查看、暂停和撤销 |
| 定时执行，无模型／浏览器／桌面控制 | 固定动作查询、领取、回查并投递；模型 Token 实际为 0 |
| 两 Bot、手动与定时同时请求同一周期 | 本机共享锁和账本，最多一次提交，归因唯一 |
| 提交前持久化失败 | 无厂商 POST |
| 提交后断网、退出或收到未知结果 | 恢复只回查，不重发，不转成未领取或奖励 0 |
| 正常凭据刷新 | 身份与范围不变时保持原授权；不把密钥交给模型 |
| 换账号／权限／主机、主动断开或撤权 | 旧授权不再执行，不能由旧回合能力恢复 |
| 取消发生在发送前／后 | 发送前不执行；可能发送后保持结果待确认并回查 |
| 跨平台周期与本地日期不一致 | 使用已核验的平台周期，不硬套零点或把旧次重试当新期 |
| 电脑休眠、任务延迟、当前周期已过期 | 显示计划／实际时间与原因，只按已授权补做规则执行 |
| 定时未执行，随后用户聊天补打成功 | 两个动作与来源分开，原定时不追认为成功 |
| 更新主 CSV 失败 | 领取事实仍保留，报告日志失败，不再次领取 |
| 快照重复导出或同日重跑 | 复用相同产物或明确冲突策略，不能靠提示词阻止后缀 |
| 仅浏览器模式，访问本机文件 | 明确能力／范围不足，不说应用登录失败或承诺下一轮恢复 |
| 文件覆盖／删除／恢复 | 沿用确认、SHA 前提、恢复记录；旧文件不自动清理 |
| WeLink／员工助手后台写入 | 保留逐次确认；等待或拒绝准确显示，不由 Full 绕过 |
| 员工助手只返回受理 | 显示已受理、完成未核验，未知结果不自动再次派任务 |
| Gmail 返回服务端确认 | 沿用一次授权，取消／不支持／伪造重放按拒绝处理 |
| 普通邮箱只有 IMAP，或 SMTP 拒绝部分收件人 | 收信能力与发信／接收结果分开，不宣传全部送达 |
| GitHub 更换 PAT、仓库或工具集 | 按实际资源与操作重新核验能力，不沿用不相符的任务范围 |
| 地图读取与打车／餐饮交易 | 查询与交易各自按契约；下单／支付／履约不相互替代 |
| MCP 工具被放入目录、尚在启动或被策略排除 | 三种原因可区分；缺少证据时保持未知 |
| CodeAI／其他 Agent 断线、错误会话、停止请求 | 保留原会话／项目与原生确认条件，不能伪报完成或替代重发 |
| 备份恢复、旧任务迁移、厂商版本变化 | 不静默扩权，历史与来源可追溯；退化能力明确标示 |
| 多应用任务只有部分成功 | 保留逐项结果，整体不显示全部成功 |

## 3. 检查分层

1. 纯规则与注入式 fixture：能力原因、授权、结果映射和恢复条件。
2. 隔离实际 SDK：从创建确认到真实工具结果的链路，不能只测试模拟固定答复。
3. 独立 UI：中英文、宽窄窗、权限变化和业务结果，沿用现有组件与焦点行为。
4. 打包：代理、schema、旧数据兼容与固定后台动作在无源码环境启动。
5. 受控账号：逐家确认协议版本、scope、收发／交易／任务完成，明确许可的实际操作。
6. 准确候选：项目要求的 checked handoff、完整 Windows 及真实安装／升级；失败保留实际影响，不能把本轮方案复核当作发行就绪。

分期执行受影响集合；只有行为或未决影响需要时扩大回归。未来新增测试要覆盖真实失败边界，不重复每个字段的实现。


## 4. 2026-12-09 实施验收

第 1 节的方案审查原件保留。本轮使用方式、实际范围与限制见 [实施记录](implementation-20261209.md)；原始材料见 [清单](evidence/implementation-20261209/manifest.json)，准确声明文件的最终状态见 [checked handoff](evidence/implementation-handoff-20261209-attempt-4/receipt.json)。

| 检查 | 实际结果 | 边界 |
| --- | --- | --- |
| 授权／执行、撤权、CodeAI 新建、邮件权限与卡片 | 最后一批 215 项通过 | 实际 Pi SDK 连接自有服务，不是真实厂商账号 |
| 工具预算与结果显示 | 64 项通过 | 原 2% 预算不放宽；默认 49,439 字节 |
| 类型拆分后结构与相关行为 | 109 项通过 | 移动后缺失的类型导入已补齐，交接再验最新字节 |
| 确认／撤权、两张应用详情 | 中英文各 1280／430，共 12 组通过 | 全新 Chrome／Playwright，按钮可操作后截图并人工复核 |
| 类型、Lint、语言与前端构建 | 已执行，交接重新核对 | 原构建提示保留，不声称零提示 |
| 打包服务 | 无源码依赖启动、13 个代理、MCP、备份 worker 与信任门禁通过 | 不等于安装／升级和厂商窗口验收 |
| 本机 WeClaw | 当前未发现 3009 监听 | 用独立 HTTP／SQLite 夹具，没有读取真实聊天或执行真实任务 |

各批存在重叠，不能相加。较早的实际失败保留：旧确认通道 410、一次性计划消费／授权冲突、文案预期、工具预算和文件规模。对应修复与后续检查见原始报告。前端已知 /api/phones 的 410 未恢复；CSS highlight、第三方注释和 chunk 大小提示保持。

固定动作执行与程序回执不调用模型；提出方案和后续聊天另计。运行记录保留触发来源和业务结果，未知不重发，已有 CSV 和用户任务未变。真实厂商账号／scope／回执、WorkBuddy 原窗口控制、TRAE／Qoder、三家聚合、迁移向导、快照复用、完整 Windows、安装／升级和发布仍待完成。没有运行约四万项全量测试。

### 最终交接前复核

时间与通知规则已纳入授权签名；普通修改不能暗改固定动作的时间。新增验证了修改先待确认、批准后再签发、序列化键顺序不影响授权，相关 125 项及必要夹具／作用域 38 项分别通过，存在重叠。单独的时间确认闭环 14 项通过。

首轮 [交接原件](evidence/implementation-handoff-20261209/receipt.json)确实失败于类型检查，未进入后续必测项。已修复本轮卡片测试的窄类型及并行表格测试的两处 children 参数写法，保留断言和生产表格行为；修改仅为完成必要验证。时间授权补充和这些结果保存在 [追加原件](evidence/implementation-final-20261209/manifest.json)。下一轮交接仍核对全部声明文件和自动选测，不复用失败状态作通过。


### 语言守卫路径同步与第三次交接

[第二次原件](evidence/implementation-handoff-20261209-attempt-2/receipt.json)中的类型、打包服务、12 组浏览器及 CI 契约通过；源码守卫被 2 项语言检查阻断，后续关联集合尚未执行。原因是原 consequenceLine 搬迁后，原有 11 个待译条目仍记录旧文件路径。

已逐字核对 HEAD 原函数与新模块函数体相同，仅迁移这 11 项的文件路径；没有新增条目或修改守卫逻辑。[一致性证据](evidence/implementation-final-20261209/pending-path-migration.json)与[专项结果](evidence/implementation-final-20261209/rel022-language-paths.json)保留原件。类型、语言和 Lint 在第三轮再核对；前一轮已通过且运行源码未变的打包／浏览器保留为该轮证据，不无条件重复。

第三轮仍执行全部自动必测，最终状态以[回执](evidence/implementation-handoff-20261209-attempt-4/receipt.json)为准；保留所有此前失败记录。自动依赖发现覆盖 2,105 个相关测试文件，数量由当前公共入口和契约依赖决定，不将它描述为日常每次修改都必须手工运行全部测试。

### 并行测试类型与最终交接

[第三次原件](evidence/implementation-handoff-20261209-attempt-3/receipt.json)停在全局类型检查：并行表格测试新增三处把 Element 当 HTMLElement 使用的检查。仅补齐 querySelector 的 HTMLElement 泛型，保留原断言和缩放数值；与前述两处 children 修复一起，均未改变生产表格行为。全局类型恢复通过，表格与语言守卫专项 16 项通过，见[原始结果](evidence/implementation-final-20261209/rel022-final-global-types.json)。

本轮不再调整运行源码。第四次交接重新发现并执行全部必测，同时检查最新类型、语言和 Lint；前次实际通过且对应运行源码未变的打包／浏览器证据保留。准确状态及检查期间哈希稳定性以[最终回执](evidence/implementation-handoff-20261209-attempt-4/receipt.json)为准，不能将准备这份记录视为通过。

### 本轮收尾：交接未就绪

第四轮的类型、语言、Lint、CI 契约、源码守卫及文件保护组件构建已通过；最后关联回归尚未完成时，发现 pi-agent.ts、server/index.ts 和中英文语言文件发生并行变化。已核对目标进程身份并停止本轮测试树，原始回执和日志保留；本轮不把这组中断回归计作通过，也不依据混合候选声明就绪。

停止后重新核对本轮入口，最新核心复验 29 项通过、0 失败、0 跳过，包括实际 Pi SDK 的签到授权／0 模型执行、CodeAI 原生新建和 WeClaw 会话边界。此专项不替代未完成的关联集合。[漂移与停止记录](evidence/implementation-drift-20261209/source-drift.json) · [最新专项原件](evidence/implementation-drift-20261209/closing-focused.json)。

功能源码和可审阅材料已交付；开发交接仍未就绪，需在并行运行时改动统一稳定后对准确范围续验。真实 WeClaw 3009、厂商账号、完整 Windows、安装／升级与发行均未由本轮替代。本轮没有提交、推送、更新安装版或发布。
