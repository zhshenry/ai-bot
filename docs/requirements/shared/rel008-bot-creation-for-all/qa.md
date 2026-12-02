# REL008 · 创建普通 Bot 验收

2026-12-01，Windows 本地工作区。仅操作由测试程序启动的临时服务、模拟模型和独立数据目录；没有操作正式应用数据，也未提交、推送或发布。

## 实现范围

普通 Bot 的工具目录开放 `create_bot`，不提供复制其他 Bot 完整设定的参数。服务端复用原创建验证、默认模型／权限、连接继承、保存、回执和撤销，通过服务端签发的 `creationOnly` 请求标记限定为当前分组的一个普通 Bot。通用团队设置与删除仍验证总 BOT 权限，客户端不能伪造该标记来执行管理操作。

## 实际结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 新增单元场景 | 9 项通过：创建与默认权限、待确认、拒绝越权、隐藏创建者、过期租约、撤销、工作区上限及复制边界 | [前后对比](evidence/baseline-comparison.json)、[单元结果](evidence/unit-tests.json) |
| 工具协议与构建产物 | 55 项通过，包括普通 Bot 可见创建工具、总 BOT 工具边界、参数裁剪、源码／打包工具目录一致及字节预算 | [工具协议结果](evidence/catalog-tests.json) |
| Pi 主流程真实调用 | 普通 Bot 经注入的 MCP 工具创建成功；使用工作区默认模型、Ask 权限与已有连接继承，创建者原本为 Full，双方均未获得总 BOT 身份或管理分组 | [端到端结果](evidence/pi-e2e-tests.json)、[隔离服务日志](evidence/pi-server.log) |
| 实际权限与数量 | 修改其他 Bot、通用团队设置、删除其他 Bot、身份冒用、复制设定均被拒绝；伪造内部标记被严格请求校验拒绝；同名、无效模型、每轮第 5 个创建和失效租约被拒绝 | [端到端结果](evidence/pi-e2e-tests.json) |
| 保存、重启与撤销 | 同一临时数据目录重启服务，创建数据及默认权限保留；旧调用令牌失效，原创建回执仍可撤销；总 BOT 的实际创建工具调用也成功 | [端到端结果](evidence/pi-e2e-tests.json)、[两次启动日志](evidence/pi-server.log) |
| 类型与 Lint | 前端／共享类型、服务端类型通过；11 个变动 TS 文件 Lint 无诊断 | [检查结果](evidence/checks.json)、[Lint](evidence/lint.json) |
| 本次变更差异 | 14 个已有文件与任务开始前的快照对比，没有新增空白错误；相对 HEAD 的 `server/index.ts:2540` 原有行尾空格未改动 | [差异校验](evidence/scoped-diff-check.json) |

## 原有失败与验证限制

改动前选定的 6 个单元测试文件共 217 项：208 通过、9 失败。改动后同组共 226 项：217 通过、9 失败。失败名称完全相同，均来自 `server/team-setup-requests.test.ts`，没有调整这些旧断言或扩大修复范围。[原始基线](evidence/baseline-tests.json)、[逐项对比](evidence/baseline-comparison.json)。

另外运行的 `server/create-bot-model.e2e.test.ts` 和 `server/team-setup.e2e.test.ts` 均停在等待旧 fake-Claude 配置文件的步骤，尚未发出创建请求。它们直接从旧 CLI 转储中读取 MCP 配置，与当前 Pi 主流程夹具不匹配，本次没有修改这两个旧测试。首次运行的原始报告包含当时尚未适配 Pi 的新增用例；新增用例最终结果以单独的 `pi-e2e-tests.json` 为准。[首次报告](evidence/legacy-attempt.json)。

工具快照按当前工作区的实际工具目录更新，其中保留了工作区原有的图片服务工具变更；本次没有改动该图片工具实现。没有执行真实模型账号调用或发布版本。
