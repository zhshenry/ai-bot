# AI Bot 更新与公告发布规范

更新页面只发布 AI Bot 自己的版本和产品公告。上游 OpenMausBot 的版本记录、推广、云服务活动和迁移公告不作为 AI Bot 的发布历史。

## 页面格式

沿用现有 `AnnouncementsPage` 与 `ReleaseRow`，不另建列表或样式。

1. 按发布日期倒序，每个版本一行，左侧为火箭图标。
2. 日期按当前语言显示，使用真实发布日期；同一记录的日期按 UTC 格式化。
3. 标题沿用本地化的 `What's new in {version}`。
4. 摘要取前两条改动的首句或粗体主句，保持简短。
5. 「查看全部更改」默认收起，展开后显示分组标题和改动列表；再次点击收起，保留键盘操作与 `aria-expanded`。
6. 「当前版本」只标在实际运行的版本上；将来有自己的已下载更新时，继续沿用现有重启更新入口。
7. 没有 AI Bot 发布记录时显示现有空状态，不把上游条目改名，不用本地开发日期冒充发布时间。

## 版本数据

[`announcements/releases.json`](../announcements/releases.json) 是随包的版本历史，JSON Schema 在同目录的 `releases.schema.json`。

| 字段 | 约定 |
| --- | --- |
| `version` | 数据格式版本，固定为 `1` |
| `updatedAt` | 此文件实际更新的 ISO 8601 时间；编辑后向前推进 |
| `releases` | 最多 20 个已发布版本，新版本在前；尚未发布时为空数组 |
| `releases[].version` | AI Bot 自己的三段式版本号，与实际发布一致 |
| `releases[].date` | 真实发布时间，包含时区 |
| `releases[].sections` | 分组列表，每组有 `title` 和 `items` |

每个版本最多 16 组，每组最多 40 条。组标题不超过 60 字符，每条不超过 600 字符。条目只使用纯文本、`**粗体**` 和行内代码；不嵌入 HTML、图片或外链。首两条写最值得用户知道的变化，后续写具体行为与修复。

### 发布步骤

1. 先确认 AI Bot 版本已实际发布；未发布的改动不进入版本历史。
2. 用 Markdown 编写本版本说明：`### 分组标题` 和 `- 改动条目`。推荐每条先写短的粗体主句，再补充细节。
3. 运行现有脚本，参数替换为本次版本、说明文件和实际发布时间：

   ```text
   node scripts/release-notes-feed.mjs <version> <notes.md> --date <ISO发布时间>
   ```

   脚本更新 `announcements/releases.json`，同版本替换、按版本倒序，并保留最新 20 条。
4. 检查差异并运行 `node scripts/check-announcements.mjs`。
5. 在随包应用中检查日期、摘要、展开内容和当前版本标记，随 AI Bot 自己的构建分发。

## 非版本公告

本产品公告使用 [`announcements/announcements.json`](../announcements/announcements.json) 的 `cards`，同目录 JSON Schema 保留原有校验。只填 AI Bot 自己的内容；每条使用稳定且唯一的 `id`，修改时推进文件的 `updatedAt`。没有公告时保持 `cards: []`。

公告继续使用现有受众规则、本地化字段、原生按钮动作和已读记录，不执行 HTML 或脚本。独立公告不作为版本发布记录。

## 数据来源与缓存

AI Bot 当前没有配置自己的远程公告源。`ANNOUNCEMENTS_URL` 与 `RELEASES_URL` 为 `null` 时，服务端只读取本产品随包文件，不下载上游文件，不读取或改写 `providers/announcements/` 下的旧远程缓存。清空的上游记录不能因刷新、重启或较新的旧缓存恢复。

本地公告仍由 `GET /api/announcements` 交给页面。`OMB_DISABLE_ANNOUNCEMENTS=1` 保留为整体禁用入口；不要通过启用上游 URL 来给 AI Bot 补充历史。

## 验证入口

- `node scripts/check-announcements.mjs`：版本、公告数据和 Schema 校验。
- `scripts/release-notes-feed.test.mjs`：新增、替换、排序和格式清理。
- `server/announcements/ai-bot-history.test.ts`：只用本产品内容、忽略上游缓存、不联网及 API 空历史。
- `src/lib/announcement-history.test.ts`：时间排序与已读状态。
- `src/components/announcements/AnnouncementsPage.test.ts`：空状态、本地化、展开、当前版本和更新操作。
