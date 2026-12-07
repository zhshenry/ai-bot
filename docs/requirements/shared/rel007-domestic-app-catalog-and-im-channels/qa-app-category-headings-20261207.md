# 应用列表分类小标题验收

2026-12-07。用户要求按现有标签用小标题分隔应用。本地源码与隔离界面通过，尚未提交、推送或发布，未修改用户的真实连接。原 [WeClaw 接入](weclaw-agent-20261207.md) 的产品代码和证据保留。

## 行为与范围

「全部」依次显示公司、出行、餐饮、邮件、开发者工具、本机 AI 应用，同名小标题与标签顺序一致。WeLink／员工助手归公司，Gmail／普通邮件归邮件，GitHub 归开发者工具。本机保留 CLI／桌面子组；已连接自定义 MCP 在对应视图末尾独立分区。没有匹配卡片的分区隐藏。

| 原预期 | 新预期及兼容 | 证据 |
| --- | --- | --- |
| 本机在前，其余应用混排于「可用应用」 | 按现有分类数据分组，保留卡片名称、连接状态与详情操作 | 组件断言、实际中英文目录 |
| 分类、搜索及空状态可用 | 只显示匹配分区；无匹配保留原空状态；已连接内搜索继续查全部应用 | 8 组界面、定向回归 |
| 一个 MCP 目录加载并维护状态 | 用渲染插槽组合原生和托管卡片，仍为一个目录组件；筛选不额外请求目录 | 组件单实例断言、浏览器请求计数 |
| 连接数、详情及加载失败处理 | 计数不变；返回恢复滚动、分类和焦点；MCP 失败时保留公司／邮件原生卡，重试恢复托管分区 | 真实界面交互、MCP 原有错误回归 |

仅变更 `PluginsPanel`、`McpServersPanel` 的目录布局及两个测试替身；未增加依赖、接口、翻译词条、连接探测或打包资源。MCP 的默认布局和详情页继续沿用原行为。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| 定向回归 | 13 个文件、213 项通过，0 失败／跳过。包括分类、邮件重试、MCP 的托管／嵌入／登录／新增／限制／翻译及文件大小检查。[原始报告](evidence/app-category-headings-20261207/targeted-tests.json) |
| 实际界面 | 自有随机端口服务及 Chrome／Playwright，隔离 HOME、合成员工账号与自定义 MCP；未调用真实模型或连接账号。中文／英文 × 深浅主题 × 1280／430px 共 8 组，4 项业务检查通过。[结果](evidence/app-category-headings-20261207/ui-results.json) |
| 交互及页面健康 | 页面 URL／标题和非空内容通过；分类→搜索→无匹配→清空→全部；Gmail 详情→返回恢复滚动和焦点；已连接→自定义 MCP 分区；本机／MCP 标签及列表失败→重试均通过。无 renderer error 或意外 HTTP 失败；主动模拟的 503 与原手机接口 410 单列。 |
| 静态与构建 | UI 类型、四个改动文件的定向 Oxlint、生产 UI 构建通过。[类型](evidence/app-category-headings-20261207/types-ui.log)、[Lint](evidence/app-category-headings-20261207/lint.log)、[构建](evidence/app-category-headings-20261207/ui-build.log) |

Browser 插件未提供，按验证技能使用已有 Playwright 与自有 Chrome。初次脚本把启动请求误设为一次、未启用自定义 MCP 夹具、以及窄窗重载后仍寻找宽窗侧栏；已分别改为验证单组件与筛选不增请求、显式启用夹具、在宽窗入口打开。原始失败结果保留为 `ui-first-attempt`、`ui-second-attempt`、`ui-third-attempt`；原产品断言未放宽。两处组件测试替身同步调用新增的目录布局插槽，保留邮件失败重试与旧权限断言。

完整 Windows 发行门禁、真实账号与安装升级未执行；本次是本地 UI 分组验收。[汇总与重跑脚本](evidence/app-category-headings-20261207/checks.json)。

## 截图

![中文宽窗分类](evidence/app-category-headings-20261207/all-zh-daylight-1280.png)
![中文窄窗分类](evidence/app-category-headings-20261207/all-zh-daylight-430.png)
![英文深色分类](evidence/app-category-headings-20261207/all-en-midnight-1280.png)
