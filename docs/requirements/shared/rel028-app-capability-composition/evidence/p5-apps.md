# REL028 P5 应用、授权与技能验证

2026-12-27。使用临时签名的差旅应用、两个虚构 Bot 和隔离目录。使用项目 React 组件、Vite、正式管理接口和真实 Chrome，未连接个人服务。夹具将应用详情和两个 Bot 的技能切换入口并列呈现，便于交叉核对。正式入口分别位于应用详情与 Bot 技能设置。

## 可核对的结果

- [浅色宽屏](p5-light.png)中两种方式共用同一账号，只有网页版可查询，查询项显示半选。两个可更新组件只计一个应用。
- [确认框](p5-review.png)初始未选中，取消后权限保持原样。再次仅选中一项才写入对应 Bot、应用、连接方式、账号实例、能力。授权接口同时核对包摘要、账号与原授权。普通勾选和取消、快捷档及按连接方式操作复用相同判断。
- [深色窄屏](p5-night.png)显示独立浏览器分区、连接方式、账号与逐项授权。切换到另一个 Bot 后看不到本 Bot 的个人副本，切回再恢复官方版本成功。
- [英文窄屏](p5-narrow-en.png)核对布局。点击应用级全部更新并确认后，两个待更新组件升级，三个组件均为 1.1.0。语言切换不翻译签名包自己提供的内容。
- [宿主与接口回归](../../../../../server/connector-packages/app-presentation.test.ts)覆盖同账号合并、不同账号拆行、只读账号、默认账号变更、失效目标、精确授权和补丁升级。新版本预览在内存中校验包、比较能力差异，不在确认前安装。后台检查只读取目录，进入更新预览后按需读取候选包。版本、来源或预览发生变化时重新检查。
- [界面回归](../../../../../src/components/ManagedPermissions.dom.test.ts)覆盖三种入口、确认前默认全不选、取消完整使用不写入、过期恢复与改绑。真实服务的登录仍由用户在原服务完成，恢复绑定不替用户输入凭据。授权不代表已通过远端身份核验。

## 执行记录

本地专项联合运行 15 个文件 136 项通过，另有新增界面回归 2 项通过。涵盖 P3 审批及域名、P4 实窗与固定表单、P5 应用权限及计数、现有升级弹窗和隔离服务。日志位于本地 `.aibot-scratch/verify-evidence/rel028-p45-all.log`、`rel028-dom1.log` 及 `rel028-vis4.log`。测试机为测试进程临时追加 Git 的 OpenSSL 目录。

```powershell
node scripts/generate-locale.mjs --check
node node_modules/vitest/vitest.mjs run server/connector-packages/app-presentation.test.ts src/components/ManagedPermissions.dom.test.ts src/lib/connector-updates.test.ts src/components/BatchUpgrade.dom.test.ts
```

P1、P2 既有记录保留原验证时点。P2 验收先核对 6 份独立脚本 54 项及 31 套 578 项回归。初次交接发现并行工作区依赖缺失，后续两次出现不同共享套件超时，均保留日志。电脑排队恢复用例 T7 单独复跑通过。阶段交接使用同一隔离工作树的最终依赖快照，分别生成回执。以实际成功的 receipt.json、校验摘要及对应日志为准。

完整 Windows 八分片、正式安装或升级、真实内网部署、目录签发及发布均不属于上述本地验证。
