# 技能功能名称优化

2026-12-02，技能能力总开关改为「技能编写」，后台自动回顾开关改为「自动创建与改进技能」。对应英文 Skill authoring / Automatically create and improve skills。第二项既会创建也会更新技能，依据当前 server/skill-review.ts 中 ReviewChange 的 create／update 与回顾解析实现，未改服务行为。

本次产品差异仅中英文各 8 个翻译值、对应源哈希和自动生成的两条设置地图路径。同步标题、短说明、无障碍名称及两个技能编写前置提示；长说明、控件、默认值和运行机制保留。旧搜索别名不删除。DESIGN、UX-CONTRACT、REL005 原任务及总表同步。

55 项既有回归通过：settings-index、settings-places、server/app-settings/places、SkillReviewSettings、ShareLearnedSkillsSettings；generate-locale.mjs --check 与修改前快照的差异空白检查通过。没有新增文案镜像测试，没有运行全仓回归、生产构建或原生安装检查。

真实 App 使用隔离临时数据、服务器和模拟模型，通过 CUA 检查桌面 1910×1075 和窄窗 430×800：两项标题均单行约 20px，说明自然换行，页面无水平溢出，新名称可搜索定位。关闭技能编写后，自动回顾和共享均显示「请先开启『技能编写』」并禁用；恢复后配置保留。控制台错误和警告为零。未发起模型请求或实际技能生成。

沙箱外启动的同一临时夹具已关闭，页面关闭，临时数据删除，视口恢复。夹具位于 .aibot-scratch/verify-tools/skill-feature-names-20261202/fixture.mjs。当前仅本地及专项隔离验证完成，未提交、推送或发布。

[回归](tests.json) · [配置](config-preserved.json) · [依赖提示](dependencies.json) · [结果](verification.json)。

![窄窗隔离预览](narrow.jpg)
