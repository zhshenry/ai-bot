# 本机电脑授权启动同步 · 2026-11-29

## 原因与修复

桌面端在子进程 spawn 和电脑驱动变化时发送本机电脑授权。当前后台在注册普通私有消息处理器之前，先等待 `unlockDesktopVault`；这个解锁监听会开始消费父进程消息，但只处理 Vault 密钥，提前到达的电脑授权因此被忽略。此前后台就绪仅重发桌面请求身份，没有重发电脑授权。

修改 `electron/main.mjs` 的 supervisor `onReady`：同步桌面身份后，复用 `grantLocalComputer` 重新发送当前驱动记录。首次启动和后台恢复使用同一回调；子进程身份仍由 `serverSupervisor.isCurrent` 核对。驱动后续变化继续沿用原同步流程，未添加 HTTP 授权或读取连接文件的替代入口。

新增回归直接执行主模块中的实际就绪回调，模拟早期授权未送达正式监听，并确认回调发送最新记录。检查在修改前失败，修改后通过。

## OpenMausBot 对照

本次通过官方 GitHub API 固定 main 到提交 [e1cc6a290d024203be40f41928f5cf1ee3ba83b6](https://github.com/milind-soni/OpenMausBot/commit/e1cc6a290d024203be40f41928f5cf1ee3ba83b6)，提交时间为 2026-11-27 23:23:29 UTC。

- [electron/local-computer-grant.mjs](https://github.com/milind-soni/OpenMausBot/blob/e1cc6a290d024203be40f41928f5cf1ee3ba83b6/electron/local-computer-grant.mjs)：通过 utility process 私有端口发送记录，attach 时发送一次，驱动变化后再次发送，仅当前子进程可接收。
- [electron/main.mjs](https://github.com/milind-soni/OpenMausBot/blob/e1cc6a290d024203be40f41928f5cf1ee3ba83b6/electron/main.mjs#L1158-L1164)：在 spawn 回调发送授权；其就绪回调没有电脑授权重发。
- [server/index.ts](https://github.com/milind-soni/OpenMausBot/blob/e1cc6a290d024203be40f41928f5cf1ee3ba83b6/server/index.ts#L1471-L1489)：普通私有消息处理器同时处理桌面身份和电脑授权。所查文件没有当前项目增加的 `unlockDesktopVault` 提前监听步骤。

因此，本次按当前项目的 Vault 启动顺序补上就绪重发，沿用上游的私有授权边界。没有将我们复现的故障认定为上游当前版本的运行故障。参考源码和提交元数据保存在 `.aibot-scratch/desktop-grant-fix-20261129/upstream/`。

## 隔离验收

结果位于 `.aibot-scratch/desktop-grant-fix-20261129/`：

- `regression-before.log` / `regression-after.log`：新增回归修改前 1 项失败，修改后 1 项通过。
- `focused-node-tests.log`：授权同步、子进程启动和桌面身份检查 19 项通过，1 项按现有条件跳过。
- `server-tests.json`：电脑授权、Vault、路由和启动错误文案 28/28 通过。
- `source-desktop.log` 与 `evidence/source-desktop-receipt.json`：真实 Electron、真实源代码后台和 Pi Agent SDK 的 10 项检查通过，包括 Vault 解锁、就绪授权、直接页面及开发代理身份、preload 合成屏幕预览、匿名写入拒绝、MCP 合成截图及模型取得工具结果。
- `node-tests.log`：扩展范围共 52 项，47 通过、4 失败、1 跳过。失败均为本地环境遗忘／删除及启动目录旧断言；`baseline-existing-failures.log` 使用修改前主模块重现了相同 4 项失败。本次没有修改这些环境管理功能。

原生夹具同步了当前 Vault 握手、就绪后的身份及电脑授权，使用真实 API 选择测试工作目录和本机电脑。临时目录可位于仓库内部；其中无实际控制能力的 MCP 假驱动显式使用 CommonJS，不继承仓库的模块类型。

语法检查与改动文件 oxlint 通过。本次没有改动 TypeScript 或界面样式，没有执行打包、提交或发布。

夹具使用临时 home、profile、数据目录、假 Vault 密钥、本机假模型和合成 PNG；没有读取真实屏幕或控制用户应用。源代码夹具父进程调用生产启动、授权、会话和 preload 辅助模块，主模块就绪回调由回归检查执行；未声称真实已安装应用或真实模型服务验收通过。

## 生效范围

修复在桌面主进程下次启动后生效，单独刷新聊天页面不会重载主进程。当前用户应用未被本次验收重启。
