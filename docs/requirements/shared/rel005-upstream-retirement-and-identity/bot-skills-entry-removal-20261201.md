# Bot 技能页入口精简 · 2026-12-01

后续范围：本记录保留当时验收事实；技能流程已按用户后续要求整体退役，当前边界以[技能流程退役验收](skill-workflow-retirement-20261201.md)为准。

[REL005 需求正文](proposal.md#bot-技能页入口精简) · [任务清单](tasks.md#bot-技能页入口精简)

按用户截图红框，移除详情 → 技能页底部“粘贴技能链接或 owner/repo／添加”和“浏览技能”整块卡片。本地实现与专项隔离验收完成，未提交、推送或发布。

## 实现范围

- 仅修改 `src/components/bot-panel/pages.tsx` 的技能页入口，删除专用输入、导入状态与反馈、导入调用、设置／外链跳转及孤立导入。
- 中英文各移除 `botPanel.skills.importPlaceholder`、`botPanel.skills.browse`、`botPanel.skills.importFailed`，来源指纹同步移除。
- 技能流程、技能空状态、已有技能开关、源码审阅、删除及组织／项目技能沿用原逻辑；全局技能库及服务端导入接口保留。没有用户数据迁移。

## 验证结果

| 检查 | 实际结果 |
| --- | --- |
| TypeScript | `node node_modules/typescript/bin/tsc -b` 通过 |
| Lint、语言与差异 | 修改文件严格 Lint、语言校验及差异检查通过 |
| 前端构建 | 正式构建通过，输出至 `.aibot-scratch/build/ui/bot-skills-entry-removal-20261201`；保留既有大分块提示 |
| 定向回归 | 4 文件共 29 项：27 项通过、2 项既有失败；未跑全量 |
| 隔离桌面 | 3 组通过；页面异常为 0 |

两项失败均位于未修改的 `SkillsSection.behavior.test.ts`：测试直接调用 Bot 技能组件，React mock 未替代 `useCallback`，在 `useConfirmation` 报 Hooks dispatcher 为空。使用临时 Vite 加载插件读取变更前的页面与语言文件复跑，失败名称和错误一致，没有新增失败。本轮没有修改这些测试或屏蔽断言。

隔离验证使用独立端口、临时 HOME、profile、数据目录，以及本地 Electron／Playwright CDP。只创建合成 Bot 和内联测试技能，不访问用户数据或发起模型回合；结束后关闭本次拥有的桌面与服务进程。

1. 中文空技能页保留技能流程与“还没有技能”，没有链接输入、添加表单或浏览行。
2. 已有测试技能可关闭，再经源码审阅启用；接口回读确认状态与技能原文正确。
3. 英文深色 430×840 窄窗保留技能开关，没有被移除入口或横向溢出；截图等待窗口动画结束后采集并目视核对。

## 证据

- [用户红框参考](evidence/bot-skills-entry-removal-20261201/reference.png)
- [定向回归](evidence/bot-skills-entry-removal-20261201/tests.json)、[修改前基线](evidence/bot-skills-entry-removal-20261201/baseline-tests.json)、[失败对比](evidence/bot-skills-entry-removal-20261201/baseline-comparison.json)
- [隔离结果](evidence/bot-skills-entry-removal-20261201/desktop-results.json)
- [中文空状态](evidence/bot-skills-entry-removal-20261201/skills-empty-zh.png)、[已有技能](evidence/bot-skills-entry-removal-20261201/skills-existing-zh.png)、[英文深色窄窗](evidence/bot-skills-entry-removal-20261201/skills-en-dark-narrow.png)
