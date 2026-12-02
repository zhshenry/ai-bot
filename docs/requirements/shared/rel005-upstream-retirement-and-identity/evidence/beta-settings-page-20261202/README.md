# BETA 设置独立页

2026-12-02，在「关于」之前新增 BETA 设置页，集中四项现有抢先功能：Chrome 控制引擎、机器人自行编写技能、自动学习技能、共享学到的技能。原运行环境和 Bot 默认页不再重复显示这些入口；常规浏览器总开关、代理及配置仍在运行环境。

复用已有设置组件、配置与保存方式，没有增加开关或改变默认值。团队普通成员仍不显示浏览器引擎管理项，远程客户端仍不显示这些设置；技能依赖与共享范围沿用。搜索、旧 experimental 入口、Bot 设置地图和中英文标题同步。DESIGN 与 UX-CONTRACT 已更新。

## 实际检查

- 原有 7 文件修改前 73/73，修改后 77/77；服务端设置地图另有 5/5。最终合并执行 8 文件 **82/82** 通过。只更新现有导航、查找和权限断言，并新增四条搜索表格用例。
- node node_modules/vitest/vitest.mjs run src/components/settings/settings-index.test.ts src/components/settings/settings-places.test.ts src/components/settings/SettingsNav.dom.test.ts src/components/SettingsModal.search.test.ts src/components/BrowserSettingsRows.test.ts src/components/ShareLearnedSkillsSettings.test.ts src/components/SkillReviewSettings.test.ts server/app-settings/places.test.ts。
- node node_modules/typescript/bin/tsc -b --pretty false、修改 TypeScript 文件的严格 Oxlint、node scripts/generate-locale.mjs --check 均退出 0。首次类型检查发现漏填 BETA 的导航归属，补齐后重跑通过；初次日志一并保留。
- 修改前快照对比的差异空白检查通过；新页面无尾空白，两个语言目录的实际差异均仅新增 settings.page.beta，翻译源哈希吻合。未运行全仓回归、服务端全量类型、生产打包或原生安装验收。

## 隔离界面验收

使用真实 App 源代码、临时服务器与数据目录、本地模拟 Pi 模型，通过 CUA in-app browser 验证；没有向模型发送消息，也未连接或修改用户正式应用数据。脚本在工作区 .aibot-scratch/verify-tools/beta-settings-page-20261202/fixture.mjs。

- 桌面 1910×1075：BETA 位于关于之前，四项原设置全部显示；浏览器预览因没有原生桥接而不显示灵动岛，原生上下文导航顺序由组件测试覆盖。
- 关闭机器人编写技能后，自动学习和共享禁用；刷新并重新打开，关闭状态保留。恢复开启后，依赖设置恢复可用，原共享「询问」与自动学习关闭值保留。
- 原运行环境保留内置浏览器总开关且无引擎重复项；Bot 默认页不再出现抢先技能项。Chrome／自动学习搜索均标注 BETA，并能打开其实际区块。
- 实际 430×800 窄窗无水平溢出，三个技能项与浏览器开关全部可见；设置返回列表仍有 BETA，Enter 可打开。最终浏览器搜索锚点使用带尺寸的分组，桌面和窄窗复验通过。
- 浏览器错误和警告为零。关闭前实际读取临时配置，六项跟踪设置与初值相同。Chrome 控制引擎没有实际切换或下载，其保存、禁用及错误行为复用并通过既有组件回归。

沙箱内预览最初无法从浏览器访问；获批在沙箱外启动同一隔离服务后完成验证。最后临时页面与服务已关闭，数据目录已删除，临时视口已恢复。

[最终回归](tests-final.json) · [配置保留](config-preserved.json) · [桌面测量](desktop-final.json) · [窄窗测量](narrow-final.json) · [汇总](verification.json)。

![BETA 桌面隔离预览](beta-desktop.jpg)

![BETA 窄窗隔离预览](beta-narrow-final.jpg)

当前仅本地实现及专项隔离验收完成，未提交、推送或发布；REL005 其余待验收与发布门禁保持原状态。
