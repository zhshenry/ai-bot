# 执行记录卡片紧凑显示验收

2026-12-01。仅调整执行记录标题行与卡片内边距，标题单行省略并保留完整 tooltip；状态、时间、用量和展开行为保留。

组件回归通过 12 项。真实 Pi SDK 对临时数据、模拟模型生成 5 条执行记录；桌面与 430×800 窄窗测量、键盘展开／收起和截图均归档。构建有既有 Rollup 注释／包体积提示，退出码为 0；没有真实模型调用或正式数据变更。

命令：

- node node_modules/vitest/vitest.mjs run src/components/execution/ExecutionPanel.test.ts src/components/bot-panel/DetailsTab.execution.dom.test.ts --reporter=json
- node node_modules/typescript/bin/tsc -b --pretty false
- node node_modules/oxlint/bin/oxlint --deny-warnings src/components/execution/ExecutionPanel.tsx
- node node_modules/vite/bin/vite.js build --logLevel warn --outDir .aibot-scratch/build/ui/compact-execution-records-20261201

本地修改，未提交、推送、安装或发布。隔离夹具、浏览器标签和临时视口已关闭。
