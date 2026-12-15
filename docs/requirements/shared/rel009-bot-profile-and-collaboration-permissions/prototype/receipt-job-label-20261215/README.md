# 资料更新回执隐藏职务

```powershell
node --experimental-strip-types docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/prototype/receipt-job-label-20261215/serve.mjs
```

复用[此前回执夹具](../receipt-executor-20261215/preview.tsx)中的真实 OperationReceiptCard：Bot 数据明确保留「Codex 任务看守」职务，更新回执身份区不再展示。`lang=zh|en`、`skin=daylight|midnight`、`actor=other`、`grouped=1` 参数继续可用。

本入口为独立前端夹具，不启动产品后端、不代理 API 或访问用户资料。浏览器撤销由本地测试拦截，仅验证控件、请求参数和状态，不代表真实服务端撤销事务。首轮后端夹具启动失败原件及[实际结果](../../qa-receipt-job-label-20261215.md)单独保留。退出使用 Ctrl+C。
