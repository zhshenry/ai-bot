# REL021 Pi压缩恢复 · 最终本地状态

本地实现与专项验证完成，开发交接未就绪，未更新安装版或发布。记录于2026-12-09。本文件在交接失败后补记，原始回执、清单和日志保持不变；最终源码与文档哈希见[final-hashes.json](final-hashes.json)。

| 检查 | 实际结果 |
| --- | --- |
| 本项去重专项／完整隔离服务 | 474项通过，1项原有跳过；真实Pi SDK验证片段恢复、主管暂停及预算变更、无重复原工具、用量及应用／保存记录，见[验收原件](qa.md) |
| 实际App隔离窗口 | 1280×900中文浅色、390×844中文浅色及英文深色通过；真实段数可见、无误报首响应提示、窄窗无横向溢出；本机Playwright独立profile，见[截图与检查](qa.md#实窗发现与复核) |
| 类型／Lint／语言／CI／源码守卫／文件保护准备 | 第二次交接前6项检查通过；源码守卫101项通过、3项既有todo |
| 完整构建／服务打包及冒烟 | 最终代码通过；首次fetch失败及同一旧构建复核原件保留 |
| 交接关联回归 | 36文件：1214项通过、8项失败，见[原日志](../compaction-recovery-handoff-20261209-attempt-2/check-7.log) |
| 中断后独立补验 | 委派预算4项通过、69项按命名选测跳过；反馈接口41项通过；发行工具69项通过，见[补验目录](../compaction-recovery-handoff-20261209-attempt-2/remaining-checks/summary.json)与[发行工具最终复核](../compaction-recovery-handoff-20261209-attempt-2/remaining-checks/release-tools-retry.json) |

8项关联失败均位于本次未修改的工具目录契约：

- `server/context-budget.e2e.test.ts` 三种新会话场景：工具说明21075／21009字节，超出原21000字节上限。
- `server/drivers/agents-bridge-wire.test.ts` 两项：完整桥接工具及各配置的字节／SHA快照不一致，包含固定应用动作字段差异。
- `server/drivers/agents-claude-defer.test.ts` 一项：默认延迟工具说明1098字节，对照1069字节增长比例超过1.02。
- `server/drivers/agents-proxy.test.ts` 两项：实际新增`connection_info`，以及触发器说明改成普通AI任务与固定应用动作分别处理，与旧断言不一致。

本次未改这些目录、快照或放宽预算断言。本项核心、Pi驱动、例行恢复及两项服务恢复测试在这次长关联组中也通过。交接执行期间本项源码／测试哈希与冻结清单一致；结果不能称为通过交接，不能据此发版。

首次交接的本项语言键守卫失败已修复并复核。补验发行工具首次用`pnpm exec node`启动，缺少`npm_execpath`而失败；改用scratch专用`pnpm run`入口，原69项命令复核通过，失败原件保留。

普通持久Pi会话及主管持久委派支持跨运行恢复；ephemeral仍只缓存当前运行。完整Windows八片、准确候选安装／升级及真实供应商语义质量另验；历史远端事故的精确死因继续保持未知。
