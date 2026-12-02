# `.aibot` 默认数据目录验收

日期：2026-11-28。默认数据目录统一为 `%USERPROFILE%\.aibot`（Linux 为 `~/.aibot`）。本次按用户要求移除自动选择 `.onobot`／`.ai-bot` 的行为，以及服务端对 `.opengrokbot` 的自动搬迁。旧目录留在原处，新目录首次使用时是独立工作区。

## 修改范围

- `scripts/start-ai-bot.mjs`、Electron `desktopDataDir()`、服务端 `defaultDataDir()` 使用相同默认值，不根据旧目录是否存在改变选择。
- 显式目录仍按 `AI_BOT_DATA_DIR`、`AI_BOT_DATA_DIR`、`ONOBOT_DATA_DIR` 的顺序生效，供自定义工作区及隔离测试使用；这不属于自动探测旧目录。
- 新建本地环境采用 `.aibot-名称`；对应删除保护识别新前缀，保留既有显式旧目录的检查。
- 文件工具保护 `.aibot` 内部凭据和配置，同时保留旧目录的凭据保护。
- Docker 默认数据路径、安装验收夹具、发布说明模板与当前产品文档同步改用 `.aibot`。桌面 `%APPDATA%\AI Bot` 设置及其既有旧设置兼容不在本次数据目录修改范围内。

未启动、停止或重启用户运行中的应用，未创建真实 `%USERPROFILE%\.aibot`，未迁移或删除真实 `.onobot` 数据。因此当前运行中的进程继续使用原目录；下次正常启动采用新默认值，显式路径配置除外。

## 验证结果

- 5 个测试文件：269 项通过、0 失败、4 项既有跳过。覆盖数据目录及 CLI 入口、配置持久化、文件保护、桌面与 Web 启动脚本的目录传递。
- Electron 目录专项测试：2 项通过。实际执行从 `main.mjs` 提取的目录选择函数，验证无旧目录探测，以及显式路径的优先顺序。
- 服务端 TypeScript 类型检查通过；Electron 主入口、启动脚本、安装验收及发布脚本的语法检查通过；本批修改的 TypeScript 与专项测试 lint 通过。
- 使用 `launchVerificationServer({})` 创建临时 Home、数据与空闲端口，停止其精确子进程后，在同一隔离环境实际启动当前服务端，完成 16 项检查。

隔离服务在旧 `.onobot`、`.ai-bot`、`.openmausbot`、`.opengrokbot` 均存在时，创建 `.aibot` 并实际保存配置；重启读取同一配置。切换到显式测试目录后只写入该目录，`.aibot` 保持原值。四个旧目录的标记内容均保持原样，没有自动导入或搬迁。测试结束关闭自有服务并删除全部夹具数据。

证据目录：`C:\Users\henry\AppData\Local\Temp\ai-bot-data-dir-60dee247dfd34bf8b290a9d04b70e367`。保留 `qa.mjs`、`qa.json`、`server.log`、`tests.json`、`desktop-tests.log` 与桌面通用套件的修改前后日志。

## 既有桌面测试问题

`electron/server-supervisor.node-test.mjs` 有 4 项既有失败：3 项使用当前代码已不接受的 `.openmausbot-work` 删除夹具，1 项通过已变更的源码标记截取启动代码。使用修改前的 `electron/main.mjs` 快照复跑后，失败名称完全一致，见 `baseline-comparison.json`。本次未修改这些通用测试，也未将该套件记录为通过。

未执行安装包制作、用户应用重启或实际数据迁移。之前日志中的 `rail:offer`／`workspaces:look` 窗口调用报错未在本次目录修改中处理。
