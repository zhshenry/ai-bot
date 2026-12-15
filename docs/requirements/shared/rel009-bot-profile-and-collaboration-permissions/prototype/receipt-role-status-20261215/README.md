# 角色设定更新提示预览

```powershell
node --experimental-strip-types docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/prototype/receipt-role-status-20261215/serve.mjs
```

复用本需求已有真实回执组件夹具，短角色设定修改也显示「角色设定已更新」，全文在详情中。`lang=zh|en`、`skin=daylight|midnight`、`actor=other` 和 `grouped=1` 参数保留。

使用标准 mountPreview 前端夹具，所有 API 请求在夹具中拒绝；撤销由浏览器测试拦截，只验证原请求参数和状态，不代表后端事务。工具的回环占位地址不是已运行的产品后端，不读取用户数据。实际记录见[专项验收](../../qa-receipt-role-status-20261215.md)。
