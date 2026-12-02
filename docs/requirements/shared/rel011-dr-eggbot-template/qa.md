# REL011 · 实际验收

状态：本地实现及专项隔离验收完成；最终全局类型检查未通过，见下述边界。未提交、推送或发布，用户正式数据未创建或修改 Bot。

范围及原件见 [需求正文](proposal.md)。本轮只在隔离数据中创建与测试 Bot，不操作用户正式数据，不运行附件中的初始化、软件安装或定时巡检。

## 内容适配

| 原版约定 | AI Bot 实现 |
| --- | --- |
| name、完整 description 构成人设 | 名称、职务与短公开简介，完整行为规则放 SOUL；中英文简介都不超过 140 字符 |
| CreateAgent、SendToAgent | create_bot、coordinate_bots，创建后使用 list_bots 读回可见完整资料 |
| 读取平台 profile／automations／transcripts 目录 | 使用宿主工具及权限：trigger_info 只读取允许的任务信息，session_search 主动查询允许的聊天正文，不遍历私有目录 |
| update_state、secret-request 与原 webhook 协议 | trigger／trigger_info、request_credential；不编造原平台地址、请求头或凭据位置 |
| 两项 standing healthcheck、首次运行补齐任务 | 用户选择不加自动巡检；仅保留两项手动技能，routines 为空，也不创建 webhook |
| pstack 初始化、CloudAgent 与 Tailscale 安装 | 保留简洁、单职责、简单实现与实际验证原则；插件本体未提供，不自动安装或标为已接入，不默认开放网络 |

原始四技能与截图按原内容保留在 evidence/。生产资源位于 `src/bot-templates/dr-eggbot/`，四技能有合法 frontmatter，全部内容可在创建前的只读预览中展开查看。创建时仅沿用默认模型、权限与环境；本模板角色、记忆和四技能替换其他默认模板内容，不继承任何默认例行任务或总 BOT 身份。

## 定向检查

- `node node_modules/vitest/vitest.mjs run src/lib/dr-eggbot-template.test.ts src/components/TeamLibraryPanel.dr-eggbot.dom.test.ts src/components/TeamLibraryPanel.test.ts src/lib/create-configured-bot.test.ts src/lib/bot-creation-draft.test.ts src/lib/new-bot.test.ts src/lib/org-library.test.ts`：7 文件、50 项通过，无跳过。包含新增 6 项配置与界面用例；没有执行全量测试。
- 修改文件严格 Lint 与 `node scripts/generate-locale.mjs --check` 通过。`node node_modules/typescript/bin/tsc -b` 在本轮实现后初查通过；最终复查时工作区其他并行改动产生 6 项 TS2339，均在本轮未改动的 `server/routine-schedules.ts`：daily 类型未声明 timeZone，但该文件在 58、136、198 行读取它。最终完整类型检查未通过，没有修改无关模块或把该结果记为全绿。详见[最终类型日志](evidence/typecheck.log)。
- 正式 Vite 构建输出至 `.aibot-scratch/build/ui/dr-eggbot-template-20261201`；构建通过，保留既有大分块提示。差异检查与文档本地链接核对通过。

## 隔离桌面

使用临时 HOME、数据目录、Electron profile、独立回环端口，以及本地 Playwright CDP。当前 Browser 插件不可用，未操作真实窗口或用户数据。中文版 1150×900 桌面与英文深色 430×840 窄窗截图已目视核对；采集前等待有限窗口动画结束。

1. 模板库只有一个 dr eggbot 卡片，未恢复旧 13 项、分类或搜索。键盘 Enter 打开预览，展示完整 SOUL、记忆和四技能；返回恢复卡片焦点，查看未创建 Bot。
2. 主动让第一次技能安装返回 422。实际创建的半成品 Bot 被回滚，Bot 数量恢复、例行任务不变；保留错误及预览供重试。
3. 重试时重复点击，服务端只产生一个成功的 dr eggbot。读回默认模型与 Ask 权限、普通身份、红色水滴外观、完整 SOUL、记忆及四个启用技能文件，均与生产资源一致。模板不继承夹具预先配置的默认扫描任务；例行任务和 webhook 均无新增。
4. 用户导入／组织包路径保持原逻辑。受控组织库响应能与新卡片同时展示；英文深色窄窗的卡片和全文预览没有横向溢出，renderer 异常为 0。

首次隔离采集在重试等待阶段出现一次超时。补充请求与失败状态诊断后，完整流程复跑通过；最终报告中的唯一 422 是主动故障注入，不作为成功请求统计。

## Pi SDK 工具验证

成功创建的 Bot 使用真实 Pi SDK 与本地脚本模型，系统／上下文包含实际 SOUL 和四技能。通过 skills_list、create_bot 和 list_bots 完成一次普通 Bot 创建与完整角色读回，三个实际工具事件均成功，未新增任何巡检或 webhook。

运行时测试在已验证默认 Ask 创建后，仅对隔离数据临时设为 Full 以执行工具验证，结束后恢复 Ask；不是模板授予权限。脚本模型只验证运行时工具接通与数据保存，不证明模型自主设计质量；没有真实账号、付费模型、pstack 插件、Tailscale 或外部 webhook 部署验收。

## 证据

- [50 项测试](evidence/tests.json)
- [隔离桌面与 SDK 实际结果](evidence/desktop-results.json)
- [中文模板库](evidence/gallery-zh.png)、[中文全文预览](evidence/preview-zh.png)
- [英文深色窄窗模板库](evidence/gallery-en-dark-narrow.png)、[英文深色窄窗预览](evidence/preview-en-dark-narrow.png)
