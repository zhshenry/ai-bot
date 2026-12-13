# RC3 的 RC2 原安装版启动失败

[原始运行 49148459785/1](https://github.com/zhshenry/ai-bot/actions/runs/49148459785/attempts/1) 的 RC2 → RC3 升级验收在旧版启动时失败：安装器原字节已认证，但启动后的 debug page 在 60 秒内未出现。失败报告中没有 AI Bot 进程，checks 为空；尚未开始从 RC3 下载更新，不能据此宣布 RC3 更新器失败或通过。

原始 artifact ZIP 的 GitHub SHA256、完整 job 日志、失败 JSON 和 runner 中止状态按原字节保留，见 manifest.json。草稿安装、公开安装、v0.2.3 → RC3 的独立通过结果不代替本路径。

已在保留原件后请求仅重跑这条失败 job，使用相同候选及同一批已公开资产，在新的隔离 Windows runner 执行。后续 attempt、真实旧版运行、下载、安装、自动重启和原数据 ID 验收由发布器认证回执另行证明；不重建或覆盖资产。

当前证据不足以确定旧进程退出根因。后续即使通过，也只证明后续 attempt 的结果；启动现场的 stdout/stderr 尚未由原验证器保留，此项作为独立验证工具维护事项继续定位。本次未延长超时、跳过步骤或弱化自动重启／数据断言。
