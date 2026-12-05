# 本机授权与工具审批卡片 · 绘图提示词

日期：2026-12-05。内置 ImageGen，一套方案的三个状态，分别生成；没有产品代码实现。

参考图：用户原始审批截图（同目录 before.png）；当前操作回执卡的真实隔离界面（REL009 evidence/operation-receipts-20261205/receipts-collapsed.png）。每次生成都附这两张真实图片，分别作为场景和视觉系统参考。

以下为实际发送的完整提示词。参考图只用于设计，不代表本轮执行了任何授权或工具操作。

## pending

```text
Use case: ui-mockup. Create a realistic production-quality, high-fidelity desktop AI Bot chat UI. This is a design-only continuation of the supplied product, not a new visual brand.
Target dimensions: 1440 x 1024, natural desktop screenshot ratio. Current date anchor: 2026-12-05 Asia/Shanghai. If a timestamp is visible use “今天 11:39”.
Input image roles: first local image = user's original approval-history screenshot, source for exact scenario, red CODEX监管员 avatar and red user chat accent; the red annotation rectangle is NOT part of product and must not appear. Second local image = actual current implemented receipt-card screenshot, authoritative for 560px card width, 26px radius, 16px padding, typography, subtle border, flat white surface, footer divider and spacing.
Stay within the existing light desktop AI Bot visual system. White chat canvas, very pale neutral sidebar about 280px wide, existing round Bot avatars, minimalist controls. No marketing page, no design-board title, no invented navigation or features, no glassmorphism, no decorative gradients, no green card background or heavy shadows. Chinese system sans font, body 14px, title 16px semibold, metadata 12–13px. Sparse small line icons. The main canvas fills the image naturally; do not put the entire app inside a floating card.
Keep the app header: centered pill with red CODEX监管员 avatar and the name “CODEX监管员”; top right model pill “deepseek-flash” and monitor icon. Left sidebar uses familiar AI Bot large blue avatar and existing entries “CODEX监管员”, “母鸡BOT”, bottom “收件箱” and user “OnOSaN”. Main chat column begins about x=380 and has comfortable readable spacing.
Conversation context above the card: right aligned red user bubble with exact text “看看我当前codex的项目”; normal left pale gray Bot message “我先看看 Codex 窗口里现在挂的是哪个项目。”
Place the approval card below the Bot preface, left aligned with Bot messages at about x=380, maximum width 560px. Preserve the exact real permission scope including clicking and typing, even though this task only inspects a window. No “只读”, no “任务完成”, no “执行成功”. Permission granted is NOT execution success.
At the bottom retain the existing wide rounded chat composer “给 CODEX监管员 发消息”, plus icon, microphone and red audio button. No modal overlay, no side detail drawer, no new whole-page cards. One focused screen only. Chinese copy must be sharp, legible, accurately typeset. No JSON or English tool names in the default card surface.
State name: 待授权. This frame shows the ONE-TIME COMPUTER PERMISSION awaiting the user's decision, before the final Bot result exists.
One content-height card, about 560px wide and 300px high. Header neutral small shield icon + exact title “允许本次使用这台电脑？”. Under header show red round requester avatar about 32px, “CODEX监管员”, small secondary line “仅限本次请求”. Then a compact clearly separated text section: small caption “本次用途”, body “查看 Codex 当前打开的项目”. Another small caption “权限范围”, body “可使用本机文件和应用、查看屏幕、点击和输入。” Keep full scope visible, wrapping naturally if necessary.
Footer separated by one subtle horizontal hairline. Right aligned two pill buttons: secondary light-neutral “拒绝”; primary dark-ink “允许一次”. Primary button black/dark ink white lettering, not green, not an always-allow dropdown. No other choice or revoke control. No technical parameters, no processed tool list yet, no final answer beneath. Retain whitespace between this pending card and composer. Render a calm actionable product card matching the second reference.
```

## allowed

```text
Use case: ui-mockup. Create a realistic production-quality, high-fidelity desktop AI Bot chat UI. This is a design-only continuation of the supplied product, not a new visual brand.
Target dimensions: 1440 x 1024, natural desktop screenshot ratio. Current date anchor: 2026-12-05 Asia/Shanghai. If a timestamp is visible use “今天 11:39”.
Input image roles: first local image = user's original approval-history screenshot, source for exact scenario, red CODEX监管员 avatar and red user chat accent; the red annotation rectangle is NOT part of product and must not appear. Second local image = actual current implemented receipt-card screenshot, authoritative for 560px card width, 26px radius, 16px padding, typography, subtle border, flat white surface, footer divider and spacing.
Stay within the existing light desktop AI Bot visual system. White chat canvas, very pale neutral sidebar about 280px wide, existing round Bot avatars, minimalist controls. No marketing page, no design-board title, no invented navigation or features, no glassmorphism, no decorative gradients, no green card background or heavy shadows. Chinese system sans font, body 14px, title 16px semibold, metadata 12–13px. Sparse small line icons. The main canvas fills the image naturally; do not put the entire app inside a floating card.
Keep the app header: centered pill with red CODEX监管员 avatar and the name “CODEX监管员”; top right model pill “deepseek-flash” and monitor icon. Left sidebar uses familiar AI Bot large blue avatar and existing entries “CODEX监管员”, “母鸡BOT”, bottom “收件箱” and user “OnOSaN”. Main chat column begins about x=380 and has comfortable readable spacing.
Conversation context above the card: right aligned red user bubble with exact text “看看我当前codex的项目”; normal left pale gray Bot message “我先看看 Codex 窗口里现在挂的是哪个项目。”
Place the approval card below the Bot preface, left aligned with Bot messages at about x=380, maximum width 560px. Preserve the exact real permission scope including clicking and typing, even though this task only inspects a window. No “只读”, no “任务完成”, no “执行成功”. Permission granted is NOT execution success.
At the bottom retain the existing wide rounded chat composer “给 CODEX监管员 发消息”, plus icon, microphone and red audio button. No modal overlay, no side detail drawer, no new whole-page cards. One focused screen only. Chinese copy must be sharp, legible, accurately typeset. No JSON or English tool names in the default card surface.
State name: 已允许收起. This frame shows settled permission history in the DEFAULT COMPACT state. Use a single content-height card, about 560px wide and 185px high. Top small green check icon + exact title “已允许本次使用这台电脑”. Below header red requester avatar 32px and “CODEX监管员”, smaller line “仅限本次请求”. Under that display full exact scope “可使用本机文件和应用、查看屏幕、点击和输入。” in readable neutral 14px body, not a code pill.
A thin footer separator, then a quiet left-aligned disclosure with exact text “工具审批记录 · 3 条” and a down chevron. This is a link to settled independent approvals, not an approve-all action. Do NOT draw any “拒绝”, “允许一次”, “撤销”, “重新授权” or extra control in this settled frame. No raw tool names or parameters visible.
Below the card, a SEPARATE ordinary pale gray Bot message says “当前 Codex 打开的项目是 ai_bot，正在进行「连接应用」会话。” This result belongs outside the authorization card. Allow comfortable whitespace and compact density, matching the current receipt cards. Green is only a small approval status icon, not a task-success banner.
```

## expanded

```text
Use case: ui-mockup. Create a realistic production-quality, high-fidelity desktop AI Bot chat UI. This is a design-only continuation of the supplied product, not a new visual brand.
Target dimensions: 1440 x 1024, natural desktop screenshot ratio. Current date anchor: 2026-12-05 Asia/Shanghai. If a timestamp is visible use “今天 11:39”.
Input image roles: first local image = user's original approval-history screenshot, source for exact scenario, red CODEX监管员 avatar and red user chat accent; the red annotation rectangle is NOT part of product and must not appear. Second local image = actual current implemented receipt-card screenshot, authoritative for 560px card width, 26px radius, 16px padding, typography, subtle border, flat white surface, footer divider and spacing.
Stay within the existing light desktop AI Bot visual system. White chat canvas, very pale neutral sidebar about 280px wide, existing round Bot avatars, minimalist controls. No marketing page, no design-board title, no invented navigation or features, no glassmorphism, no decorative gradients, no green card background or heavy shadows. Chinese system sans font, body 14px, title 16px semibold, metadata 12–13px. Sparse small line icons. The main canvas fills the image naturally; do not put the entire app inside a floating card.
Keep the app header: centered pill with red CODEX监管员 avatar and the name “CODEX监管员”; top right model pill “deepseek-flash” and monitor icon. Left sidebar uses familiar AI Bot large blue avatar and existing entries “CODEX监管员”, “母鸡BOT”, bottom “收件箱” and user “OnOSaN”. Main chat column begins about x=380 and has comfortable readable spacing.
Conversation context above the card: right aligned red user bubble with exact text “看看我当前codex的项目”; normal left pale gray Bot message “我先看看 Codex 窗口里现在挂的是哪个项目。”
Place the approval card below the Bot preface, left aligned with Bot messages at about x=380, maximum width 560px. Preserve the exact real permission scope including clicking and typing, even though this task only inspects a window. No “只读”, no “任务完成”, no “执行成功”. Permission granted is NOT execution success.
At the bottom retain the existing wide rounded chat composer “给 CODEX监管员 发消息”, plus icon, microphone and red audio button. No modal overlay, no side detail drawer, no new whole-page cards. One focused screen only. Chinese copy must be sharp, legible, accurately typeset. No JSON or English tool names in the default card surface.
State name: 审批详情展开. This frame shows the SAME settled authorization card with its tool-history disclosure opened inline. Card width 560px, content height roughly 480px, fits comfortably above composer. Header small green check + exact title “已允许本次使用这台电脑”. Same red requester avatar, “CODEX监管员” and “仅限本次请求”. Same always-visible scope “可使用本机文件和应用、查看屏幕、点击和输入。”.
One divider then disclosure heading “工具审批记录 · 3 条” with UP chevron. Under heading show three rows separated by very light dividers, NOT nested cards:
First row: small window icon, title “列出窗口”, right quiet green state “已允许” and closed chevron.
Second row: small window icon, title “列出窗口”, right quiet green state “已允许” and closed chevron. These are two distinct original approvals; do not combine or label as one retry.
Third row: small window icon, title “读取窗口状态”, right quiet green state “已允许” and open chevron. Beneath this row open a subordinate “原始记录” section with readable neutral 12px monospace values, not large code pills:
工具：get_window_state
{"pid":47280,"window_id":35263968,
 "max_elements":400,"session":"codex-watch"}
Keep technical values WRAPPED within the card with generous padding, no line extends outside. Avoid any giant capsule or nested boxed card. All three approval statuses must read “已允许”, never “成功”. No permission decision buttons or revoke action in this settled detail state.
Below the expanded card, a SEPARATE ordinary light-gray Bot message says “当前 Codex 打开的项目是 ai_bot，正在进行「连接应用」会话。” Keep the content clean and avoid overlaps or clipped cards.
```

