# REL013 验收

2026-12-01，本地功能与定向验收完成，全项目门禁未通过。所有写入仅针对临时夹具，未操作用户正式数据，未提交、推送或发布。

## 当前行为

- 分组菜单不再有共享指示、分组记忆；旧 `/api/section-context` 与 `/api/team-memory` 返回 404。
- 「设置 → Bot 默认与规则 → 账号共享记忆 → 管理」管理一份账号共享事实，使用 `account-memory.json`。来源、版本、冲突、历史、置顶与撤销保留。
- 全局规则每轮加载。Bot 自身角色和私有记忆各自保留，相关共享技能继续按任务使用；分组不参与指示加载、恢复配置或技能筛选。
- 旧 `section-contexts.json` 与 `team-memory.json` 启动时原样复制到 `retired-group-context/`，已有归档不覆盖。原文件保留；团队注册表继续维护分组。历史分组事实不自动合并到账号记忆。
- 旧团队文件中的 brief 不再调用已退役接口；命令提示改用全局或 Bot 自身规则。团队导出不携带旧指示。旧云端搬迁实现只保留旧分组数据，与新账号存储分开，不作隐式迁移。
- `propose_team_memory`、`session_search scope=team` 和旧卡片字段保留为内部协议名称，现有运行时指向账号共享事实；`scope=account` 仍是显式跨 Bot 聊天正文检索，不与共享记忆混用。

## 隔离运行与界面

使用仓库 `launchVerificationServer`、真实 Pi SDK、loopback 脚本模型、临时 Electron 配置与仓库原生 CDP 工具；当前没有 Browser 插件。工具脚本位于 `.aibot-scratch/verify-tools/account-shared-memory-20261201/verify.mjs`。

[实际结果](evidence/rendered.json) 与 [Pi 提示词及工具事件](evidence/pi-evidence.json)：

1. 种入旧版本分组记忆和分组指示后重启，归档原文保持；新的共享记忆为空，旧指示不进入提示词。
2. Writer、Reader 起初位于不同分组。四轮真实回合完成保存、跨组搜索、迁组后读取、修正；工具事件均成功。
3. 私有记忆不出现在 Reader 提示词；迁组不改变共享文件或私有文件。全局规则仍加载。
4. 修正后的聊天回执可撤销并恢复前值；过时 revision 返回 409，置顶成功。第二次重启保留共享事实；旧记忆文件字节不变。
5. 设置界面真实完成新增、编辑、删除。1440px、430px、Daylight 与 Midnight 无页面横向溢出；类型选择器沿用标准浮层。Esc 先关闭选择器，再关闭记忆窗口，保留外层设置。
6. 没有浏览器控制台错误或警告，夹具服务、临时数据及桌面进程均清理。

界面：[设置入口](evidence/settings-zh.png) · [桌面记忆窗口](evidence/memory-1440-daylight.png) · [窄窗浅色](evidence/memory-430-daylight.png) · [窄窗深色](evidence/memory-430-midnight.png) · [团队地图](evidence/groups-zh.png)。

## 回归与工程门禁

- [核心回归](evidence/core-tests.json)：141 项通过，包括存储隔离、旧数据保留、编辑冲突、撤销、恢复配置、旧搬迁兼容、命令导入导出、设置索引和界面输入法。
- [权限回归](evidence/trust-memory-tests.json)：2 项通过，验证非管理员不可撤销、受限 Bot／受限群聊不能发布、管理员管理及提示词撤销。
- [工具响应](evidence/tool-memory-tests.json)：15 项通过；[桥接协议](evidence/bridge-tests.json)：43 项通过。团队生命周期集成 1 项通过，涵盖空组、迁组、重命名、导入、重启、会话保留与损坏注册表。
- 模态层修复后重跑相关组件及命令回归 38 项通过，见 [最终回归](evidence/final-changed-tests.json)。上述批次有重复测试，不相加为总数。
- [中英文目录校验](evidence/locales.log)通过。单独的服务文本核对仍有团队改名与旧例行任务文案断言不一致；本次共享记忆错误文案已经一致。
- 类型检查初轮前端通过；最终并行工作区含引擎清理中的缺失文件、未用变量、ProviderIcons 重复 export，以及 MCP 测试可选 args、AgentTrigger 字段不匹配，完整检查未通过。见 [前端](evidence/types-ui.log)、[服务端](evidence/types-server.log)。
- UI 构建此前通过并用于上述真实验收；最终构建被 `src/components/ProviderIcons.tsx` 的 Unexpected export 阻挡，见 [最终构建](evidence/build-ui.log)。
- [定向 lint](evidence/lint.log)保留 skills-library 中另一处引擎清理留下的空对象展开警告，没有压制规则。完整工具目录回归另有旧触发器字段断言失败；完整信任回归另有 11 项邮件派发相关失败，均保留在原始记录，未计为通过。

[结果汇总](evidence/results.json)。本项没有做外部部署或安装版验收，不代表完整工程已可发布。
