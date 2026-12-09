# 应用弹窗滚动稳定性验收

2026-12-08，本地修复与专项验证完成，未发布。只调整应用目录与详情页的滚动布局，使用自有随机端口服务、合成办公接口与无头 Chrome，不操作个人应用数据或真实连接。

| 原行为 | 目标行为 | 必需验收 |
| --- | --- | --- |
| 纵向滚动条出现后挤窄内容，分类或搜索使目录行左右移动 | 目录及详情始终预留滚动槽，禁止横向滚动 | 有／无纵向溢出时内容边界与宽度一致 |
| 分类、搜索、空结果、详情返回及焦点恢复 | 保留原交互 | 中英文、深浅主题、1280／430px 隔离渲染与相关契约 |

不改变 API、连接探测、账号、权限、依赖、打包资源或流水线入口。完整发行 Windows、安装升级与真实账号联调不在本次本地 CSS 修复范围。

## 实际结果

`src/styles.css` 在 `.apps-surface` 内的目录及详情容器设置 `scrollbar-gutter: stable` 和 `overflow-x: hidden`，共四行，沿用原滚动条样式与宽度。

| 检查 | 实际结果 |
| --- | --- |
| 修复前对照 | 在同一隔离页面恢复原 `auto` 规则；「全部」有纵向溢出，「公司」无溢出，第二列左边界移动 4px、右边界移动 8px |
| 修复后目录 | 中文浅色／英文深色 × 1280／430px，共四组；分类切换、搜索 `welink`、空结果及清空后，弹窗、搜索和同一目录行的左右边界及内容宽度保持一致，位移均为 0px |
| 详情与返回 | 在真实办公详情容器附加仅用于验证的短／长占位内容，滚动条显隐前后边界一致；返回目录后原行焦点与坐标恢复 |
| 页面健康 | URL、标题、有效目录、无 Vite 错误覆盖层、无横向溢出、零 renderer error；控制台保留原 `/api/phones` 410 和初次资源 404，不影响目标交互 |
| 受影响回归 | 6 个文件、71 项通过，0 失败／跳过；覆盖 PluginsPanel 原权限、目录、详情返回、本地化、共享弹窗及主题契约 |

[原始坐标与页面结果](evidence/apps-scrollbar-20261208/ui-results.json) · [回归原始报告](evidence/apps-scrollbar-20261208/targeted-tests.json) · [可重跑界面脚本](evidence/apps-scrollbar-20261208/check-ui.mjs.txt)。

Browser 插件未提供，使用现有 Playwright 与自有 Chrome。明确取消无头浏览器默认隐藏滚动条的参数，测量等待弹窗入场动画结束。初轮标题、动画及默认隐藏滚动条造成的验证工具失败保留在 `.aibot-scratch/verify-evidence/apps-scrollbar-20261208/`，最终有效对照为 `compare-visible-scrollbar-results.json`。

关键命令：`node --experimental-strip-types .aibot-scratch/verify-tools/apps-scrollbar-20261208/check-ui.mjs compare compare-visible-scrollbar`；`pnpm exec vitest run src/components/PluginsPanel.test.ts src/components/PluginsPanel.native.test.ts src/components/PluginsPanel.member.test.ts src/components/PluginsPanel.i18n.test.ts src/lib/glass-surface.test.ts src/lib/skins.test.ts`。

## Checked handoff

首轮 `pnpm release:handoff --input .aibot-scratch/verify-tools/apps-scrollbar-20261208/handoff.json` 的 UI 构建、CI／源码守卫、文件保护准备、972 项功能契约、4 项委派定向契约及发布工具检查均通过；结束时只有共用 `docs/requirements/README.md` 被另一任务修改，最终哈希核验拒绝结项。[原始失败回执与全部日志](evidence/apps-scrollbar-20261208/handoff/receipt.json)保留，不把检查通过冒充交接通过。原样式、专项需求与界面证据均未发生漂移。

后续将稳定的代码／专项资料和多人编辑的总表分开记录。总表独立交接通过后，其他任务又继续更新；其回执保留当时范围，最终整合需要重新核对总表。代码首轮重跑的 CI／源码守卫与文件保护准备通过，功能组 970 项通过、2 项失败：[原始回执](evidence/apps-scrollbar-20261208/handoff-code/receipt.json)。

| 复核项 | 结果与处理 |
| --- | --- |
| R3 凭据卡临时服务连接中断 | 保留原 `ECONNREFUSED` 失败；最小同条件复核通过，未改变服务、断言或重试策略 |
| 命令 MCP 的 8 秒启动预算 | 最小复核仍失败；启动超时后的 Windows 真实进程树清理尚未结束，旧等待仅让真实时钟运行约 0.8 秒，误把清理延迟当作启动预算失败 |
| 最小夹具修复 | 保留 5 秒前未结束、再推进到 8.1 秒触发超时及超时原因断言；改用既有 `untilReal` 等待真实清理，冻结的定时器不再额外推进。删除因此无引用的旧 helper。产品端仍为原 8 秒启动及 Windows 清理预算 |
| 夹具定向验证 | 三项原启动预算契约通过：命令 8 秒、远程 30 秒及慢 agents；没有增加重试、跳过目标断言或修改产品预算 |

[修复前最小复核](evidence/apps-scrollbar-20261208/server-recheck.json) · [修复后三项预算](evidence/apps-scrollbar-20261208/mcp-startup-fixed.json)。

夹具修复后执行 `pnpm release:handoff --input .aibot-scratch/verify-tools/apps-scrollbar-20261208/handoff-code-v2.json`，重新执行必测集合，范围包括 CSS、上述最小测试修复及专项资料。生产构建已在同一 CSS 上通过，不重复。源码哈希、实际命令、日志和最终状态见 [代码交接](evidence/apps-scrollbar-20261208/handoff-code/retry-2/receipt.json)与[总表历史交接](evidence/apps-scrollbar-20261208/handoff-register/receipt.json)。

共享 dev 已有其他聊天的未提交改动，本回执只证明声明范围；完整候选 Windows 门禁与安装升级仍须在获准发行时执行。
