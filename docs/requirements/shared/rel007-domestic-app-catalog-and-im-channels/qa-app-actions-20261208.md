# 应用详情主操作对齐验收

2026-12-08，本地实现与专项验证完成，未发布。以 Grok Build CLI 详情现有黑色「连接」胶囊为基准：桌面 36px 高、13px 字号、500 字重、20px 行高与左右各 20px 内边距，长文案自然加宽，保持右边缘及图标垂直居中。

| 原行为 | 目标行为 | 必需验证 |
| --- | --- | --- |
| 连接样式只覆盖部分未连接状态，断开等操作仍用小号按钮 | 详情右上角主操作共用一套样式，覆盖连接、断开、重新授权、取消、重试及详情主操作 | 实际计算样式、连接状态切换与相对坐标 |
| 各类应用保持已有连接与权限流程 | 只加展示标记和最小标题排布调整 | 原组件契约及隔离交互，保留返回焦点和滚动槽 |

底部配置操作、更多菜单、返回与关闭保留各自用途。触屏沿用最小 44px 点击目标。API、授权、持久化、打包资源与 CI 选择入口不改变。真实账号和安装版不作为验证目标，完整 Windows 发行门禁在获准发版时另验。

## 实际结果

| 检查 | 结果 |
| --- | --- |
| 基线 | Grok「连接」36px 高／13px 字号／20px 行高／左右 20px 内边距；WorkBuddy、CodeAI「断开连接」24px 高／12px 字号／16px 行高／左右 8px 内边距。[原始测量](evidence/app-actions-20261208/baseline-results.json) |
| 统一样式 | 详情主操作共用 `data-app-action`，不依赖是否已连接。桌面固定 36px 高、最小宽度 68px，13px／500／20px 文字规格，4px／20px 内边距、1px 透明边框及原主题墨色胶囊；原中文「连接」宽度 68.39px 保持，长文案自然加宽 |
| 几何与主题 | 中文浅色／英文深色 × 1280／430px 四组，以及 430px 触屏一组；每组 15 个状态采样，共 75 个全部通过。触屏统一 44px 高，其余文字与间距相同；右边缘、按钮与图标垂直中心一致，无横向溢出。[原始结果](evidence/app-actions-20261208/ui-results.json) |
| 交互 | WorkBuddy／CodeAI 的连接→断开→重连，登录取消态，办公应用详情，GitHub 连接／断开态，邮件展开取消，安装重新检测、自定义 MCP 管理及 CLI 详情；原返回行焦点保留 |
| 页面健康 | 标题、非空目录、无 Vite 错误覆盖层、0 renderer error；保留原 `/api/phones` 410 控制台提示，不作为新增界面错误 |
| 组件回归 | 13 个文件、196 项通过，0 失败／跳过。目录／详情、原权限、托管／嵌入／登录／本地化、WorkBuddy、CodeAI、Desktop 与共享弹窗契约。[原始报告](evidence/app-actions-20261208/targeted-tests.json) |
| 静态检查 | 七个变更组件的定向 Oxlint、`--deny-warnings`，退出 0；源码差异空白检查通过。UI 类型与生产构建由下面的 checked handoff 实际执行并留日志 |

仅新增样式标记、共享尺寸规则与 WorkBuddy／CodeAI 标题排布；原 `data-app-connect` 的连接语义保留，安装识别没有增加连接能力。工作区已有 CodeAI 等业务增量，本项只修改其展示，完整整合仍单独验收。

Browser 插件未提供，使用现有 Playwright 和自有无头 Chrome。验证服务使用临时 HOME／数据、原生 CLI 和办公 stand-in；WorkBuddy／CodeAI 的连接响应、托管凭据存在标记与自定义 MCP 清单均为夹具数据。Node REPL 启动异常后使用现有 Node 命令行；未安装新依赖。前几轮脚本分别补齐 GitHub 的 `headerKeys`、从已连接视图进入自定义 MCP，以及窄窗重载前的宽窗入口；原失败 JSON 保留在 `.aibot-scratch/verify-evidence/app-actions-20261208/`，最终通过为 `verified-v3-results.json`，没有修改产品流程或放宽几何断言。

重跑界面：将[保留脚本](evidence/app-actions-20261208/check-ui.mjs.txt)复制至 `.aibot-scratch/verify-tools/app-actions-20261208/check-ui.mjs` 后，在根目录执行 `node --experimental-strip-types .aibot-scratch/verify-tools/app-actions-20261208/check-ui.mjs fixed <新回执名>`。脚本使用已安装的 Playwright 与 Chrome 路径，最终关闭自有浏览器、预览和服务。

## Checked handoff

首轮 `pnpm release:handoff --input .aibot-scratch/verify-tools/app-actions-20261208/handoff-code.json` 的 UI 类型、生产构建、CI／源码守卫、205 文件 2721 项关联回归及其余原必测契约均通过。结束时只有 `CodeAICard.tsx` 发生哈希漂移，交接未就绪；[原始回执与日志](evidence/app-actions-20261208/handoff-code/receipt.json)完整保留。

2026-12-09 复核：并行 CodeAI 接续工作删除了下部「待接入」说明卡，顶部 `data-app-action`、标题排布和共享样式均保留。没有还原该业务更新，当前 CodeAI／Desktop 的 14 项定向契约通过，[原始报告](evidence/app-actions-20261208/codeai-current-tests.json)。

当前版本使用 `pnpm release:handoff --input .aibot-scratch/verify-tools/app-actions-20261208/handoff-code-v2.json` 重新运行工具要求的必测集合、UI 类型与生产构建。源码哈希、实际命令、日志及最终状态见[当前代码回执](evidence/app-actions-20261208/handoff-code/recheck/receipt.json)。

共用需求总表用 `handoff-register.json` 单独记录，见[总表历史回执](evidence/app-actions-20261208/handoff-register/receipt.json)，避免其他聊天编辑总表使稳定代码交接失效。该回执通过后总表又被其他任务更新，最终整合需重核当前文件。各回执只证明声明范围；完整 Windows 发行、真实安装／升级及厂商账号不在本轮本地 UI 修复范围。

## 截图

- [WorkBuddy 断开连接](evidence/app-actions-20261208/workbuddy-disconnect.png)
- [Grok Build CLI 连接](evidence/app-actions-20261208/grok-connect.png)
- [430px 窄窗](evidence/app-actions-20261208/grok-narrow.png)
