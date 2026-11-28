# AI Bot

项目目录为 `C:\Myself\vibe_coding\ai_bot`，产品仓库为 [zhshenry/ai-bot](https://github.com/zhshenry/ai-bot)。显示名称为 **AI Bot**，包名／Linux 可执行名称为 `ai-bot`，桌面应用 ID 为 `com.aibot.app`；启动入口为 `Start-AI-Bot.cmd` 或 `npm run dev`。

AI Bot 仅支持 Windows 和 Linux。私有桌面使用 Docker 或 Podman 运行 Linux 容器；Apple container 与 macOS 应用支持已移除。Windows 使用 `npm run package:win` 打包，Linux 使用 `npm run package:linux`。

内置应用提供普通邮件（IMAP/SMTP）、麦当劳中国和瑞幸咖啡。两个点餐应用使用官方远程 MCP：在「连接应用」卡片打开官方平台获取个人 MCP Token，粘贴后测试通过才启用；可在「机器人访问权限」中选择使用它的 Bot，断开连接会删除对应连接及 Token。麦当劳支持麦乐送和到店取餐，瑞幸目前仅支持到店自取。Whop、Agentcard、AgentMail、Vapi、Telnyx、AgentPhone、BubblaV、Higgsfield、X/treg 和 Postiz 已下线；旧连接、密钥留存，但不提供工具、授权、测试或重新连接。已有同名旧应用也不能通过旧应用代理恢复使用。通用 MCP 与七种本机 AI 应用继续保留。

手机／平板配对功能已下线：设置、侧栏、引导和搜索不再提供手机配对入口，旧配对链接不会重新打开二维码。桌面配对与续码、手机应用接口、手机推送及手机专用 relay 停用；旧配对记录保留。电脑／服务器连接码、私有网络连接及桌面屏幕控制继续保留。

Bot 主运行方式改为在 API／后台执行进程内运行 Pi Agent SDK（固定 1.6.0）。在「设置 → AI → 模型连接」维护 API 地址、密钥、协议和模型 ID；主选模菜单只显示这些连接。支持 Chat Completions、Responses 和 Anthropic Messages，协议必须与服务端一致。没有 API 配置时明确待配置，不把 CLI 登录视为 Pi 的连接。

Claude、Codex、Grok、Cursor、pi、DSH、Hermes 在「连接应用 → 本机 CLI 应用」中管理。Bot 通过受控工具调用这些应用，CLI 各自沿用本机配置；结果返回 Pi，主 Bot 的身份、模型、会话与记忆不变。子调用支持审批和停止；访客受限回合不开放本机 CLI。

每个 Bot 一条持续主聊天；不再新建、分叉或切换普通 Bot 会话。输入框内 Start fresh 保留，重置上下文而不创建另一条聊天。旧会话保留为历史，迁移前备份 Bot 与有关设置；例行任务、Bot 间工作和群聊执行记录继续独立。详细范围与验收见 [Pi 主运行时改造](docs/ai-bot-pi-runtime.md)。

AI Bot 是基于 OpenMausBot 开源版建立的独立产品。Bot 数据、宿主通信和记忆沿用原版；主运行时改为嵌入式 Pi；产品身份、首次入口、桌面窗口细节与 Bot 形象按本地已确认要求调整。

Bot 头像和定制入口复用 ONOSAN Workbench / `onosan-mascot` 的 12 个角色、12 个无眼图形与 10 种渐变配色。侧栏、对话名片和资料页使用相同形象，仍通过原版资料接口保存；图片生成、上传和裁切沿用原流程。具体约定见 [DESIGN.md](DESIGN.md) 与 [UX-CONTRACT.md](UX-CONTRACT.md)。

## 模板目录

模板目录随项目提供 16 套适配版，共 28 个角色；列表、预览、导入和总 BOT 推荐读取同一份本地内容，无需访问上游模板仓库。角色采用持续主聊天和现有协作通道，模板不会携带账号、模型选择、授权或作者历史数据。技能默认关闭，3 项例行计划默认暂停。原 72 套快照中已移除的 56 套不提供详情或推荐。

odyeeey 保留能力检查、团队分工、浏览器研究、文档提取、开发审阅、环境诊断 6 份流程，飞书桥接为待接入。复杂 Office 文件处理、图表渲染、OCR 和外部账号操作均先检查实际工具与连接，不将角色说明当作已经具备的能力。逐项适配与验收见 [模板适配记录](docs/verification/ai-bot-template-adaptation.md)。

## 当前边界

- 原版来源：https://github.com/milind-soni/OpenMausBot
- 固定版本：`134cc5f8c4ab79a8c7be71d834ab6765ae8286dd`（上游 0.1.180）。
- 本地分支：`codex/onobot-foundation`。
- ONOSAN、CMO 的代码和数据保留；不导入它们的对话、任务、记忆、模型配置或账号。
- 默认数据目录：`%USERPROFILE%\.aibot`。启动不探测或自动迁移旧产品的数据目录，首次使用该目录会建立独立工作区；旧数据保留在原位置。显式数据目录设置优先。桌面设置目录仍为 `%APPDATA%\AI Bot`，保留原有 `%APPDATA%\OnOBot` 设置兼容。
- 本地首次启动直接进入工作区；模型在设置中配置。未配置模型不代表能够执行 AI 任务。
- 默认 Bot 名称为 AI Bot；现有仍叫 OnOBot 或 MausBot 的默认 Bot 在启动时改名，保留原 ID、对话、隐藏状态和其他资料，其他自定义名称保留。
- 不创建独立启动小窗；Windows 主窗口首次绘制后显示，保留启动失败提示和托盘恢复。
- 产品 Logo 与 ONOSAN Workbench 一致，源图保存在 `build/icon-source.png`，Windows ICO 直接复用原资源；桌面和网页图标保持一致。
- 首次流程保存为已跳过，只更新引导状态，不写入模型连接或可用状态。
- 本地首次引导仍可从设置手动重放；远端权限和托管工作区验证沿用原版。
- `enterprise/` 不在本地开源检出范围内，商业授权功能未启用。
- 普通 package 配置不含发布源；正式发布使用 electron-builder.release.yml，仅指向 zhshenry/ai-bot，流程见 docs/operations/release.md，不访问 OpenMausBot 的发布源。
- 更新公告只使用 AI Bot 自己随包的记录，不读取 OpenMausBot 的公告源或旧缓存；保留原版列表格式，发布规则见 [公告发布规范](docs/announcements.md)。
- 内部协议标识和安装链接暂时保留上游兼容名称，不做全局字符串替换。
- 当前应用的中英文文案、托盘、Bot 身份提示和语音权限显示名使用 AI Bot；默认 Bot 的自定义名字照常保留。关于页与许可证标明 OpenMausBot 来源。MausBot Cloud、上游报告接收团队及真实 CLI 命令仍使用其实际名称，避免将上游服务误标为 AI Bot 自有服务。
- 界面与语言包仅保留英文和简体中文，语言菜单保留「跟随系统」；旧语言选择自动回退。细则见 [UX-CONTRACT.md](UX-CONTRACT.md#语言菜单)。
- 项目已移出 ONOSAN 工作区，使用自己的 Git 仓库；原版 `upstream` 来源与历史保留。

## 本地运行

要求 Node.js 24+ 和 pnpm 10.33.0。

开发时在 AI Bot 目录运行：

```powershell
npm run dev
```

这条命令同时启动后端、Vite 和 Electron，支持前端热更新，不需要先构建 `dist`。退出应用或按 Ctrl+C 会停止本次启动的进程。只打开开发网页时使用 `npm run dev -- --web`，默认地址是 `http://127.0.0.1:18801`。

Windows x64 的桌面 DEV 启动会先检查屏幕控制组件和驱动版本。缺失或版本不符时，
自动调用已有准备脚本，从固定的官方版本准备驱动、后台程序和原生 SDK，并校验下载包
的 SHA-256；组件完整时直接复用。首次准备可能需要联网，失败时会停止启动并显示原始
错误，可单独运行 `npm run build:cua:win` 后重试。`--web` 不准备桌面组件。
DEV 和安装版均使用无控制台窗口的后台驱动，CLI 代理仍使用原始可执行文件。

首次安装依赖和运行构建版：

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Windows 依赖安装和构建完成后，也可以双击 `Start-AI-Bot.cmd`，或运行 `node scripts/start-ai-bot.mjs`；这条入口不经过包管理器，不需要先配置模型。

只使用浏览器界面时运行 `pnpm start:web`，打开终端打印的本地地址，默认是 `http://127.0.0.1:18799`。关闭终端前用 Ctrl+C 停止本次服务。桌面版从应用菜单退出后，启动器停止其服务。

可以通过 `AI_BOT_DATA_DIR`、`AI_BOT_PORT` 和 `AI_BOT_UI_PORT` 指定独立数据与端口。测试必须把数据目录指向临时目录；不得启动或操作 ONOSAN、CMO 或用户的 OpenMausBot 实例进行验收。`npm run dev:ui` 保留原版仅启动 Vite 的底层入口。

旧 `ONOBOT_DATA_DIR`、`ONOBOT_PORT`、`ONOBOT_UI_PORT` 和 `ONOBOT_VAULT_KEY` 继续作为兼容入口；推荐使用 `AI_BOT_` 前缀。新旧主密钥环境变量均会从 Bot 子进程中剔除；二者同时设置且不同则拒绝加载。凭据备份格式、既有引用和上游 CLI／协议兼容标识保持可读，历史验收证据目录保留原名称。

后续连接统一后台时，使用原版的模型连接设置；后台需支持所选引擎的接口和工具调用。这不是首次进入界面的前置条件。

## 凭据存储与迁移

Pi 模型连接及其兼容迁移入口的 Key、工作区通用 MCP 配置中的 Header／环境变量／OAuth 客户端密钥，共用后台凭据服务与现有本机 Vault。新保存的配置只留 `credential:<id>` 引用；后台取用时核对连接、目标地址或命令、字段和用途，不将这些凭据加入普通 Bot 密钥列表，文本脱敏沿用 Vault 的统一通道。模型列表读取、Pi 运行时、MCP 测试及运行时都在后台解析引用。麦当劳与瑞幸已经保存的 `vault:<id>` 引用继续有效。

MCP OAuth 的 Access／Refresh Token、动态注册的客户端密钥和刷新防重放状态一起加密，`mcp-oauth.json` 只保存凭据引用，自动刷新、撤销和成员离开均沿用原生命周期。旧模型供应商、语音／图片／实时语音 Key、OpenCode 附加供应商 Key、显式实例的 Key 和凭据环境变量、团队成员非 OAuth MCP Key 与应用 Token，也接入同一后台凭据服务。普通保存的密钥、网站登录和这些后台凭据共用 `logins.json.enc`。邮箱与 Webhook 保留原有外层密文格式，内部密码／签名密钥改为引用。团队凭据按成员及目标隔离，删除和成员离开会撤销相应引用。

桌面已有的系统加密凭据文档继续作为兼容和跨工作区的后备通道；启动时补入当前工作区的统一凭据服务，已存在的工作区引用和迁移后明确清空的字段优先，不会被旧后备副本覆盖或在重启时重新填回。CLI 自身保存的服务器登录会话使用同一个凭据服务实现，数据位于 CLI 配置目录的独立 `credentials/` 中，`sessions/` 只留引用，旧 Token 首次使用时迁移。用户通过 `token create --out`／`connect --out` 明确交给脚本的 Token 仍是脚本可读文件；第三方原生 CLI 的认证文件继续由对应程序管理。服务端登录会话仍只存哈希。

桌面启动时将旧 `logins-key` 封存为系统加密的 `logins-key.bin`，验证可解密后才删除明文主密钥；解锁后的主密钥通过私有进程通信交给后台，不进入子进程环境变量。系统密钥服务不可用、主密钥丢失或 Vault 损坏时拒绝覆盖。独立无界面部署使用权限受限的 `logins-key`，也可在启动前提供由 64 个小写十六进制字符组成的 `AI_BOT_VAULT_KEY`（32 字节）；后台读取后从环境中移除，并从 Bot 子进程环境中剔除。已由桌面封存的工作区需要桌面解锁或显式提供匹配的部署密钥，直接用普通 Node 进程启动该目录会被拒绝。

启动会迁移当前配置及自动日期备份中的上述旧明文凭据，先保存加密数据再替换引用；不能读取的配置副本保持原样并提示。首次读取旧 OAuth 文件时自动迁移；Vault 不可读时不会写入空凭据。连接 ID、模型选择和 MCP 启用状态保留。清除 Pi Key 或断开 MCP 会删除对应后台凭据的各版本，旧配置引用也随之失效，需要重新连接。

自动日期备份保留引用，普通工作区备份排除凭据、主密钥和凭据恢复日志；复制配置不能独立恢复密钥。独立的密码加密凭据包使用 scrypt 与 AES-256-GCM，不导出原始 Vault 主密钥。导入时使用目标电脑的主密钥重新加密。CLI 登录会话、第三方 CLI 认证文件与桌面全局后备副本不在工作区凭据包内，换机后可重新登录。原生 GitHub CLI 登录仍由该程序管理，不会被工作区凭据恢复替换。

设置 → 密钥库提供导出、验证恢复和撤回上次恢复。导出时输入并确认至少 12 字符的密码；恢复前展示范围和连接信息，已有凭据必须明确勾选替换。预览后凭据发生变化会要求重新验证。个人工作区仅允许本机所有者操作；团队通过 HTTPS 登录后，管理员可选择团队共享凭据或自己的成员凭据，普通成员仅能操作自己。脚本 Token、服务内部授权和远程个人工作区不能使用该入口。

团队凭据包不包含成员私有密钥、OAuth、GitHub Token 或成员秘密。成员包绑定当前团队和成员，不能导入到其他团队或他人名下；恢复及撤回保留其他成员随后做出的修改。团队连接服务的成员身份按团队和成员重新核对，旧会话重新建立。成员恢复立即刷新连接状态，无需重启；团队共享配置恢复需重启服务。

在运行 AI Bot 的本机终端，准备至少 12 字符的密码文件，应用空闲时执行；密码文件和备份分开保管。本机 CLI 尚未授权时先运行 `openmausbot login`：

```sh
openmausbot credentials export --out personal.ombcreds --password-file password.txt --url http://127.0.0.1:8799
openmausbot credentials preview --in personal.ombcreds --password-file password.txt --url http://127.0.0.1:8799
openmausbot credentials import --in personal.ombcreds --password-file password.txt --url http://127.0.0.1:8799
```

目标已有连接时，导入默认拒绝覆盖；核对预览后加 `--replace` 恢复。导入保留无关的工作区偏好和聊天数据，连接配置及凭据整体替换。完成后工作区保持锁定，完全退出并重启 AI Bot 才生效。上一份状态保存在当前主密钥加密的恢复日志中，可在重启后执行 `openmausbot credentials rollback --url http://127.0.0.1:8799`，随后再次重启。写入中断时，下次启动先恢复完整旧状态；文件权限导致恢复也失败时拒绝继续工作。只保留最近一次导入的回退点。

上述 CLI 默认 `--scope personal`；团队会话可使用 `--scope team` 或 `--scope member`，权限和设置页相同，远程地址必须为 HTTPS。成员范围仅替换自己的凭据，撤回也只作用于自己。

升级后的旧版本无法使用新凭据引用。不支持把旧版直接覆盖到已迁移的数据目录；版本回退需要恢复升级前完整数据和相应安装版本，凭据导入回退仅撤回本轮导入。

系统加密改善磁盘保护。应用文件工具拒绝读取或修改内部凭据、主密钥、恢复日志及认证目录，并拦截常见路径别名；电脑操作辅助进程不继承模型供应商密钥。Windows 本机终端、原生 CLI 和系统操作仍以同一账号运行，尚未形成系统级的严格隔离，不能保证拥有这些权限的 Agent 无法取得密钥。

## Bot 文件夹访问

电脑文件工具默认可读写应用为该 Bot 管理的私有工作区。要使用其他目录，可以告诉 Bot「读取 D:\报表里的文件」，由它发起文件夹授权卡；卡片会显示 Bot、完整目录、申请原因及权限，点击「允许访问」后才生效。默认只读，需要修改文件时另行申请「读取和修改」。权限包含子文件夹，仅对当前 Bot 生效，并在重启后保留。

不知道具体路径时，可以在卡片选择文件夹；浏览器没有本机选择能力时可输入完整路径并核验。选择本身不会授权，仍需核对卡片后点击允许。普通聊天中说「同意」、开启自动执行或修改工作文件夹均不会代替确认。升级前配置的外部工作文件夹首次通过电脑文件工具访问时也需要确认。

在 Bot 的「资料库 → 工作文件夹」或详细设置中的工作文件夹查看已授权目录并撤销，撤销不删除文件，下一次访问立即重新检查。内部凭据、主密钥和认证文件持续受保护；目录授权不随普通备份或凭据恢复复制到另一台电脑。这项规则适用于电脑文件工具，终端和原生 CLI 的执行权限沿用现有设置。

## 来源与许可

保留 [LICENSE](LICENSE)、[NOTICE](NOTICE)、[LICENSING.md](LICENSING.md) 和第三方许可证。原版商业扩展的许可与开源版不同，AI Bot 没有绕过相关许可检查。当前名称和入口修改已在修改文件及 `package.json` 的 `aiBotUpstream` 中标识。

构建和验收状态见 [AI Bot 验证记录](docs/ai-bot-verification.md)。本地开发验证不等于安装包发布或真实模型执行验收。
