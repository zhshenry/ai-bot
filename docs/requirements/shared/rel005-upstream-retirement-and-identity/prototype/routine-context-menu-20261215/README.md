# 例行任务右键菜单隔离预览

在项目根目录运行：

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/routine-context-menu-20261215/serve.mjs
```

使用命令打印的 `/__routine-context-menu.html` 地址。参数 `lang=zh|en`、`skin=daylight|midnight`，以及 `unreadable=1`、`finished=1` 分别检查语言、主题、不可写和已完成状态。

实际 `OverviewRoutines`、原任务编辑器、菜单配方与 Store 上下文参与渲染。任务数据为合成夹具；暂停／继续及删除仅更新本页面的夹具数组并记录原 Action，不写入真实例行任务或个人资料。编辑器只验证打开、取消与返回，保存／真实任务执行不在本页面验收范围。配置读取代理到 `launchVerificationServer` 创建的一次性服务。Ctrl+C 关闭预览及其隔离服务。
