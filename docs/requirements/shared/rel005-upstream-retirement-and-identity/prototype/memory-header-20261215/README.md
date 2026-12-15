# 记忆标题区隔离预览

从项目根目录执行：

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/memory-header-20261215/serve.mjs
```

只创建临时 Bot 和长记忆，通过实际 StoreProvider、概览、记忆编辑页及共享弹窗检查标题区说明。输出临时地址，支持 `?lang=zh&skin=daylight`、`?lang=en&skin=midnight`。在概览点击「记忆」；滚动正文时说明保持在 Bot 名称下方，正文不再重复。Ctrl+C 关闭服务并清理夹具，不连接用户数据。
