# AI Bot 接入现有反馈接收端

本目录是 ONOSAN 共享接收端协议的迁移副本，新增 `ai_bot → AI Bot → zhshenry/ai-bot` 产品映射。仍使用私有 `zhshenry/onosan-feedback` 仓库与原 SQLite 数据，不启动第二个生产接收端。现有共享服务已于 2026-11-29 更新 AI Bot 映射，公网提交、建单、回执和去重通过[线上验收](../../docs/verification/feedback-live-20261129.md)。后续部署变更与 GitHub App 权限须由维护人按 [交接说明](../../docs/operations/grokbot-handoff.md)完成。

AI Bot 入口：设置 → 关于 → 帮助 → 发送反馈。自动模式复用 `electron/network-environment.mjs`：公司业务接口返回约定 JSON 才认定公司内网，公网接收端健康检查成功才判定公网可达，均失败显示未知。内网先保存同编号 JSON／图片 ZIP 包，通过 WeLink 只发送脱敏摘要；完整包需人工转交。命令行结果不明不自动重发，转交成功通过公网查询原编号确认。

## 共享服务协议

Node.js 24.15+，使用内置 HTTP、加密与 SQLite，无 npm 运行依赖。应用服务器使用独立服务用户运行，GitHub App 私钥仅由服务器配置目录保存。

## 接口

- POST /api/feedback：提交 JSON，先写入 SQLite 再返回 202。成功转交后重复提交返回 200。
- POST /api/feedback/with-images：multipart/form-data，恰好一个 `feedback` JSON 字段及 1–5 个 `images` 文件。图片名固定为 `01`–`05` 加匹配扩展名；校验文件签名、MIME、数量、单张 5 MiB 和总请求 27 MiB。正文仍限 64 KiB。
- GET /api/feedback/{feedbackId}：返回编号、pending / submitted / failed 及可用的处理状态与修复版本，不返回诊断正文或私有 Issue 链接。处理状态最长缓存 60 秒；GitHub 不可达时保留上次结果。
- GET /api/feedback/images/{token}/{name}：随机 256-bit 能力链接读取原始图片，使用匹配的 Content-Type、no-store 和 nosniff；编号或文件名不能用于猜测链接。链接应视为私有资料，到期返回 404。
- GET /health：返回基本存活状态。转交每条反馈前检查指定 GitHub 私有仓库权限；GitHub 暂时不可达不阻止服务启动和持久保存反馈。

请求字段：

    {
      "feedbackId": "用 crypto.randomUUID() 生成并在首次发送前保存",
      "product": "onosan_workbench",
      "appVersion": "3.1.0",
      "buildCommit": "可选",
      "description": "用户填写的问题描述",
      "diagnostics": {
        "platform": "win32",
        "arch": "x64",
        "osVersion": "可选",
        "electronVersion": "可选",
        "nodeVersion": "可选",
        "page": "可选",
        "bot": "可选",
        "operationId": "可选",
        "logs": "最多 12000 字符的已预览日志",
        "events": [
          { "stage": "selection", "selectedItemIds": ["原事项 ID"] },
          { "stage": "tool", "targetId": "实际目标 ID", "toolCallId": "调用关联编号" }
        ]
      }
    }

描述最多 4000 字符，请求最多 64 KiB；诊断只保留上列字段。events 最多 100 条，每条只保留 time、stage、messageId、operationId、toolCallId、tool、status、errorCode、itemId、targetId、selectedItemIds。事项 ID 在同一报告中一致替换为 item-N，保留对象是否一致的证据。

常见私钥、令牌、密码、邮箱和用户目录会再次脱敏。客户端仍须先采集白名单内容，展示实际发送内容并获得提交动作；本服务不主动读取聊天、记忆、文件、截图。

同一编号不同正文或图片返回 409。默认每 IP 每小时 5 次、全局每天 100 次，最多 1000 条未完成反馈。接收服务数据库不保存请求来源 IP，只用服务器私有盐生成限流散列。提交接口拒绝浏览器 Origin；文字端点只收 JSON，图片端点只收 multipart，Electron 应由主进程提交。

图片与正文状态分开，回执增加 `images: { count, status, expiresAt }`。原 Issue 可同编号补图；转交失败不降级正文回执，用户主动重试才重新排队永久失败的图片，不延长有效期。Issue 修改先核对原编号标记，并以图片标记去重；未知建单结果先查原单。PNG/JPEG/WebP/GIF 原始字节独立写在数据库旁的 `feedback-images/`，目录／文件权限为 0700／0600，总量上限 1 GiB，30 天后清理。清理在启动、队列处理、上传和每小时执行；保留散列及过期回执，本机原图不删除。服务端不修改或自动遮盖图片内容。

## 持久化和重试

四个产品共用 `zhshenry/onosan-feedback`。服务端按 `ai_bot`、`onosan_workbench`、`cmo_workbench`、`echobuddy` 添加 `product:<完整项目名>`，客户端不能指定目标仓库或标签；旧 `onosan` 标识继续兼容，原编号及散列不变。缺少产品标签时使用同一 GitHub App 创建并核对标签，再建 Issue。

新单带 `status:received`。维护流程可设置 `status:in-progress`、`status:waiting-release`。只有单据已关闭，同时具有 `status:resolved` 和 `fixed-in:<修复版本>`，客户端才显示已解决；单纯关单只显示已结束处理。发布和真实验收仍由现有开发流程负责。反馈接口不自动创建开发 Issue、修改 Milestone 或配置 Grok 定时任务。

接收成功表示服务端已持久保存，只有 GitHub 返回 Issue 编号并写回 SQLite 后才显示 submitted。成功后清除服务端诊断正文，保留编号、内容散列及 Issue 映射。已确定未写入的暂时失败自动退避重试，待发数据保留。

网络中断、GitHub 5xx、返回体异常及进程中断可能导致写入结果不明。此时只按报告标记查询既有 Issue，不自动再次创建；未找到时继续保留 pending，并在服务日志记录 awaiting_reconciliation，供维护人核对。不要以 HTTP 请求成功或执行编号代替最终写入回执。

## 桌面入口与内网转交

ONOSAN、CMO：设置 → 关于 → 问题反馈；Bot 错误卡提供「反馈此问题」。EchoBuddy：更多设置 → 问题反馈。填写 → 预览 → 确认发送，复制或导出不会标记已送达。诊断仅包含版本、系统和本机保留的最近 100 条结构化事件；不会读取聊天正文、记忆、邮箱、录音、浏览器 Cookie 或用户文件。Bot 事件记录发送时选中的事项及请求关联编号；它不声称已覆盖完整业务写入链路。

预览后的反馈在各自 `userData/feedback` 保存。网络失败保留原编号、内容及状态，重试先查询已有回执。历史最多保留 100 条，达到上限停止新增并提示先整理；不会静默删除未发送记录。未预览的描述草稿仅留在对应客户端本机。

CMO 在外网使用相同 HTTPS 通道。内网不能直连时点击「保存反馈包」，通过内网允许的渠道交给维护人，在能访问接收服务的电脑执行：

    node scripts/feedback-receiver/submit-package.mjs --check <反馈包.json>
    node scripts/feedback-receiver/submit-package.mjs --submit <反馈包.json>

AI Bot 图片反馈使用同一脚本的 `<反馈包.zip>`，包含冻结 JSON 和 `01.png` 等原图。脚本校验 ZIP 目录、CRC、大小、名称和产品／编号，直接在内存读取，不解压到任意路径；提交原编号的 multipart。ZIP 必须经人工转交，WeLink 自动摘要不携带原图。

脚本先查询原编号，再提交同一份内容，由接收端校验编号和内容一致；重复执行不会新建反馈。它不内置个人 WeLink 收件人、不自动向他人发消息，也不把内网包自动上传到公网。导出文件只包含预览过的脱敏反馈。

## 配置与目录

配置由 systemd 从 /etc/onosan-feedback/receiver.env 读取：

    GITHUB_APP_ID=你的 App ID
    GITHUB_INSTALLATION_ID=你的安装 ID
    GITHUB_REPOSITORY=维护人/私有反馈仓库
    GITHUB_PRIVATE_KEY_FILE=/etc/onosan-feedback/github-app.pem
    FEEDBACK_DB_PATH=/var/lib/onosan-feedback/queue.db
    FEEDBACK_RATE_SALT=服务器生成的随机值
    PORT=4187

代码在 /opt/onosan-feedback，队列在 /var/lib/onosan-feedback；不放入桌面安装包。不在日志、命令参数、云助手命令历史或源码中放入私钥及访问令牌。

图片版部署清单包括 `images.mjs`、`package.mjs`；服务模板使用 256 MiB Node 堆和 384 MiB 内存上限，同时只解析一个图片上传。Nginx 仅为图片 POST 放宽到 27 MiB／120 秒，文字限制保持 64 KiB。现有生产服务的图片能力尚未部署验收；应先更新后端及代理、验证合成文字和图片，再发行客户端。完整原件与边界见 [2026-12-09 实施](../../docs/requirements/shared/rel003-private-feedback-and-welink-handoff/implementation-20261209.md)。

2026-12-09 发版接续：发版聊天只读核查报告当前线上缺少 ai_bot 映射，且图片磁盘格式与本目录迁移副本不同。实际发布应基于线上原件做最小兼容补丁，保留旧图片、其他产品及安全行为，不整包覆盖共享接收端。兼容部署与准确候选验证由发版统一执行；本聊天未部署。客户端契约和源码哈希见[发版交接](../../docs/requirements/shared/rel003-private-feedback-and-welink-handoff/handoff-20261209.md)。

部署工具通过云助手传递公开源码；私钥通过一次性 X25519 + HKDF + AES-GCM 加密传递，远端解密后只写入受限配置文件。一次性解密密钥在传递后删除。运行时 GitHub 令牌只驻留内存。

反馈 IP 证书使用隔离的 Certbot 5.10.0、账号目录和六小时检查定时器；既有网站的 Certbot 和证书目录保留。Nginx 新增反馈虚拟主机，现有域名仍由原 SNI 虚拟主机处理。正式启用前先验证 ACME 测试证书，随后申请可信证书。

部署工具使用本机配置 JSON，字段为 instanceId、region、publicIp、appId、installationId、repository、profile、privateKeyFile 和 reportPath。privateKeyFile 是本机 PEM 文件路径，reportPath 是已经存在的私有目录中的记录文件路径。该配置保留在本机，不提交。

    node scripts/feedback-receiver/deploy.mjs --config 本机配置文件.json --phase backend
    node scripts/feedback-receiver/deploy.mjs --config 本机配置文件.json --phase tls

两阶段使用独立记录文件，保留每次云助手执行 ID 和核验结果。执行结果不明时先读取原执行结果，再决定后续操作，不能直接重复下发修改。

需要回退时，仅停用 onosan-feedback 服务及证书定时器，撤下其 Nginx 虚拟主机链接，通过 nginx -t 后重载；保留队列和受限配置，不删除其他网站或证书目录。

## 测试和交付状态

    node --test electron/feedback.node-test.mjs electron/feedback-images.node-test.mjs scripts/feedback-receiver/server.test.mjs scripts/feedback-receiver/images.node-test.mjs

自动化测试使用临时数据库、测试 RSA 密钥和模拟 GitHub，不读取真实凭据、不创建真实 Issue。AI Bot 的实际部署、真实反馈与待验收范围记录在 [REL003](../../docs/requirements/shared/rel003-private-feedback-and-welink-handoff/proposal.md)。

三产品客户端已完成本地实现、构建及隔离实窗验收，接收服务已部署；本次改动尚未提交并随正式安装包发布。未自动采集/上传截图，没有修改 Grok 定时任务。用户操作与 Bot 接手规则见 [AI Bot 交接说明](../../docs/operations/grokbot-handoff.md)。
