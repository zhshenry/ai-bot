# 共享记忆与外部触发任务回执 · 设计对照

final result: passed

## 视觉依据与环境

- 已选图稿：REL005 design/shared-memory-and-webhook-receipts-20261209 下两张 PNG，原件均为 1487×1058；同一概念左右分别为默认与展开状态。
- 实现：隔离真实 App，1280×900／390×844，deviceScaleFactor 1。正文卡片 CSS 宽度分别为 560／358px，圆角 26px、内边距 16px；中文浅色、英文深色均有实际截图。
- 四张 comparison-*.png 把实际图稿的对应卡片区域与真实组件放入同一比较输入。图稿局部按 686px 的区域缩放至 560px，实施截图保持 1 CSS px = 1 image px；所有裁剪只用于浏览器比较页面，不改写原始图稿。
- 主视图见 memory-default-zh.png、webhook-default-zh.png；聚焦比较为 comparison-memory-default.png、comparison-memory-expanded.png、comparison-webhook-default.png、comparison-webhook-expanded.png。实际状态与内容、语言、主题和卡片宽度对应；不把生成式画板的页面留白当成产品布局。

## 对照迭代

首次实际对照发现两项 P2：Webhook 字段按纵向堆叠而非图稿的标签／值两列；原始记录使用浏览器默认左侧三角而非右侧展开箭头。原截图与当时组件保留在 attempt-2-before-visual-fix。

已改为两列语义 dl 行、右侧 ChevronDown 折叠入口，并重新完成同一真实服务的保存／修改／撤销及所有截图。第二轮组合输入已逐张查看：两项 P2 已消除，无剩余 P0／P1／P2。fixture 的 Bot 颜色设为蓝色来对齐示例状态；产品仍读取真实 Bot 的头像与颜色。

## 五项表面检查

| 表面 | 结果 |
| --- | --- |
| 字体与层级 | 沿用产品字体，标题 16px、目标 15px、正文 14px、来源 12px；对照中图稿像素文字略大，按设计稿明示的现有组件规范实施，未把生成画板像素当作 CSS 规格 |
| 布局与间距 | 560／358px 卡片、26px 圆角、16px 内边距，默认高度随内容变化，详情两列；窄窗 0 横向溢出，512 字记忆在受限详情区完整可读 |
| 色彩 | 复用主题 surface、hairline、ink、success、warning；新增事件仅淡色 mark，已撤销去除成功含义，浅深色均检查 |
| 资产 | 复用产品 BotAvatar 和既有 Lucide 图标，无新占位插画、重绘头像或生产图片依赖 |
| 文案与内容 | 保留图稿的结果／目标／范围／撤销／详情与原始记录；记忆类别使用现有“决策”而非新增“决定”，日期来自真实消息，Webhook 不混入日程或运行成功文案 |

## 行为证据与边界

详情 Enter／点击展开，阅读区 Escape 收起并返回按钮；展开原始记录等于该次 subtitle。真实撤销恢复共享记忆和 Webhook 更新／暂停／恢复／删除前的服务状态；后续修改引起的真实 409 均只在原卡提示，历史正文不被实时资料覆盖。

主页面 identity、有效正文与无 Vite 覆盖层通过；pageerror 为空。控制台只有 fixture favicon 404 及两次明确制造的版本冲突 409，原记录在 ui-checks.json。共享记忆非管理角色隐藏撤销、无 revision／无恢复依据以及立即运行不提供撤销，由 DOM 与纯逻辑用例验证。

末尾语义复核补齐“全部事件收窄到指定事件不显示绿色新增”，15 项 DOM／解析复验通过。随后的实窗补验曾遇到三条本机资源 ERR_NETWORK_CHANGED，保留 attempt-3-network-change 原始错误及日志，未过滤或放宽控制台断言；最终独立新夹具结果见 ui-checks.json。

另一次补验发现夹具的可见性探测使用卡片顶端坐标，长卡顶端被固定栏遮住时会重新点击 Bot 导航，使详情收起。attempt-4-preview-navigation 保留原工具、错误及截图；探测改用未被固定栏遮住的卡片可见区域，仍核对命中实际卡片，未改产品详情或撤销逻辑，保留冲突后完整正文断言。

P3／既定差异：生成图稿的文字和留白放大比例没有作为生产像素要求，实际使用现有卡片规范，因此更紧凑；不宣称像素逐点相同。完整 Windows 候选、安装版和屏幕阅读器实测另计，整合校验边界以实施验收、独立完整检查和失败交接原件为准。
