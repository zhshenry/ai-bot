# REL017 验收记录

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) 显式配置的远程 HTTP 模型地址可用于图片和电脑工具，外部服务按配置另验。

## 远程 HTTP 模型地址

2026-12-16 在 dev 使用模拟模型、临时工具服务及合成图片做隔离验证。先保留旧实现运行新增用例，9 项因远程 HTTP 被拒。修改后 19 项定向测试通过。覆盖域名、IPv4、IPv6、回环地址及 HTTPS，保留无效地址和非 HTTP(S) 协议拒绝。Pi 可接收工具截图，OpenAI 兼容请求可挂载电脑和浏览器工具，Ollama 仅向支持图片的模型发送图片。

扩展回归命令为 `pnpm exec vitest run server/drivers/chat-images.test.ts server/drivers/openai-compat.test.ts server/drivers/ollama.test.ts server/drivers/pi-agent.test.ts server/drivers/chat-tool-approval.test.ts server/drivers/openai-chat-tools.test.ts server/turn-images.test.ts scripts/release/preflight.test.ts`。558 项通过，1 项在创建测试用符号链接时因 Windows EPERM 失败，独立复跑同样停在 `server/turn-images.test.ts:197`，尚未执行附件判断。类型检查、改动源码 Oxlint 及打包服务烟雾通过。原始日志在本地 `.aibot-scratch/verify-evidence/rel017-http/`。未连接真实内网模型，未安装或发布。

## 历史验收

2026-12-06：眼睛按钮、缺省开启及明确关闭保留已随 v0.2.3-rc.2 发布，完整 Windows、真实安装、公开下载及两条自动升级通过，见 [RC2 最终验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md#最终发行结果)。真实厂商型号的图片理解和电脑操作质量仍待验收；下方三态版与开发阶段的原始证据保留。

本页保留首次三态版本的验收。2026-12-05 后续的默认开启眼睛开关修订见 [独立记录](qa-eye-toggle-20261205.md)，其默认值与界面取代下方历史约定，原报告保留。

## 交付范围

逐模型图片理解声明、设置与选模标识、Pi 图片输入约束和历史保留。范围与兼容场景见 [proposal.md](proposal.md)。

## 本机验证

2026-12-04 至 12-05，在 Windows、Node v24.16.0、根目录 dev 上完成本机验收。基础提交为 `25c65eb84925bab7ae237c3cb4f9b53200c8ed60`，验证对象包含工作区已有开发内容；本需求源码摘要见 [acceptance.json](evidence/acceptance.json)。本轮未创建提交、切换分支或变更现有发行版本。

界面沿用仓库 `control-ai-bot` 的真实 App、临时用户目录、隔离回环服务器和真实 Pi SDK，模型回复来自脚本夹具。Browser 插件不可用（`Browser plugin not available`），使用现成 agent-browser 0.45.0 与 Chrome headless shell 的静态程序文件，浏览器配置和数据均为临时隔离目录。没有访问用户正在使用的应用数据或真实模型服务。

| 检查 | 实际结果 |
| --- | --- |
| 配置与接口 | 逐模型状态保存、未声明默认 unknown、无效值拒绝、删除模型清理声明，以及更改 URL／协议重置继承状态均由专项覆盖；保留现有密钥、owner 与忙碌连接规则 |
| 设置与选模 | 保存／取消、读取模型保留声明、新增默认未确认、三种菜单标签及文字模型仍可选择通过；真实保存失败后草稿仍为 unsupported，服务端仍为 supported |
| 请求与截图 | Chat Completions、Responses、Anthropic Messages 的三种状态共 9 组附件用例通过；工具截图的像素过滤、文字控件结果和运行限制提示通过 |
| 历史保留 | 实际隔离会话依次选择 supported、unsupported、unknown、supported，模型请求的图片数量为 1、0、0、1；后两种省略提示存在，切回后原图恢复 |
| 图片草稿与普通文件 | 单聊及房间共 6 组状态验证图片草稿发送规则；不支持时的新图片选择沿用普通文件上传，不作为视觉输入，不改造共用文件接收流程 |
| 渲染 | 中文／英文、Midnight 深色／Daylight 浅色、1440 与 520 宽度完成实际截图检查；720 宽度检查中发现英文标签截断，改用设置控件既有宽度变量修复；最终 520 宽度每行 425px，select 144px，无横向溢出 |
| 控制台 | 最终真实 UI 检查 0 error／warning，仅 Vite 和 React 开发日志 |
| 清理 | 已停止本次隔离启动器；20218、5173、24482 端口无监听，临时目录 `aibot-verify-data-jtNiD7` 已移除 |

受影响专项命令：

```powershell
pnpm exec vitest run server/drivers/pi-agent.test.ts server/routes/instances.test.ts src/components/PiModelSettings.dom.test.ts src/lib/simple-model-menu.test.ts src/components/ModelPicker.simple.test.ts src/components/Composer.simple.test.ts src/components/Composer.mentions.test.ts src/components/Composer.room-steer.test.ts server/pi-model-migration.test.ts server/pi-model-discovery.test.ts --reporter=dot --reporter=json --outputFile=.aibot-scratch/verify-evidence/model-image-input/targeted.json
```

结果：10 个文件、252 项通过，见 [原始报告](evidence/targeted.json)。Composer 的部分既有 happy-dom 用例会输出 `localhost:3000 ECONNREFUSED` 背景请求日志，未出现未处理测试错误；真实隔离 UI 的控制台另行检查，结果如上。

| 配套检查 | 结果 |
| --- | --- |
| `pnpm build` | 通过，含客户端和服务端类型检查、生产 UI 构建；现有 CSS `::highlight` 优化识别、Zod 注释和大 chunk 提示保留 |
| 变更 TypeScript 文件 `oxlint --deny-warnings` | 通过 |
| `pnpm i18n:check` | 2 种语言、12222 个英文键，100% 对齐；新增 5 个能力相关键，保留工作区其余文案的哈希元数据 |
| `pnpm test:packaged-server` | 通过，实际编译包在不可达 node_modules 的隔离目录启动；13 个代理路径、MCP、CLI、加密备份、回环信任与编译缓存复启均通过 |

## 共用契约与环境限制

```powershell
pnpm exec vitest run server/drivers/chat-images.test.ts server/drivers/chat-tool-approval.test.ts server/drivers/chat-mcp-tools.test.ts server/turn-images.test.ts server/drivers/pi-agent-dir.test.ts src/lib/composer-attachments.test.ts scripts/ci-scope.test.ts scripts/testing/verification-docs.test.ts server/model-providers-docs.test.ts src/locales/vocabulary.test.ts --reporter=dot --reporter=json --outputFile=.aibot-scratch/verify-evidence/model-image-input/contracts.json
```

10 个文件共 417 项：415 通过、1 跳过、1 失败，见 [完整报告](evidence/contracts.json)。唯一失败是 `server/turn-images.test.ts` 的 `does not admit a symlink carrying an attachment-shaped name`：在第 197 行 `symlinkSync` 创建夹具时因 Windows 权限报 EPERM，尚未进入产品断言。

`git diff --exit-code HEAD -- server/turn-images.ts server/turn-images.test.ts` 为 0，确认这两个文件与上述基线一致。相同权限条件下单独运行该用例复现相同 EPERM，见 [单例复现报告](evidence/symlink-environment.json)。本轮不改变操作系统权限或放宽安全断言；符号链接拒绝场景留待具备创建权限的 Windows runner 验收，不计入通过数。

已检查现有 CI 分类：Pi 服务端及 shared 契约进入现有 server／everything 影响范围，前端进入 renderer／UI；没有缩小选测范围。共用启动夹具未假定图片能力，继续覆盖未声明模型的文字路径；正向图片运行测试的模型夹具显式声明 supported。没有新增运行依赖或打包资产，现有服务端 bundle 自动包含共享契约，实际打包烟雾通过。

## 配置与实现约定

连接配置新增 `imageInput`，键为该连接的模型 ID，值为 `supported`、`unsupported` 或 `unknown`。缺省为 unknown，保存时省略 unknown 项；支持状态按连接隔离，不根据模型名称推断。更改 URL／协议清空继承声明，显式重新声明仍可保存。

```json
{
  "models": ["vision-model", "text-model"],
  "imageInput": { "vision-model": "supported", "text-model": "unsupported" }
}
```

运行时把能力映射到 Pi Model 的 input，复用 Pi SDK 自带的非破坏性过滤。上传图、工具图及历史图片不复制成第二套过滤逻辑；图片原件、文字结果、工具调用、审批和电脑权限沿用原有边界。界面文案标注图片理解能力，保存声明不等于供应商服务已经实测。

## 界面证据

- [中文浅色](evidence/settings-zh-light.png)、[中文深色](evidence/settings-zh-dark.png)、[中文 520 宽度](evidence/settings-zh-520.png)。
- [英文浅色](evidence/settings-en-light.png)、[英文 520 宽度](evidence/settings-en-light-520.png)。
- [选模菜单](evidence/models-zh-dark.png)、[保存失败草稿](evidence/settings-save-error.png)。

## 交付边界

完整 Windows 候选门禁、真实模型服务、安装和发布尚未执行。已有其他需求的结果保留原范围，不作为本需求通过证据。

本轮没有验证 GLM 或其他厂商具体型号的图片理解、控件识别和真实电脑操作质量；能力由用户按实际连接声明。源码开发与本机隔离验收完成，不代表当前已安装的 v0.2.2 已包含这些未发布代码。
