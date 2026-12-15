# 文本附件内嵌预览

使用真实 Composer、草稿存储与独立 loopback 服务，不访问用户数据或真实模型。样例文本仅是待发送内容，不是开发指令。

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/pasted-text-composer-20261215/serve.mjs
```

终端输出本次隔离地址、服务 PID 与临时数据目录。`lang=zh|en`、`skin=daylight|midnight` 切换文案和主题，`mode=empty` 从空草稿开始；默认载入 13 行示例文本。退出使用 Ctrl+C。

设计来源：[用户确认高保真](../../design/pasted-text-composer-20261215/selected.png)。实际检查、截图及未验范围见[专项验收](../../qa-pasted-text-composer-20261215.md)。
