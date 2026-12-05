# 应用目录与详情页验收

日期：2026-12-05。范围：[proposal.md](proposal.md#业务目标与范围)、[任务](tasks.md#应用列表与详情页2026-12-05)、[技术规则](spec.md#16-应用列表与详情页2026-12-05)。仅本地源码及隔离界面通过，未更新正式安装版、部署或发布。

## 界面与行为

用户参考的是精简目录与同一弹窗内的详情切换：[GrokBot 列表](evidence/app-details-20261205/reference-grok-list.png)、[GrokBot 详情](evidence/app-details-20261205/reference-grok-detail.png)。当前目录复用原图标和主题，宽窗两列、窄窗一列；40px 图标、单行名称、右侧连接或已连接状态，不显示模型与配置。详情使用 56px 图标、完整名称和说明，配置及权限在下方；左上返回、右上关闭。宽窗弹窗继续为 780×760px，列表与详情保持同一外框。

目录点击不会连接、断开或发起账号授权。连接动作保留在详情，沿用现有 API、表单、审批、失败提示与每 Bot 权限。返回保留搜索、分类和滚动位置，清理详情表单并沿用原授权取消。已连接的自定义 MCP 也可进入详情，再跳转既有完整管理页面。未从参考图添加没有数据支持的分享、技能或发布信息。

## 实际验证

| 检查 | 结果与证据 |
| --- | --- |
| 定向回归 | 9 个文件，194 项通过，0 失败／跳过；目录、详情、连接错误、分类、邮件重试、MCP 取消／授权及原设置行为。见 [原始报告](evidence/app-details-20261205/final-targeted-results.json)。 |
| 隔离界面 | 8 组通过：精简目录、本机详情／路径与嵌套 Escape、GitHub 只读进入／草稿清除／权限键盘导航、邮件、公司应用、自定义 MCP 管理、窄窗与英文深色、关闭焦点及无 renderer error。见 [原始结果](evidence/app-details-20261205/ui-check.json)。 |
| 返回与焦点 | 保留分类、搜索、滚动和入口焦点；入口被移除／隐藏时回到搜索；窗口从 430px 放大导致侧栏入口重建后，关闭仍聚焦当前应用入口。隐藏入口修复前 [复现报告](evidence/app-details-20261205/hidden-trigger-before.json)，修复后纳入上述 194 项。 |
| 视觉检查 | 已对照用户两张 GrokBot 参考检查实际中文列表／详情、430px 本机详情及英文深色详情；文字与操作未水平溢出。见下方截图。 |
| 静态与构建 | UI 类型、10 个受影响 TS／TSX 文件的 Oxlint、中英文语言目录和生产 UI 构建通过。见 [检查摘要](evidence/app-details-20261205/final-static-checks.json)、[类型](evidence/app-details-20261205/final-ui-types.log)、[Lint](evidence/app-details-20261205/final-lint.log)、[语言](evidence/app-details-20261205/final-locales.log)、[构建](evidence/app-details-20261205/ui-build.log)。构建保留既有第三方 CSS 与大 chunk 提示。 |

验证使用项目现有 Electron／CDP helper、生产 UI 构建、隔离服务与临时 HOME／数据／Electron profile。Browser plugin 不可用，未新增浏览器依赖。原生程序由合成启动器替代，GitHub 只填写未提交的夹具 Token，自定义 MCP 是只返回空工具集的本地夹具；没有真实账号授权、邮件发送、仓库写入或模型 API 调用。夹具在 finally 关闭进程并清理经路径检查的临时目录，用户运行中的应用与数据未用于验证。

隔离脚本在 `.aibot-scratch/verify-tools/app-details-20261205/`，原始过程在对应 `verify-evidence/`。前几轮分别修正脚本输入焦点和创建服务器的 201／启用契约；实际界面检查发现并修复详情仍挂载无关应用、窗口缩放后原入口失效的问题。最终记录为当前源码的通过结果，未将中间失败计作通过。

现有 CI 范围规则继续按组件与语言文件选择界面／语言回归，本次不调整选择器，不运行四万项全量测试。服务协议、真实账号授权、完整 Windows 发布门禁和安装验收没有在本次 UI 变更中重新执行。

## 截图

- [中文列表](evidence/app-details-20261205/apps-list-zh-wide.png)
- [本机应用详情](evidence/app-details-20261205/app-native-detail-zh-wide.png)
- [GitHub 详情](evidence/app-details-20261205/app-github-detail-zh-wide.png)
- [自定义 MCP 详情](evidence/app-details-20261205/app-mcp-detail-zh-wide.png)
- [430px 列表](evidence/app-details-20261205/apps-list-zh-narrow.png)
- [430px 本机详情](evidence/app-details-20261205/app-native-detail-zh-narrow.png)
- [英文深色列表](evidence/app-details-20261205/apps-list-en-dark.png)
- [英文深色详情](evidence/app-details-20261205/app-github-detail-en-dark.png)
