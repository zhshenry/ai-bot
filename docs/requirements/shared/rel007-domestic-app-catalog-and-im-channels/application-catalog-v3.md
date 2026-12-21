# REL007 按应用组织连接器

2026-12-22 · 开发版。沿用「应用」入口，见[原型](prototype/application-connections.html)、[实测截图](evidence/application-catalog-v3/workbuddy.png)、[验收](qa.md#按应用组织连接器)。原型中的服务、版本和登录人是虚构示意。

## 用户体验

搜索和业务分类保留。已连接和可更新按应用计数，一个应用两种方式都可更新只计一次。既有单来源应用保留原详情。多来源产品在状态区列出各方式，当前选择决定上方按钮管哪一个包。安装前展示版本、大小、变更并要求确认。已安装直接进入连接流程。更新也需确认，失败保留当前版，不提供手动回退。

WorkBuddy 的命令行工具与桌面客户端单独连接。桌面端的签到、读取会话、控制各自授权，控制依赖读取，只有签到时显示部分连接。其他产品保留实际支持的功能。产品不是授权主体。已有 CLI、账号、会话、桌面安装和 Bot 授权沿用原身份，未托管的旧连接不强制补装。Grok Build 保留原 Cursor 别名。新包不得把旧任务自动切到另一来源。

管理端按应用归档。展示名称采用命令行工具、桌面客户端、MCP 服务、网页版、开放接口、本地服务。当前没有自定义应用入口、跨应用技能市场或任意第三方脚本执行。原有 MCP 服务器配置继续独立管理。

## 分发

- 公网主仓的 [connector-sources/apps](../../../../connector-sources/apps) 保存 23 个产品的 30 套原始输入。每项 app.json 声明 id、name、description、category、connectors。后者是 id 和 type 的数组。独立代码放 connectors/类型/package.json 及原有 adapter.js。产品重命名不能改变连接器 ID。命令行与桌面可独立发版。不得把整个源码树拷入公网分发仓。
- 保留 dist/connectors.json 的 27 项旧集合与 connectors-v2.json 的 30 项扩展集合。已撤销包从对应集合移除。主程序按原目录加载原生连接和固定 MCP。旧包的 ID、签名方式和下载路径不变。内网原目录仅含 3 项。新版应用目录只为动态应用创建新卡片，避免与已有原生组件重复。
- 同一源新增 applications.json 与 connectors-v3.json 两个 Ed25519 签名文件。签名对象为精确的 UTF-8 body 字符串，外壳含 body 和 signature。两者的 schema=3、source、keyId、sequence、issuedAt、expiresAt 必须一致。时间单位为毫秒。应用目录的 catalogSha256 绑定新版包目录的完整文件字节。包条目使用 id、version、minHost、changes、bytes、sha256、signature、format，签名覆盖压缩后的包。具体契约见 [app-catalog.ts](../../../../server/connector-packages/app-catalog.ts)。
- 先写不可变包，再切换包目录和应用目录。不同批次、低序号、同版本换内容、无效签名、过期目录不得激活。保留上次有效快照，过期暂停动态能力。撤销必须累积，旧包停止使用并仍可卸载。原生程序保留原管理规则。正式切换前部署兼容主程序，旧版只读取自己支持的集合。
- 公网只使用公网信任根与网络策略。企业单独配置本地文件源或公司网络内 HTTPS 源，独立签名、缓存和下载，不向公网补查。动态接入键包含来源和原连接器 ID。同名应用在来源间不共享权限。安全边界由宿主执行，目录签名不能代替业务授权。

## 新增应用的实际步骤

1. 在对应仓 apps 下新建应用目录。下例是公网演示输入，不默认加入生产源。内网仓的完整 Web 与 MCP 示例在 examples/office-demo。不同部署分别配置 AI_BOT_PUBLIC_APP_ORIGINS、AI_BOT_ENTERPRISE_APP_ORIGINS。填入经审批的 HTTPS origin，用英文逗号分隔，无路径或末尾斜杠。签发公网动态包和启动客户端前均应确认名单。默认不允许任何新增服务地址。不要把账号、令牌、带签名查询参数的地址写入包。
2. 新增 app.json 以及 connectors/mcp/package.json。例如以下两个文件分别放在 reports 与 reports/connectors/mcp 内。

```json
{"id":"reports","name":"报表","description":"查询报表","category":"company","connectors":[{"id":"reports-mcp","type":"mcp"}]}
```

```json
{"id":"reports-mcp","version":"1.0.0","minHost":"0.3.0","changes":"新增报表查询","type":"mcp","config":{"url":"https://reports.example.invalid/mcp","tools":[{"name":"list_reports","description":"列出报表"}]}}
```

3. 在主仓执行 `node scripts/release/connector-publish.ts --repo ../ai_bot_connectors reports-mcp` 预览，需已有受控签名环境和兼容基线。省略 ID 会构建全量。发布前复核输出内容、公开范围、撤销记录和原生兼容性。只在授权公网发布时追加 `--publish`。新应用只进新版双目录。生产签名材料不得进入仓库。通过同一工具换签时保留已有包，不需要重新安装。内网使用交付仓内的 publish.js 与原生产状态，不调用公网命令。
4. 打开应用，等后台检查，选中来源，点连接并确认下载。安装后核对网址与能力，选择一个 Bot。网页还要填写页面实际显示的账号标识，写入单独勾选。动态包每次换版重新授权。现在每个动态来源绑定一个 Bot，换绑先断开。已有固定应用沿用原权限策略。
5. 在该 Bot 的私人聊天请求列出其可用应用，再要求查询。Bot 通过 managed_app 取得当前来源和工具。待审批时打开应用详情核对来源、Bot、目标和参数，2 分钟内单次允许或拒绝。断开、停用、更新、撤销、切换网页配置或轮次失效后不能沿用旧审批。

## 当前支持边界

- 动态包为 gzip JSON，只有 id、version、type、config。允许现有宿主已实现的 Web 和只读 MCP。新增原生依赖、授权协议或执行引擎仍需要主程序支持。已有的 CLI、桌面、开放接口和本地服务可以独立发包，但不能通过任意新 ID 加载原生代码。
- MCP 仅支持无凭据 HTTPS、清单与在线发现同名且标注只读的工具，调用需用户确认。不允许重定向、重复调用或传入凭据。真实服务没有只读声明或需要 OAuth 时需另行适配。
- 网页使用内置 Chrome 和已授权 Bot 的固定浏览器配置。固定 HTTPS 路径、唯一可见 ID、只读查询区域和账号元素是必要条件。写入还需字段表、提交按钮和成功回执。只支持简单文本表单。登录或验证码由本人接管。复核账号、标签页、表单和逐字段值后单次提交。无可靠回执时返回未知，人工查证，禁止自动重发。页面跳转、动态控件、iframe、附件上传需单独适配。
- 内网仓版本 2.0.0，原有三个包为 1.0.0。传输 ZIP 和对应 SHA-256 文件。接收方先看 README.md，升级现有仓时看 docs/第2版升级与新增应用.md。试验签名不能用作生产信任根。内网团队提供真实服务信息，确认站点、签名、审批、域名、登录、页面结构、权限与业务结果。部署后分别从普通员工机器与外网核对可见范围。
