# Token 用量高保真提示词

日期：2026-12-07。内置 Image Gen；一套方案，一个主界面。参考为本目录 `reference.png`。图中 Bot 与模型分配为演示数据。

```text
Create a realistic, production-quality high-fidelity desktop UI mockup for the EXISTING AI Bot application. This is ONE proposed design direction, not multiple alternatives. Use the attached screenshot as the exact product visual reference, not as something to display inside the UI. Use case: ui-mockup.

TARGET: 1884 x 1166 pixels, same natural aspect ratio and viewport as the attached source. Output only the flat app screenshot, edge to edge, no device, browser chrome, perspective, decorative presentation background or explanatory side panels. Do not stretch or squash any UI.

BRIEF: Improve the existing Chinese Settings -> Token 用量 page in two ways: auto compact K/M number notation, and a nested Bot -> actually used model usage breakdown. Keep the existing AI Bot light settings shell and its visual system. Do not invent extra features. No charts, financial prices, budgets, export buttons, colorful dashboard tiles or billing panels. Use the same generous whitespace, neutral white/off-white surfaces, charcoal headings, muted gray secondary text, thin hairline dividers, rounded shared settings groups, Lucide-style thin icons and clean Chinese sans typography as the reference.

LEFT SIDEBAR: Keep the same approximately 428px wide sidebar, vertical divider, 搜索设置 search field with / hint, and all navigation entries exactly as the source: 通用, 外观, 灵动岛, 键盘快捷键, AI, Token 用量, 消息渠道, Bot 默认与规则, 运行环境, 数据与备份, 保险库, BETA, 关于. Highlight Token 用量 in the same soft gray rounded row. Keep the top-right close X.

RIGHT PAGE LAYOUT:
- Content begins around x=495 and has about 1245px width. Title Token 用量 at the upper left. Refresh pill at the upper right, labeled 刷新. The group title Token 消耗 and subtitle 当前工作区已记录的用量，单位均为 Token。 use the same hierarchy as the reference.
- Preserve the current THREE OVERVIEW ROWS together in ONE shared rounded white group, separated by fine horizontal rules. Compact them just enough to leave room for the new breakdown below, without crowding.
- Each row: left period name, below it small secondary input/output/cache summary; right a large bold compact total, tabular digits. EXACT overview content:
  今日       total 505.19K
  subtitle 输入 501.39K · 输出 3.81K · 其中缓存输入 432.13K
  本月       total 6.32M
  subtitle 输入 6.24M · 输出 83.29K · 其中缓存输入 4.9M
  累计       total 6.38M
  subtitle 输入 6.3M · 输出 83.52K · 其中缓存输入 4.9M
- Below overview, small muted line 更新于 2026年12月7日 11:29 on the left. On the right, equally subtle K = 千 · M = 百万.
- A small restrained tooltip near 6.32M may show the exact value 6,324,798 Tokens if it fits without obscuring any content. Otherwise omit the tooltip, never obscure the data.

NEW BREAKDOWN SECTION BELOW:
- Heading Bot 与模型用量. Right-aligned small neutral segmented period control 今日 | 本月 | 累计 with 本月 selected. This control filters only the breakdown; the three overview totals remain visible.
- One grouped list with thin dividers, NOT nested cards. First Bot expanded, two others collapsed. Rows should have familiar small Bot avatars, name and chevron left, subtotal right.
- Expanded Bot header: CODEX监管员, muted 2 个模型, total 4.28M. A discreet small red AI Bot mascot avatar is fine. Expanded content is an INDENTED CLEAN DATA TABLE with aligned columns:
  模型                 输入        输出       其中缓存输入      总量
  deepseek-flash       3M          40K        2.6M             3.04M
  glm-4.6              1.22M       22K        1M               1.24M
- Model names align left; all numeric columns align right with tabular digits. Total column has slightly stronger weight. No extra chips or action buttons.
- Collapsed second Bot row: 文案助手, muted 1 个模型, subtotal 1.8M, small blue avatar, chevron right.
- Collapsed third Bot row: 研究助手, muted 1 个模型, subtotal 244.8K, small green avatar, chevron right.
- This is one cohesive settings section, not a standalone analytics dashboard. Fit all three Bot headers and the first Bot's two model rows in the image at readable sizes.
- Bottom small gray footnote: 总量 = 输入 + 输出，缓存输入已包含在输入中。日期按 Asia/Shanghai 统计。
- Also clearly but quietly label the mock at the bottom: 方案示例 · Bot 与模型分配为演示数据.

DATA / PRECISION: K=1,000 and M=1,000,000. No more than two decimal places; omit trailing zeros. Keep the literal numeric strings above exact. The Bot subtotals are invented examples adding up to the monthly total 6,324,798; do not imply live account data. The original overview numbers come from the supplied screenshot.

CURRENT DATE ANCHOR: 2026-12-07 Asia/Shanghai. Preserve the source as-of time 11:29. No other dates.

CRAFT: Maintain the screenshot's native settings appearance, clean alignment, subtle rows, readable typography, normal line height and calm surface hierarchy. No clipped labels, no overlapping elements, no extravagant color or new sidebar entries. The new hierarchy and compact numbers should be the clear, credible focus of a production-quality Chinese UI review.
```
