# 国内图片编辑与图生图验收

日期：2026-11-28。此记录覆盖 Seedream、百炼 Qwen-Image 和硅基流动的单张参考图编辑。复用「设置 → AI → 图像生成」的主／备用连接、独立图片密钥、模型与 `edit_image` 工具，未增加独立编辑页面或另一套凭据。

## 实现与协议

| 供应商 | 已接入行为 | 模型和参数边界 |
| --- | --- | --- |
| 豆包 Seedream | 原生 `/images/generations` JSON 内联一张 `data:image/...;base64,...` 参考图；返回 Base64 结果 | 使用所选模型或接入点 ID；未指定比例时使用 `2K`，指定比例时映射有效尺寸 |
| 百炼 Qwen-Image | 原生多模态消息先放参考图再放编辑指令；结果受限下载后保存为附件 | 建议 Qwen-Image 2.0 Pro／2.0；未指定比例时省略 `size`，使用服务按参考图决定的比例；每次 `n=1` |
| 硅基流动 | 原生 `/v1/images/generations` 的 `image` 字段内联参考图；结果受限下载 | Qwen-Image-Edit／Edit-2509 必须有参考图且不接受 `image_size` 或额外比例；Kolors 支持文生图与编辑 |

当前模型原样发送，不自动替换模型 ID。硅基流动普通 Qwen-Image 不接受编辑请求；编辑专用模型也不能被头像或无图生成请求误用。能力不匹配在发起请求前报错，仍允许按原有规则使用已配置的备用服务。用户明确指定供应商时仅使用对应连接。

工具新增可选供应商和比例字段，路由验证后传给原生请求。参考图仅从 Bot 获准目录读取，限制 PNG／JPEG／WebP 和 10 MiB；原生接口依据文件字节识别 MIME，不信任扩展名。不会为本地参考图创建公开下载地址。透明标注仅支持原有 OpenAI GPT-Image-2.6，不会被国内接口静默丢弃。

官方依据：[Seedream](https://docs.volcengine.com/docs/ark/image-generation-api?lang=en)、[百炼编辑](https://help.aliyun.com/zh/model-studio/qwen-image-edit-api)、[硅基流动](https://docs.siliconflow.cn/docs/api/images-generations-post)。

## 隔离服务与界面验收

使用 `launchVerificationServer({})` 创建临时数据目录和 Home。实际服务仅连接本机模拟 Pi 模型及厂商协议；测试专用 preload 阻止其他外部请求。用户的运行中应用和数据未参与测试。

持久证据目录：`C:\Users\henry\AppData\Local\Temp\ai-bot-native-image-edits-8ef405570f2447f796145d13be657e64`。其中 `qa.mjs` 是完整验收脚本，`qa.json` 记录 31 项通过检查及请求，`runtime.json` 记录隔离服务归属。

- 真实 Pi Bot 分别调用 Seedream、百炼、硅基流动 Edit-2509 和 Kolors 的 `edit_image`，四种所选模型与参考图字节均到达正确的原生请求；结果作为实际图片附件落盘。
- 每次回复上限为 1 时，三次工具请求只发出一次厂商编辑请求。目录外参考图与不兼容模型不产生厂商请求。
- 生成前 HTTP 429 可回退到配置的百炼；生成成功后的图片下载失败不再次生成。图片下载不携带 API 密钥，模型上下文不含图片密钥、参考图 Base64 或供应商签名地址。
- 真实设置表单可选择并保存硅基流动编辑模型和专用图片密钥。中文浅色、英文深色 1440px 以及中文 430px 窄屏均无横向溢出；三张截图经目视检查，未发现字段或动作遮挡。浏览器未发生运行时异常。

Browser 插件工具与 Playwright 均不可用，因此使用隐藏的临时 Chrome，通过 CDP 驱动真实 SettingsModal。未将 UI 技能的静态审计脚本视为通过依据。

验收进程已全部关闭，隔离数据、Home、Chrome 资料、Vite 缓存及测试临时目录已删除。成功证据保留，清理结果见 `cleanup.json`。

## 自动检查

回归覆盖原生编辑请求、输入和能力拒绝、生成前备用服务、生成后下载失败、编辑路由、目录权限、数量限制、取消、原有 GPT-Image-2.6 标注编辑、头像、图片设置、凭据保护与连接表单。

结果：9 个测试文件共 214 项通过，0 失败、0 跳过。前端及服务端类型检查、修改文件的 lint、完整前端构建与语言目录检查通过；中文目录完整覆盖 12012 个键。测试及构建输出分别保存在证据目录的 `tests.json` 和 `build.log`。构建仍有第三方包注解及现有分包大小提示，没有构建错误。

相对 HEAD 的 `git diff --check` 提示两个文件中共四处空行尾随空格；开始本批修改前的备份已有相同内容，未在本次范围内清理。

执行命令：

```text
node node_modules/vitest/vitest.mjs run server/native-image-edits.test.ts server/routes/image-edits.test.ts server/image-generation.test.ts server/native-images.test.ts server/routes/image-tools.test.ts src/components/ai-services/Services.dom.test.ts server/avatar-image.test.ts server/routes/image-settings.test.ts server/credential-request.test.ts --reporter=json --outputFile=.aibot-scratch/native-image-edits-tests.json
node node_modules/typescript/bin/tsc -b --pretty false
node node_modules/typescript/bin/tsc -p tsconfig.server.json --pretty false
node scripts/generate-locale.mjs --check
node node_modules/oxlint/bin/oxlint --deny-warnings shared/image-generation.ts server/image-generation.ts server/routes/image-tools.ts server/drivers/agents-image-tools.ts server/native-image-edits.test.ts server/routes/image-edits.test.ts src/components/ImageGenerationSettings.tsx src/components/ai-services/Services.dom.test.ts
node node_modules/vite/bin/vite.js build
```

## 待完成边界

未用真实厂商账号验收权限、在线模型、编辑效果、延迟或费用；用户目前无法配置专用密钥，因此没有发起真实调用。未增加多参考图、组图、图层拆分、透明图专项参数、多人语音合成、创建克隆音色或实时视频输入。未打包、提交、推送或发布。
