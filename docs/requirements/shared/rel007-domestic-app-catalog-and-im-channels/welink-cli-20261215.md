# WeLink CLI 定位与安装同步（2026-12-15）

入口：[REL007](proposal.md)；反馈联动：[REL003](../rel003-private-feedback-and-welink-handoff/proposal.md)。

## 来源与交付目标

用户要求同步 [EchoBuddy 今日会话](codex://threads/01a27940-ff80-7d00-8384-a1cbb6151368) 的扫描实现与分析。只含 SKILL.md 的 SkillHub 目录没有可执行文件，不扫描；自定义盘符不能靠逐机追加固定绝对路径解决。关联会话仍在推进安装增量，最终实现与验证分别记载。

AIHUB 的 [welink-install.js](https://github.com/TianLin0509/ai-hub-huawei/blob/8e099ee2383cd28ed4b84420407b84279e712939/core/company-assistant/welink-install.js) 确认内部 npm 源提供独立 exe：元数据 → SHA-512 → gzip/tar 中的程序 → `--version`。不需要预装 Node/npm。该源码证据不证明当前开发机可访问内网，也不证明账号可用。

本次完成条件：应用连接和问题反馈使用同一发现／安装实现；手动选择、路径保存与回退可用；选择和安装不等于登录或消息送达；定向回归、真实隔离 Electron、打包入口和准确范围 checked handoff 分别记录。真实内网、账号及安装版另验，本次不发布。

公司源元数据入口为 `https://cmc.centralrepo.rnd.huawei.com/artifactory/api/npm/product_npm/@welink%2fwelink-cli`；实际包 URL 来自最新版本的 `dist.tarball`，必须同 HTTPS origin、无用户信息且 SHA-512 完整。不会从用户输入地址、SkillHub 描述或任意重定向获取程序，也不修改 PATH／npm 配置。

今日后续的登录分析也已核对：AIHUB 从 CLI stdout 的 Unicode 半块字符还原二维码图片，在 `auth login` 结束后重新读 `auth status`；见 [二维码处理](https://github.com/TianLin0509/ai-hub-huawei/blob/8e099ee2383cd28ed4b84420407b84279e712939/core/company-assistant/welink.js#L331-L408)与[登录状态](https://github.com/TianLin0509/ai-hub-huawei/blob/8e099ee2383cd28ed4b84420407b84279e712939/core/company-assistant/service.js#L3730-L3852)。EchoBuddy 今日实现仍只有安装、发现和发送前检查，扫码入口尚未实现。AI Bot 已有应用卡连接／重新授权、字符二维码、取消与账号复核，本次沿用；反馈入口仍在显式发送前检查登录。图片二维码、浏览器／命令行登录后备不属于 EchoBuddy 今日已完成的同步内容。

## 行为与兼容

| 场景 | 原行为 | 本次预期与检查 |
| --- | --- | --- |
| 自定义 UniAssistant／WeClaw 路径 | 默认路径或 PATH 才能发现 | 读取当前用户／系统安装信息、32 位注册信息、App Paths 和相关进程，检查目录自身与 resources/bundled/opencode |
| 查找优先级 | 两入口不一致 | 手动选择 → 应用资源／vendor／受管工具 → PATH → 系统发现 → 旧默认目录；默认旧安装不能抑制自定义发现 |
| 手动选择 | 连接时可输入，反馈无入口 | 原生文件选择只接受存在的 welink-cli.exe，取消不修改；重启保存，失效保留提示并回退；可恢复自动 |
| 并发与缓存 | 同步文件探测 | 系统查询异步、隐藏窗口、10 秒上限、相同查询合并、10 分钟缓存；重新检测强制刷新，迟到结果不覆盖新选择 |
| 一键安装 | 无入口 | 显式点击后从固定内网 HTTPS 源下载，校验、限制包内容及大小、只写 exe，运行 --version 后登记；失败保留旧选择，不执行 npm 脚本 |
| 既有账号绑定 | 绑定 exe 与账号 | 绑定期间不替换工具；须断开后再选择。发现新的 exe 不切换已有账号或放宽权限 |
| 登录、发送与邮件 | 既有逐次确认与回执 | 路径检查／安装不触发登录、发信或反馈提交；沿用旧授权、未知结果不重放 |

两个入口分别保存其本机选择，应用按当前隔离工作区保存，反馈按原 Electron 用户目录保存。这样不会因反馈页选择改变已连接 Bot 的工具和账号。共享代码和打包清单同时更新；服务打包内联共享实现，Electron 显式携带所需 mjs。

## 执行与实际验收

- [x] 共享发现与路径偏好、两个入口接线。
- [x] 内网固定来源安装、状态与故障提示。
- [x] 定向行为／安全／UI 与 Windows 查询夹具。
- [x] 隔离服务／实际 Electron preload、IPC 与宽窄窗。
- [x] 类型、范围 Lint、构建、语言及打包检查；公共守卫失败独立保留。
- [x] 执行准确范围开发交接、保存 33 文件摘要与未完成项；交接未就绪。

| 实际检查 | 结果与证据 |
| --- | --- |
| 发现、安装、安全与 IPC／打包契约 | [22 项通过](evidence/welink-cli-20261215/node-final.log)，包括真实 PowerShell 的注册表／进程夹具。实际开发机只读发现返回零安装目录，未调用真实 CLI |
| 原连接、偏好与真实组件交互 | [最终 6 文件 74 项通过](evidence/welink-cli-20261215/targeted-final.json)：原生选择只写偏好、取消不写、安装轮询及禁发状态通过；包含原连接、路径偏好、UI 和选测契约 |
| CI 选择／文件传递运行器 | [34 项通过](evidence/welink-cli-20261215/selection-final.json)，共享 CLI 模块同时选择反馈与办公／工具消费者 |
| 默认安装器的真实程序运行 | [Windows 合成 exe 验证](evidence/welink-cli-20261215/installed-fixture.json)：实际执行且只执行 `--version`，校验、提取、登记与重建发现通过。版本 1.0.20 和包 URL 均为夹具，不代表公司源当前版本 |
| 实际隔离 Electron | [报告](evidence/welink-cli-20261215/electron.json)：中英文／深浅主题／1440、390px，两个正式组件共八张截图，选择、取消、错误文件、回退、恢复自动与安装状态通过；原生选择器、下载和办公 API 为夹具 |
| 类型、范围 Lint 与构建 | 最终 UI／server 类型、[范围 Lint](evidence/welink-cli-20261215/lint-final.log)、[最终 UI 构建](evidence/welink-cli-20261215/ui-build-final.log)通过；服务 bundle 在共享冻结前完成 |
| 无 node_modules 的服务包 | [十项检查通过](evidence/welink-cli-20261215/packaged-server.log)：启动、代理路径、MCP、CLI、私有管道、备份、信任边界与编译缓存；使用已有构建，未重建共用 server |
| checked handoff | [schema 2 回执](evidence/welink-cli-20261215/handoff-source/receipt.json)：Node 24.16.0／Windows x64／单 worker，执行期间 33 文件原始摘要未变，22 项 Node 和 259 项 CI 契约通过。随后公共守卫 98 通过、3 失败、3 todo，未执行完全部必测，不是就绪交付 |

交接的独立失败为 `LibraryTab.tsx` 的直接剪贴板调用两项及 `AttachmentPreview.tsx` 1038 行超过 1025 上限一项。这两个文件在开工时已修改，不在本项范围；本轮没有写入它们，也未跳过或放宽守卫。自动发现的 2113 个关联文件及交接中未到达的修改用例不能计作已执行或通过；本项定向结果引用上面的独立最终报告。早期 [182 通过／1 失败的公共检查](evidence/welink-cli-20261215/contracts-first.json)及移植后修正预期前的 [54 通过／2 失败](evidence/welink-cli-20261215/targeted-first.json)保留；两项选测失败已由上述 34 项与标准交接的 CI 契约复验解决。

沙箱首轮阻断 127.0.0.1 后，连接回归在获准的隔离回环环境重跑通过。独立预览先后遇到资源 loader、Electron ESM ready 时序、未使用头像的 Vite glob 和隐藏窗口截图问题，均只修验证夹具；最终使用离屏窗口，未操作用户桌面。图片和测试报告不证明真实 WeLink 登录、内网下载或投递。完整 Windows 候选、安装／升级与发行仍待验。

收尾时共享 `en.json`／`zh.json` 发生后续并行修改，其余 31 个源码文件仍匹配原回执；本次 18 条 WeLink CLI 文案与最终 Electron bundle／来源哈希逐项一致，见 [文案范围核对](evidence/welink-cli-20261215/translation-key-proof.json)。后续整合仍需重新交接，不能用原回执认证当前整份语言文件。

原始修改前文件保存在 `.aibot-scratch/verify-evidence/welink-cli-20261215/before/`，只用于保留本轮之前的并行改动，不作为本项已实现的证据。

复查入口（项目根目录）：`node docs/requirements/shared/rel007-domestic-app-catalog-and-im-channels/prototype/welink-cli-20261215/verify.mjs`；Node 用例为 `node --test electron/welink-cli*.node-test.mjs`。最终范围及状态见 [final-status.json](evidence/welink-cli-20261215/final-status.json)。
