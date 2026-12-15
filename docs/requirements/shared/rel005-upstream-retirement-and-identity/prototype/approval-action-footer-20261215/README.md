# 授权卡操作栏隔离预览

项目根目录启动：

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/approval-action-footer-20261215/serve.mjs
```

只运行临时服务和实际审批组件。页面使用本地夹具记录 dispatch，并模拟回显允许／拒绝／取消状态，不向真实服务提交授权。支持 `?lang=zh&skin=daylight`、`?lang=en&skin=midnight` 和 `&records=1`。记录场景使用独立的虚构路径；Ctrl+C 关闭临时服务。此预览不证明真实电脑权限已授予或真实任务已停止。
