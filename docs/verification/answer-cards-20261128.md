# 对话答复卡片样式验收 · 2026-11-28

## 范围

按用户提供的 Grok Bot／ONOSAN 截图调整现有组件：结构化问题、十类 Widget 控件和密文输入。沿用当前主题、字体、Bot 色与真实字段协议。

- 结构化问题：单选、多选、行内「其他」、手动翻页、返回保留、跳过和答后只读分页。A/C 等字母仅用于显示，不写入答复。
- Widget：按钮选项、单选、多选、下拉、列表、单行、多行、日期、时间和星期。原动作引用、字段值、必填验证、发送锁定、完成摘要与只读详情保留。
- 密文输入：整行输入、底部安全提示和右侧操作；空值操作显示禁用状态。原凭据保存及恢复流程保留。

## 隔离方式

夹具位于 `.aibot-scratch/card-style-adoption-20261128/`，直接导入真实的 `QuestionCard`、`WidgetMessage`、`SecretRequestCard` 及产品 CSS，以 Vite 生产构建后在独立 Electron 窗口中运行。仅替换 Store 值与 `/api/` 返回值，全部为虚构 Bot、问题、字段和空凭据；没有真实 API 请求，没有加载或写入用户数据。独立 Electron 配置目录位于夹具的 `evidence/profile`。

最终生产构建不替换任何产品模块。此前开发预览曾临时屏蔽已退役的 relay 导出；该夹具补丁已移除。主界面及安装版未用于这次变更验收。

## 结果

- 真实组件渲染与交互：31/31。包含原答复文字、十类控件、单选／多选／文本／日期／时间的实际提交值、星期切换、中文与英文、Daylight／Midnight、390px 窄窗和空白密文输入。
- 组件测试：159 通过，2 失败，共 161；新问题导航 DOM 测试 9/9，覆盖重复提交保护、中文输入法、失败重试和答后回看。
- 两项失败已用修改前的 `SecretRequestCard.tsx` 与 `WidgetMessage.tsx` 进行隔离对照，仍同样失败：旧 MausBot 安全文案断言；已退役的公开页面打开路径断言。
- Vite 主入口构建与卡片夹具生产构建通过。改动文件 oxlint、语言目录检查通过；主题对比度检查通过，保留其已标记的 Midnight 上游基线缺口。
- Widget 范围的 premium 严格审计：0 findings；这不是全仓审计。
- 全量 TypeScript 检查最后一次受 `AvatarImageGenerator.tsx:35` 的供应商标签映射类型错误阻塞；不属于卡片改动。

## 截图与对照

夹具 `evidence/` 中保存 `ten-controls.png`、`dark.png`、`narrow.png`、`secret.png`、各问题与答后页面、`result.json`、`comparisons.json` 和四张 `compare-*.png`。

对照图上方为用户参考，下方为真实组件；裁出卡片后对齐比较。参考单选和多选均为 1122 × 526px，真实组件相同；答后单选为参考 1122 × 444px、真实组件 1122 × 446px。当前字体与 Bot 颜色继续由产品配置提供，不打包参考应用的字体资源。

复查交互测试：

```powershell
node node_modules/vitest/vitest.mjs run src/components/AskCard.test.ts src/components/QuestionCard.test.ts src/components/QuestionCard.navigation.dom.test.ts src/components/SecretRequestCard.test.ts src/components/widget/WidgetMessage.test.ts src/components/widget/WidgetFields.test.ts src/components/widget/WidgetChoiceList.test.ts
```

本次没有提交、推送或打包发布。
