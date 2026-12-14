# v0.2.4-rc.4 发行任务与验收 · 2026-12-15

## 目标与授权

用户在本聊天明确要求：等待「UI及设计」「coding agent」「解释暂停团队和共享的用途」当前任务完成后发布 RC4。三项均已完成并重新读取为 idle/completed，原始请求为 2026-12-14 23:55:04 北京时间，最后聊天完成于 2026-12-15 02:06:09，发行执行从 02:07:37 开始；等待与发行阶段分别记录，不因候选修正重置。见[请求及就绪记录](evidence/release-v0.2.4-rc.4-preparation-20261215/ready.json)。本版为 GitHub 预发布，main 承载生产 RC；正式 latest 保持 v0.2.3，旧版及资产保留。

## 本次范围

- REL005：任务在前的 Bot 概览、统一编辑弹窗、固定名录搜索、侧栏保存顺序及应用详情分区。
- REL006：复用已知会话 ID、读取权限与原任务证据分离，Grok／Pi／DSH／Hermes 等原会话接入与控制条件；补齐三条旧用法提示。
- REL018：Bot 私有区域标题、归档隐藏、自动记忆上下文精简；原始记忆和编辑接口保持。
- REL020：WorkBuddy、Qoder CN、TRAE CN 桌面连接、会话及支持的签到入口。
- REL022：明确用户消息内的 WorkBuddy 定时签到安排、生效回执及原 CSV 补写。
- REL002：公告版本条目只读、原帮助／设置／全局更新入口保留；准确候选发行、原始证据及一次收尾。

## 完成条件

- [x] 三个指定聊天完成；保留 1,553 份原输入、三项删除的原 Git 字节、工作与暂存补丁及原始交接。
- [x] 在旧 v0.2.4-rc.3 数据格式基线上运行 N-1 检查：20 通过、2 跳过，0 失败；只更新发布版本，不降低读写格式数字。
- [ ] 冻结准确 main 候选，认证源码交接、单 worker 预检、完整 Windows 八片及所选专项。
- [ ] 只构建一次，四项资产的本地与远端哈希一致；保留原标签和产物身份。
- [ ] 草稿安装、公开下载及 RC3／v0.2.3 实际 updater 安装、自动重启和原数据 ID 保留。
- [ ] 需求、任务、总表和证据一次文档收尾；文档自身 CI 与清理由独立回执核对。

## 原始证据与支持修复

[搜索验收](../rel005-upstream-retirement-and-identity/qa-search-directory-20261214.md)、[概览验收](../rel005-upstream-retirement-and-identity/qa-bot-overview-20261215.md)、[Coding Agent 完成记录](../rel006-native-cli-and-desktop-connections/evidence/session-query-consistency-20261214/result.md)分别保存本地范围、实际通过项及失败历史，不能代替本轮完整 Windows 或安装。概览六轮交接的原回执与相对日志按原字节复制到[保留目录](../rel005-upstream-retirement-and-identity/evidence/bot-overview-20261215/developer-handoffs/handoff-6/receipt.json)，原 scratch 内容也保留。

通信夹具固定端口冲突由原任务改为既有可用端口块，30 项原套件通过，未停止未知进程或放宽断言。发行核对补齐原生 CLI 详情三条旧绑定提示，沿用新只读查询／内部关联能力，不修改角色、权限或调用协议。原始源码、文案和日志的摘要见[准备清单](evidence/release-v0.2.4-rc.4-preparation-20261215/manifest.json)。原失败、取消及过期共享文件回执保持原状态。

## 验证边界与待办

真实账号、原窗口同步、Hermes 实机网关及各版本能力继续按原专项条件独立验收。本次不操作用户的真实聊天、任务、签到或 CSV。RC3 的旧 RC2 首次启动退出仍为独立维护事项，不以重跑通过冒充根因修复。候选阶段过时期望数、完整回归重复次数及实际耗时在本次门禁后记录。

## 当前状态

版本和说明已准备；尚未创建 RC4 标签、构建或发布。准确 SHA、run／attempt、资产及阶段耗时在实测认证后记录。
