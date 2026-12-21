# AI Bot 内网连接器 1.0.0 部署与验收

适用对象为内网发布维护人、桌面运维和试用人员。传递整个 ZIP 和单独核对过的 SHA-256。只在获准的内网环境中解压和分发。不要把工程、源码、企业地址、安装包或日志传到公网。

## 先确认交付范围

| 内网应用 | 安装包 | 本次可独立更新的逻辑 | 保留在主程序及本机的部分 |
| --- | --- | --- | --- |
| CodeHub | `codehub-1.0.0.aibot` | 读取结果的结构识别和分页列表解析 | 站点、账号、项目范围、只读校验和原有 CLI |
| WeLink | `welink-1.0.0.aibot` | 消息、联系人、会话和邮件返回字段识别 | WeLink CLI、登录、附件、发送确认和反馈入口 |
| 员工助手 | `weclaw-1.0.0.aibot` | 模型列表、会话分页和历史字段识别 | 客户端、设备、登录、会话权限和任务控制 |

压缩包分为三部分。`trial` 是可直接离线核验的试验目录，试验私钥未保留。`connectors` 保存三个可编辑的适配脚本和版本说明。`publish.js`、`connector-adapter.worker.js`、`package.json` 和许可证是内部签发工具，请放在一起。无需从公网安装 npm 包。

**主程序条件**　Windows x64，须包含 REL007 企业源功能，包要求 AI Bot 0.3.0 或兼容的候选版本及以上、连接器接口 1。旧版 0.2.4 不识别此包。本交付不包含 AI Bot 安装程序、厂商客户端、CLI、账号、正式签名私钥或内网服务地址。没有新版主程序时也可以先完成第 1、3、4 节。

## 1. 接收后先做离线核验

在发布机使用获准的 Node.js 24，以下命令在 PowerShell 中执行。先比对单独收到的整包摘要，解压后进入有 `publish.js` 的目录。目录和解压目标均可自选。

```powershell
Get-FileHash .\ai_bot_enterprise_connectors-1.0.0.zip -Algorithm SHA256
Expand-Archive .\ai_bot_enterprise_connectors-1.0.0.zip -DestinationPath .\enterprise-kit
Set-Location .\enterprise-kit
node --version
node .\publish.js verify --output .\trial
```

应列出 codehub、welink、weclaw 各一个 1.0.0 版本、字节数、摘要和目录有效期，进程退出码为 0。工具验证签名、内容、平台、清单和隔离脚本。随包公钥仅用于该批试验，整包来源须独立核实。若试验目录已到期，可在隔离测试机执行 `node .\publish.js trial --output .\trial-new` 生成全新试验目录，重新验证后使用独立测试配置。严禁拿试验密钥覆盖生产配置。

## 2. 在隔离设备离线试装

仅限允许离线导入的设备。使用干净的测试配置，退出所有 AI Bot 进程，避免单实例复用旧环境。将下面的主程序路径替换为测试机上的实际路径。这里的环境设置仅影响当前 PowerShell 启动的进程。

```powershell
$env:AI_BOT_ENTERPRISE_CONNECTOR_CONFIG = (Resolve-Path .\trial\enterprise.json).Path
Start-Process -FilePath 'C:\替换为安装目录\AI Bot.exe'
```

保持 `enterprise.json` 和同级 `dist` 整体存放在本机。不要使用网络共享路径。普通用户只需新版客户端和下发的配置及制品，不需安装 Node.js 或运行发布工具。

1. 打开「应用」，依次选择 CodeHub、WeLink、员工助手。首次点「连接」后先取消，确认没有安装和登录。
2. 再次连接，核对来源、版本及权限，再确认安装。每次只安装选中的包。缺失的 CLI 或员工助手客户端需另行按企业流程安装。离线可安装连接器，真实业务仍需网络和授权。
3. 对已连接用户确认原有账号、CLI 路径、项目与 Bot 授权保留，不自动补装。停用后检查后续调用被阻止，恢复启用后重新核对身份。卸载连接器不应删除 CLI、客户端或原账号。
4. 试验结束后退出测试应用并运行 `Remove-Item Env:AI_BOT_ENTERPRISE_CONNECTOR_CONFIG`。试验授权和生产授权使用不同的用户数据目录或不同 Windows 测试账号，不直接在同一份安装记录上换签名密钥。

## 3. 内网管理员独立签发

在受控的内网签发机完成。确定私钥目录只允许签发身份读取，位置必须在解压目录和发布输出之外。使用企业凭据管理流程提供至少 16 个字符的独立口令。不得将口令写入命令历史、源码、日志或发布目录。下面以交互输入演示。仅首次创建密钥，后续更新复用原密钥和原 `release` 目录。

```powershell
$key = Join-Path $env:LOCALAPPDATA 'EnterprisePublisher\signing.pem'
$secret = Read-Host '输入签发口令' -AsSecureString
$env:AIBOT_SIGNING_PASSPHRASE = [Net.NetworkCredential]::new('', $secret).Password
try {
  node .\publish.js init --key $key
  if ($LASTEXITCODE -ne 0) { throw '初始化失败，检查是否已有密钥' }
  node .\publish.js build --key $key
  if ($LASTEXITCODE -ne 0) { throw '签发失败' }
} finally {
  Remove-Item Env:AIBOT_SIGNING_PASSPHRASE
  $secret.Dispose()
}
node .\publish.js verify
```

正式密钥由内网生成，以加密 PKCS#8 文件保管。用企业批准的方式分别备份密钥、口令、签发状态及完整 `release` 目录。现有密钥不会被初始化命令覆盖。默认生成可离线部署的 `release\enterprise.json` 和 `release\dist`。配置含公钥，请通过与制品下载服务分开的可信管理渠道下发，禁止从任意下载页自动导入公钥。

## 4. 部署到内网 HTTPS 目录

申请仅内网可读、仅发布身份可写的 HTTPS 静态制品服务。需要常驻路径、证书链受信、支持 JSON 和 .aibot 原始字节，且普通员工不依赖浏览器 Cookie 即可读取。若平台必须跳转 SSO、使用短期签名网址、代理认证或同步浏览器登录态，请先保留离线试验，交给内网平台团队处理。不要关闭证书校验。

1. 只上传 `release\dist` 内的制品，保持目录结构。先上传三个子目录，核对字节，再上传根目录 `connectors.json`。目录禁用长期缓存，历史同版本文件禁止覆盖。不得上传 `trial`、签发工具、密钥、口令、配置和源码。
2. 将下例的占位地址换成内网目录的真实根地址，必须以斜杠结尾。示例地址不可访问。若目录根为 `https://artifacts.example.invalid/ai-bot/`，应可直接读取 `https://artifacts.example.invalid/ai-bot/connectors.json`。

```powershell
node .\publish.js configure --base https://artifacts.example.invalid/ai-bot/
node .\publish.js probe
```

3. 在普通员工权限下运行回读，工具会与本地已验签内容逐字节比对。预期看到目录和三个包各一行 `Matched`。HTTP 200 登录页、重定向、截断或内容变化均为失败。再由获准的人员确认公网无法读取。
4. 桌面运维将 `release\enterprise.json` 下发到本机受管只读路径，将环境变量 `AI_BOT_ENTERPRISE_CONNECTOR_CONFIG` 设为该文件的绝对路径。完全退出并重新启动 AI Bot。线上模式只需配置文件，不需复制 `dist` 到每台设备。需要恢复离线部署时，执行 `node .\publish.js configure` 并成套下发配置与同级 `dist`。
5. 在办公网和获准 VPN 各验一次。客户端会复用公司网络检测，命中后才访问企业 HTTPS 源。断网、探测失败或证书异常不应改从公网下载。此时保留原绑定，回网后刷新。真实设备识别及登录结果以现场验证为准。

## 5. 更新、续签和撤销

以下命令由签发机运行。每次先按第 3 节设置 `$key` 和受管口令变量，完成后及时清除口令。每次只选一项签发操作，随后验证并按第 4 节部署回读。

| 场景 | 操作 |
| --- | --- |
| 修改一个适配器 | 修改对应 `connectors/<id>/adapter.js`，在同目录 `package.json` 增大版本号并填写 changes，执行 `node .\publish.js build --key $key` |
| 仅续签目录 | `node .\publish.js renew --key $key`，只发布新的 connectors.json |
| 撤销特定版本 | 从可信的 verify 输出取出对应包的 64 位 SHA-256，执行 `node .\publish.js renew --key $key --revoke <替换为实际摘要>`，部署目录后立即刷新客户端 |
| 校验与回读 | `node .\publish.js verify` 后运行 `node .\publish.js probe` |

签名目录有效期 30 天。请在内网流水线按签发时间满 20 天时续签并部署，到期前 7 天未成功则告警。内网需单独配置定时任务，公网自动任务不会接触企业源。到期后不能新装和更新，已安装、未撤销且校验有效的包仍保留。撤销后发布更高版本恢复，禁止清空旧目录重新编号。更新失败保留当前有效版本，不支持手动降级。新增权限需要重新确认。

## 6. 内网验收回传

请只回传脱敏结论。账号、项目名、内部地址、密钥、浏览器凭据、业务正文和原始日志均留内网。

| 检查 | 预期 | 结果与限制 |
| --- | --- | --- |
| 主程序版本与构建 | 包含 REL007 企业源，Windows x64，支持接口 1 | 待填 |
| HTTPS 回读与访问边界 | 办公网、VPN 分别通过，公网不可读，目录与包字节一致 | 待填 |
| CodeHub | 已授权站点只读成功，跨站点或未授权项目被拒绝 | 待填 |
| WeLink | 复用 CLI，读取消息和邮件，取消发送不投递，反馈入口不受影响 | 待填 |
| 员工助手 | 设备、模型、会话和历史正确，切换账号不继承旧权限 | 待填 |
| 生命周期 | 取消不安装，更新失败保留旧版，停用、卸载、撤销阻止后续调用 | 待填 |
| 兼容与离网 | 存量用户不补装，已有 CLI 和授权保留，回网后可刷新，无公网回退 | 待填 |
| 运维 | 签发责任人、私钥托管、备份、续签和告警已落实 | 待填 |
