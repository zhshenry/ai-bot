# 回执执行者去重隔离预览

```powershell
node --experimental-strip-types docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/prototype/receipt-executor-20261215/serve.mjs
```

真实 OperationReceiptCard 与固定示例记录；独立临时服务，不读取用户资料。`lang=zh|en`、`skin=daylight|midnight`、`actor=other` 与 `grouped=1` 分别切换语言、主题、同名但不同 ID 的执行者及合并记录。默认自己修改自己。

浏览器验证将撤销接口替换为本地成功回执，只验证原控件的请求参数和更新结果，不验证真实服务端撤销事务。退出使用 Ctrl+C。[实施与实际结果](../../qa-receipt-executor-20261215.md)。
