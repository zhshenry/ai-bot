# REL026 证据

2026-12-23 在隔离 fixture 的真实渲染里截取。数据目录是临时的 `.aibot-scratch/tmp/aibot-verify-data-*`，页面语言中文、皮肤 Daylight，窗口 1000 × 1500（窄窗为 460 × 1400），设备像素比 1。截图中的人名、账号和路径都来自 fixture。

`02`、`50`、`51` 三张里「更新」「⋯」和连接器状态行用的是只在渲染进程里替换的目录接口：隔离 fixture 没有连接器源，无法真实安装。替换脚本随 `.aibot-scratch/rel026/stub-catalog.js` 留在忽略目录，不在仓库里；更新弹窗和菜单的打开、取消是真实点击。

## 浅色

| 截图 | 内容 |
| --- | --- |
| [01-workbuddy.png](01-workbuddy.png) | WorkBuddy：应用名下「2 种连接方式 · 未连接」，两个块默认展开，桌面客户端带唯一的实心「连接」 |
| [02-workbuddy-connector.png](02-workbuddy-connector.png) | WorkBuddy：块头行尾「更新 · 连接 · ⋯」，副标题写「连接器 v1.0.0 → v1.0.1」 |
| [03-workbuddy-fold.png](03-workbuddy-fold.png) | 收起「命令行工具」后「桌面客户端」仍展开 |
| [04-workbuddy-row-open.png](04-workbuddy-row-open.png) | 展开「每日签到」行，块头悬停底色铺满整行 |
| [05-trae-cn.png](05-trae-cn.png) | TRAE CN：无「连接范围」，每日签到和桌面会话各自成行 |
| [06-claude-code.png](06-claude-code.png) | Claude Code：命令行与桌面端内置引擎两个块，「能做什么」合成一行 |
| [07-grok-build.png](07-grok-build.png) | Grok Build：「来源」行选择运行程序 |
| [08-weixin.png](08-weixin.png) · [09-weixin-qr.png](09-weixin-qr.png) | 微信：登录方式行；扫码等待时显示二维码、「取消登录」和「等待扫码」 |
| [10-qq.png](10-qq.png) · [11-feishu.png](11-feishu.png) · [12-feishu-manual.png](12-feishu-manual.png) | QQ、飞书扫码连接、飞书手动配置（App ID 行带「开发者后台」） |
| [13-welink.png](13-welink.png) · [14-codehub.png](14-codehub.png) | WeLink 的命令行工具与应用版本成行；CodeHub 拆成「CodeHub CLI」和「已保存的站点」 |
| [15-email.png](15-email.png) · [16-github.png](16-github.png) | 邮件、GitHub |
| [17-officeace.png](17-officeace.png) · [18-codeai.png](18-codeai.png) | OfficeAce、CodeAI |
| [60-list-zh.png](60-list-zh.png) | 应用列表，本项未改 |

## 连接器

| 截图 | 内容 |
| --- | --- |
| [50-update-confirm.png](50-update-confirm.png) | 点块头的「更新」后弹出更新确认，两个块都保持展开 |
| [51-connector-menu.png](51-connector-menu.png) | 点「⋯」打开管理菜单：检查连接器更新、停用、重新安装、卸载 |

## 窄窗（状态卡 362px）

[20-workbuddy-narrow.png](20-workbuddy-narrow.png) · [21-trae-cn-narrow.png](21-trae-cn-narrow.png) · [22-feishu-manual-narrow.png](22-feishu-manual-narrow.png) · [23-weixin-qr-narrow.png](23-weixin-qr-narrow.png)

块头分两行：标题行和操作行。行内操作落到值的下方，引导线内缩到 46px。

## 深色（Midnight）

[30-workbuddy-midnight.png](30-workbuddy-midnight.png) · [31-trae-cn-midnight.png](31-trae-cn-midnight.png) · [32-weixin-midnight.png](32-weixin-midnight.png)

## 英文

[40-workbuddy-en.png](40-workbuddy-en.png)：标签列 124px，`Status`、`Path`、`Sign-in`、`Local configuration` 完整显示。这张取自较早一轮 fixture，版式与最终一致。

## 测量

在页面里读取的计算值，窗口 1000px，状态卡内宽 712px。

| 项目 | 结果 |
| --- | --- |
| 块头悬停底色宽度 | 712px，等于块宽 |
| 功能行头悬停底色宽度 | 712px，等于卡片内宽 |
| 悬停底色 | 墨色 5% |
| 引导线 | 两个块都有；行的外面再包一层容器时同样画出 |
| 「更新」「连接」高度 | 22px |
| 「⋯」 | 24 × 24px，图标 16px |
| 「能做什么」行距 | 标题到首行 21px，行间 58px，到下一节标题 33px，与原型一致 |
| 标签列 | 中文 76px（值从 150px 起），英文 124px（值从 199px 起） |
| 窄窗块头 | 两行网格，内边距 `8px 12px 10px 16px` |
| 窄窗值行 | 内边距 `4px 16px 4px 46px`，操作在第 2 列 |
| 独立折叠 | 真实点击：`workbuddy:false, cli:true`，再点后 `workbuddy:true, cli:false` |
| 连接器操作 | 点「更新」和「⋯」后两个块都保持展开 |
