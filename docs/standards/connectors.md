# 应用与连接器

所有应用和连接器都遵守以下规则，包括新增接入方式、修复、升级和迁移。

1. 按应用组织源码和展示，按接入方式独立标识、打包、授权和更新。会话、签到等能力分别授权。保留原 ID、别名、账号范围和任务绑定。
2. 优先通过已有接口独立发布。包内容变化必须提高包版本，禁止同版换包。仅换址、续签或撤销时更新签名目录并递增序号。涉及宿主逻辑、共享界面、权限边界或新接口时同时评估主程序发版。主程序、接口、包和外部依赖分别管理版本。
3. 首装和更新前确认。保留存量连接、有效授权、任务、CLI 和客户端。新增权限、失效授权或要求重授权的动态来源须重新确认。禁止跨账号或来源自动重绑。更新失败保留仍可信的旧版，撤销后禁止使用。
4. 公网和内网独立签名、分发和验证，禁止互相回退。公网从 `connector-sources/apps/` 构建，按授权发布到 `ai_bot_connectors`，保留旧目录兼容。企业源码保留在独立的 `ai_bot_enterprise_connectors`。通用仓 `ai-bot` 的 `connector_pages` 保留 README.md、SUMMARY.md、book.json，只替换三个签名 JSON。包放 OpenX Release。密钥、凭据、源码和签发状态不得进入清单分支。详见 [REL007](../requirements/shared/rel007-domestic-app-catalog-and-im-channels/spec.md#openx-pages-与-release)。

## 开发交接

在[交接输入](../operations/release.md#开发交接与自动接续)中增加 `connectorImpact`。列出应用、接入 ID 和版本变化，说明权限、存量升级验证及实际发布和安装情况。共享逻辑可写适用范围。示例为假设的包更新。

```json
{
  "connectorImpact": {
    "targets": "示例应用 demo-cli 1.0.0 → 1.0.1",
    "distribution": "package",
    "host": false,
    "permissions": "权限不变",
    "upgrade": "旧版升级保留账号和任务，失败保留旧版，隔离验证通过",
    "verification": "包待发布，真实下载和安装待验"
  }
}
```

`distribution` 取 `none`（无需分发）、`catalog`（仅目录）或 `package`（包和目录）。`host` 表示是否需要发布主程序。交接工具检查常见路径与声明，其他位置的应用改动也须主动填写。评审时核对实际权限、兼容性和测试证据。交接通过不授予发布权限。
