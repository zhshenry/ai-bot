# ImageGen 提示词与参考

2026-12-08，使用内置 image_gen。所有图片为静态高保真，未生成或接入产品功能。

## 模型行预算

```text
Create a realistic, production-quality high-fidelity UI design for the existing AI Bot Windows desktop application's AI settings, with clear hierarchy, exact readable Simplified Chinese typography and purposeful spacing. This is a precise continuation of the attached existing app, not a redesign or a marketing page.

CONCEPT NAME: 模型行预算. One focused primary settings screen. No option number, no outside annotations, no invented features. Current date anchor 2026-12-08; do not add visible dates unless needed.
TARGET: 1906 x 1478 pixels, the same natural aspect and proportions as the attached reference. Do not warp text or screenshot. The attached image is a visual source, preserve its white/light gray surfaces, rounded settings modal, left settings navigation with AI selected, black rounded Save button, gray Cancel, thin dividers, existing fields, generous whitespace. Retain Deepseek and GLM connection overview, and the open Deepseek edit form with display name, protocol Anthropic Messages, API URL https://api.deepseek.com/anthropic, empty masked API key, existing explanatory key line. Preserve all existing labels, sizes and visual language with clean readable Chinese. Model ID is deepseek-flash. Preserve the lit blue eye icon and trash icon, eye immediately left of delete.

SCOPE: Add ONE compact editable numeric context-budget input in the model row, between the existing model ID input and the eye icon. Keep model ID wide, align all controls at the same 40-ish CSS px height. Add a small column header above the new field reading "上下文预算". The field has light gray placeholder "自动 · 128" and fixed K suffix. The input should read as a simple numeric field, NOT a dropdown, not slider, not oversized card. Empty means automatic, preserving current 128K. Below this row, keep existing one-line model hint and add one short clear hint: "留空为自动 128K；接近预算时压缩较早内容。"
Add one unobtrusive gray text information link below: "模型容量：1M · 官方资料" with a tiny library-style info circle. This capacity source is secondary, not a badge, not a green verified claim. It is official model-spec metadata, not a live API test. The numeric budget and physical model capacity must not be conflated. Do not add any price, money, cost chart, model capability test or progress bar.

Layout priority: match attached reference; whitespace, typography, alignment; one grouped form, no new nested cards. Preserve existing bottom "取消" and black "保存" actions. Entire model row and footer visible. Do not show callout boxes or multiple states in a collage. Output app UI only, a polished single screenshot ready for product review.
```

## 会话内预算

```text
Create a realistic production-quality high-fidelity Chinese UI screenshot of the existing AI Bot desktop chat, continuing the attached actual app screenshot and its light visual language. One coherent primary chat screen, not a collage, no marketing page, no explanatory annotations outside the UI.
CONCEPT NAME: 会话内预算. Date anchor 2026-12-08. Target dimensions 1440 x 1080 pixels, natural 4:3 desktop viewport; do not warp any text or UI.

REFERENCE ROLE: Attached actual chat screenshot defines app architecture, thin left sidebar, white main chat, light gray incoming bubbles, coral user bubbles, coral Bot eye avatar, top identity capsule and model pill, and bottom capsule composer. Preserve this existing style and typography, avoid inventing a new dashboard. The selected Bot is "CODEX监管员", model pill "deepseek-flash", sidebar has "AI Bot", "母鸡BOT", "CODEX监管员", usual Inbox and user controls. Do not show the obsolete 未读 sidebar section. Use familiar monochrome thin-line library icons.

HERO INTERACTION: The small existing circular context gauge at the right of the composer is clicked. Show ONE floating white context popover, width about 390-410 pixels, anchored immediately above the gauge in the lower-right chat area, with subtle hairline border, 14px radius and modest shadow. Keep the composer fully visible and enough surrounding chat visible to establish context. Body type 13-14px, headings 14-16px, comfortable spacing. The popover is the primary focus.

Popover top: title "上下文", small close X. Existing meter "已用约 83K / 128K" and "65%" with slim quiet progress track. Below three small existing breakdown rows: "规则与工具 16K", "历史与摘要 60K", "当前输入 7K". These sum to 83K and are approximate example values.

Below a light divider add a section "本次会话预算".
Two plain radio rows, not big cards:
unselected "跟随模型 · 自动 128K"
selected "仅此会话"
Next line a compact editable numeric input "64" with K suffix, label "上下文预算".
Small muted explanation "仅影响当前会话，下次模型调用前生效。"
One soft amber inline notice, not a large warning card: "当前内容超过新预算，将先压缩较早内容。"
Keep older full chat messages stored; do not imply clearing the chat or erasing data.
Small footer actions "取消" and black rounded "应用".
Preserve the existing optional "立即压缩" and "重新开始" actions as quiet simple rows below a separator, not prominent new CTAs.

Surrounding chat should have a short ordinary task conversation, a subtle center divider "较早的上下文摘要", generous blank space. Composer placeholder "给 CODEX监管员 发消息". No cost money charts, no new sidebar tabs, no fake safety verification. Match the real app, elegant spacing, crisp readable Chinese. Output only the single finished app screenshot.
```

## 已知容量超限初稿

```text
Create a realistic production-quality high-fidelity Chinese UI screenshot continuing the attached AI Bot AI settings screen. This is the SAME design as the reference, now showing a precise inline validation state. One primary app settings screen, no collage, no outside callouts, no decorative charts, no new design system.
CONCEPT NAME: 已知容量超限. Current date anchor 2026-12-08. Target natural dimensions 1906 x 1478 pixels (same proportions as reference); never warp or stretch UI. Preserve white/light gray surfaces, existing left navigation with AI selected, Deepseek / GLM connection list, current open Deepseek edit form, labels, empty key field, input geometry and bottom actions. Model ID remains deepseek-flash, eye stays lit blue directly left of trash.

ONLY INTENDED CHANGE OF STATE: User typed "2048" into the compact "上下文预算" numeric input with fixed K suffix, positioned between model ID input and eye icon. The exact official model context documented for this design example is 1M = 1000K; hence 2048K exceeds that known capacity.
Give ONLY this budget input a restrained red 1px validation outline. Immediately below the model row place one short clear red inline message:
"超过模型已知容量 1M，请填写不大于 1000K 的预算。"
Do not make the whole card red, do not show a toast or modal, do not clear the entered 2048.
Keep a small gray source row below it, with blue clickable source text:
"模型容量：1M · 官方资料"
and a secondary text hint:
"预算不是模型容量；更换地址或模型后重新确认。"
Do not claim live connection validation. No green verified mark, no auto-detected badge, no arbitrary API testing control.
Bottom "取消" stays enabled. Bottom "保存" is visibly disabled in soft neutral gray with appropriate text contrast. No destructive action or forced upgrade.
The default remains automatic 128K when the field is emptied, but the UI must currently show the user-entered invalid 2048K so they can correct it.
Keep all Chinese crisp and readable, preserve the existing form's spacing and label alignment. Show entire model row, source line and footer without clipping. Output a single finished screenshot of the app UI.
```

## 超限图针对性修订

```text
Refine this exact AI Bot settings high-fidelity screenshot with a surgical layout correction. Preserve its style, all connections, every field value, navigation, model row, budget 2048 K, blue eye, trash, the red inline capacity error and official 1M source. Same natural proportions, target 1906 x 1478, no collage, no callouts, no new features.
Three precise fixes:
1. The connection-name input must have a normal neutral border, not a blue focus ring, because the user is editing the invalid context-budget input.
2. The small explanatory model hint near the bottom must NOT share a line with or run underneath the Cancel / Save buttons. Put any hint in its own full-width line above the footer. It can be shortened to "每条填写一个模型 ID，按回车继续添加。" with no image-capability explanation in this error state.
3. Give the footer a distinct full-width row at least 24 CSS pixels below the hint, with Cancel and disabled Save aligned right. Expand the enclosing edit area downwards enough to fit; the following 图像 section can move further down or out of the viewport. Nothing may overlap or clip.
Keep the red error text "超过模型已知容量 1M，请填写不大于 1000K 的预算。" in restrained semantic error red, not neon. Keep "模型容量：1M · 官方资料" on its own quiet source line. Keep save disabled gray, cancel enabled. Maintain existing form typography and spacing. Output one polished corrected app screenshot.
```


## 2026-12-08 · 简化修订：会话统一跟随模型

新版仅保留模型行的预算框，去掉会话覆盖与常驻容量来源行。原图不覆盖，最终文件为model-budget-settings-simple.png。

### 简化初稿

参考：model-budget-settings.png。

Revise this existing AI Bot settings high fidelity screenshot to a simpler model-only context-budget design. This is a product mockup, not an infographic. Use the reference as the precise visual foundation: keep its white/light gray settings modal, narrow left navigation with AI selected, two Deepseek/GLM connection rows, Anthropic Messages protocol, API URL, key field, all original labels and controls, typography, strokes, rounded corners, spacing, blue active eye, black Save and gray Cancel. Keep the full composition and settings footer visible; do not crop.

Make only these requested changes to the lower model section:
1. A single model row: broad input containing deepseek-flash, then a compact 155px context-budget numeric input, then the existing blue eye button immediately followed by the existing delete button. Keep the eye to the left of delete. The budget field is the only new control in the product.
2. Label the numeric input "上下文预算". Leave its value empty and show light gray placeholder "自动 · 128" with a fixed dark K suffix inside the right edge. Align its label baseline with "模型 ID", independent from the original right-side "读取模型" and "添加模型" buttons. Let the model ID input take the width freed by the narrower budget field.
3. Preserve the original helper about entering model IDs and the blue eye meaning. Under it, use this short new helper exactly: "预算留空自动128K；使用该模型的会话统一跟随。"
4. COMPLETELY REMOVE the existing bottom row "模型容量：1M · 官方资料", its info icon and official link. Do not replace it with another row, badge, information card, pricing, advanced settings, capacity source, scope switch or dialog.
5. The bottom buttons "取消" and "保存" remain on a separate right-aligned footer row, with comfortable clear vertical spacing below helper text. Never overlap text, buttons or fields.

This new design has no conversation-level override, no per-chat budget editor, no radio group, and no separate Apply button. Only the settings model row is being shown. Maintain polished actual desktop application screenshot fidelity, legible precise simplified Chinese, and the restrained existing UI. Target the same 1906:1478 aspect ratio as the original product screen; no visual presentation chrome, no arrows, no red annotation boxes.

生成原件：C:/Users/henry/.codex/generated_images/01a234a3-382b-7a71-a36f-95d5b503baad/exec-66881031-2fb8-4d82-be3e-7f3723338ab7.png

### 恢复原有控件的修正稿（当前采用）

参考：简化初稿与model-budget-settings.png；恢复初稿遗漏的读取模型／添加模型按钮。

Correct this revised AI Bot settings mockup. Preserve this exact overall screenshot, the simplified context budget row, all its text, white gray styling and blue eye + delete, and gray Cancel/black Save footer. There is ONE omission to fix: the original "读取模型" (download icon) and "+ 添加模型" pill buttons must appear in the model section again. Restore both original light-gray buttons at the upper-right of the model section ABOVE the model input row. Use the second reference as evidence for their styling and position. Do not remove or change any other fields or navigation.

Give the model section a clean header row: "模型 ID" on the left, "读取模型" and "+ 添加模型" on the right. Below the header put the existing long deepseek-flash input, compact budget input with its label "上下文预算", fixed K suffix and gray "自动 · 128" placeholder, then blue eye and delete. The budget label must not collide with the model header or those buttons; add a little vertical space before the inputs if needed. Budget field only about 170px wide in the 1424px screenshot, model ID uses remaining space. The two helpers below the input row remain: original model ID / eye explanation, then "预算留空自动128K；使用该模型的会话统一跟随。". Keep footer buttons safely below both helpers, extending the card downward slightly if needed. Keep all controls and footer fully visible.

No capacity information/source row, no radio buttons, no conversation options, no Apply button, no new info panels, no red annotations. This is a precise high fidelity desktop UI correction, not a redesign. Render crisp legible Chinese.

最终生成原件：C:/Users/henry/.codex/generated_images/01a234a3-382b-7a71-a36f-95d5b503baad/exec-ac9cdf5f-0e63-4830-8865-5ed0b2741e39.png
