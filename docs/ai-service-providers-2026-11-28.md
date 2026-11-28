# AI 服务分组与国内供应商

核对日期：2026-11-28。以下区分厂商实际提供的能力、项目现有适配和协议适配工作；未使用真实供应商密钥进行计费调用。

## 配置归属

AI 页面按聊天模型、图片生成、语音回复、实时通话、决策模型（Jev）分组。图片的主要和备用服务分别编辑，供应商、API URL、密钥和模型一次保存；语音回复另含音色。保留图片数量、适用模型的复杂度、OpenRouter 模型建议和连接测试。内置协议固定的地址或模型只读，通用兼容服务可手填。

Jev 的地址、密钥、模型与启用开关集中配置，供分类、评分和路由使用；Jev 不提供辅助字段提取。Cloudflare、辅助 OpenRouter、Gemini 和免费中转不再自动参与辅助决策或提取。旧配置保留在文件中，便于回退，但不会被继续调用。聊天模型自身的内容阅读与信息提取能力不受影响。

云桌面与 VPS 凭据位于「桌面和浏览器 → 电脑服务连接」，1Password 仍在「保险库」。旧链接和搜索随功能归属调整。

## 国内服务对照

| 能力 | 厂商／平台 | 官方接口与本项目接入判断 |
| --- | --- | --- |
| 图片生成／编辑 | 火山方舟／豆包 Seedream | 独立地址、图片密钥与模型，建议 Seedream 5.5、5.0 Pro／Flash、4.0，也允许手填接入点 ID。支持文生图及单张参考图编辑；参考图以 Base64 内联发送，无需公开上传。结果复用聊天附件、头像生成和图片数量限制。尚未验证真实账户权限与效果。[官方 API](https://docs.volcengine.com/docs/ark/image-generation-api?lang=en) |
| 图片生成／编辑 | 阿里云百炼／Qwen-Image | 支持 Qwen-Image 2.0 Pro／2.0 的同步文生图及单张参考图编辑。编辑使用原生多模态消息，未指定比例时保留服务默认的参考图比例。临时 OSS 图片在服务端受限下载，不携带 API 密钥。地址支持地域与工作空间。尚未验证真实账户权限与效果。[生成 API](https://help.aliyun.com/zh/model-studio/qwen-image-api)、[编辑 API](https://help.aliyun.com/zh/model-studio/qwen-image-edit-api) |
| 图片生成／编辑 | 硅基流动 | 独立图片密钥。Qwen-Image 用于文生图，Qwen-Image-Edit／Edit-2509 用于单图编辑，Kolors 支持两者。编辑专用模型不发送 `image_size`，也不会静默换成另一模型。HTTPS 结果仅从约定域名下载，不携带密钥、不跟随重定向。[官方说明](https://docs.siliconflow.cn/docs/api/images-generations-post) |
| 语音回复 | 硅基流动 | 已加入独立供应商选项、语音密钥、CosyVoice2 模型与八种系统音色建议。适配 `/v1/audio/speech`，自动为短系统音色 ID 添加模型前缀，保留自定义音色 URI。真实账号、模型权限和音质尚未验证。[官方说明](https://docs.siliconflow.cn/docs/userguide/capabilities/text-to-speech) |
| 语音回复 | MiniMax Speech | 已加入独立供应商选项、语音密钥、Speech 模型和常用中文音色建议。原生 `/v1/t2a_v2` 适配转换音色参数、解码十六进制音频，并检查 HTTP 200 中的业务失败。真实账号、模型权限和音质尚未验证。[HTTP API](https://platform.minimax.cn/docs/api-reference/speech-t2a-http)、[音色目录](https://platform.minimax.cn/docs/faq/system-voice-id) |
| 语音回复 | 阿里云百炼／Qwen-TTS | 已适配原生输入、音色及 WAV 返回。地域／工作空间地址可编辑，语音密钥独立保存；对临时音频链接进行受限 HTTPS 下载，凭据不会随下载发送。[API 文档](https://help.aliyun.com/zh/model-studio/qwen-tts-api) |
| 语音回复 | 豆包 Seed TTS | 已适配 Seed TTS 3.0 API Key、音色路径、JSONL 音频分片与最终结束事件，返回可播放的音频。合成未结束或出现业务错误时不播放部分结果。[官方说明](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-http-streaming?lang=zh) |
| 实时通话 | 阿里云百炼／Qwen-Omni-Realtime | 已通过服务端 WebSocket 连接原生接口，适配 16k PCM 输入、24k PCM 输出、转写、打断、Function Calling 和结果回填。提供 Qwen3.5／3.8 建议；3.8 要求业务空间地址。浏览器只持有当前通话的临时本机连接凭证。[官方说明](https://help.aliyun.com/zh/model-studio/realtime)、[工具调用](https://help.aliyun.com/zh/model-studio/qwen-function-calling) |
| 实时通话 | 豆包端到端实时语音 | 已适配 App ID／Access Token、原生二进制连接与会话握手、音频、转写和打断。该协议没有 Function Calling 事件，因此最终转写直接交给 Pi Bot，Bot 的实际回复通过原生文本合成返回；不把豆包自行生成的闲聊当作任务完成结果。[接口说明](https://docs.volcengine.com/docs/doubao-voice/end-to-endreal-time-speech-large-model-api-access-document?lang=zh) |
| 语音回复 | 腾讯云 TTS | 已适配 `TextToVoice` 与 TC3 签名，独立加密保存 SecretId／SecretKey。按 150 字符分段合成 PCM，合并成一段 WAV；语音通过音色 ID 选择。该接入提供朗读，不提供腾讯云双向通话。[接口说明](https://cloud.tencent.com/document/api/1073/37995)、[签名说明](https://cloud.tencent.com/document/product/1073/37990) |

这些是针对当前项目适配代码的判断，不代表厂商不提供其他协议。兼容聊天接口也不自动代表兼容图片、语音或实时会话。

## 兼容语音的填写方式

硅基流动和 MiniMax 可以直接从「语音回复」连接表单选择，地址固定为厂商原生地址；模型与音色提供建议，也允许手填厂商支持的 ID。两家使用独立的语音密钥，不会借用聊天、图片、实时通话或通用兼容语音的凭据。保存后可以试听，准备和播放阶段均可停止。

其他兼容服务选择「OpenAI 兼容语音／Chatterbox」，填写完整 API 根地址、密钥、模型 ID 和音色 ID。本机不需要鉴权的 Chatterbox 可以留空密钥。旧的硅基流动兼容接口配置仍可继续使用；选择新供应商时需为该供应商保存语音密钥。

兼容语音请求使用 `POST {API根地址}/audio/speech`，发送 `model`、`input`、`voice` 和 `response_format: wav`，接受音频二进制。密钥随 Bearer 请求头发送，不进入 URL。更换地址时清除旧密钥；保存的密钥进入现有工作区加密凭据流程，并可在服务重启后恢复。

## 已有适配的边界

- 图片支持 OpenAI、Grok、Gemini、OpenRouter、豆包 Seedream、百炼 Qwen-Image、硅基流动和通用 OpenAI Images 兼容接口。国内原生适配覆盖文生图、头像生成及单张参考图编辑；多参考图、组图、图层拆分和透明图专项参数未加入。每次原生请求生成一张，回复内多张图片仍通过现有工具调用和每次回复的数量上限管理。编辑不会把透明标注传给不支持它的模型，OpenAI GPT-Image-2.6 的原有标注编辑保持可用。
- 语音支持 OpenAI、Grok、Gemini、DeepSeek、硅基流动、MiniMax、Qwen-TTS、豆包 Seed TTS、腾讯云和通用兼容语音／Chatterbox。现有原生 OpenAI 朗读使用固定 Realtime 模型；Grok、DeepSeek 使用服务规定的模型。Gemini、硅基流动、MiniMax、Qwen-TTS、Seed TTS 与通用兼容语音显示模型字段。腾讯云使用音色 ID，不展示内部 ModelType。未加入多人对话合成或创建／训练克隆音色的流程。
- 实时通话支持 OpenAI、Azure、Gemini、Qwen-Omni、豆包和 OpenAI Realtime 兼容接口。国内接入覆盖桌面／浏览器中的语音、字幕、静音、打断、任务交接与挂断；未加入视频输入。自定义接口仍需满足现有 Realtime 会话、音频与工具协议。
- Gemini 的语音回复与实时通话沿用同一密钥；Grok 图片和语音沿用同一密钥。OpenAI 语音密钥可供未另配密钥的通话使用。这些范围在相应表单中说明。

验证记录见 [AI 服务设置验证](verification/ai-service-settings.md)。

## 国内图片的配置与验证

图片连接可选择「豆包 Seedream」或「百炼／Qwen-Image」，在同一表单保存 API 根地址、密钥和模型。默认地址分别为 `https://ark.cn-beijing.volces.com/api/v3` 和 `https://dashscope.aliyuncs.com/api/v1`。百炼可换为官方地域／工作空间地址；模型权限与密钥必须匹配。地址改变后不会把原密钥发送到新地址。

原生设置中的「测试」只检查本地配置格式，不进行收费生成，也不宣称验证了 API 权限。实际图片生成、下载、附件保存、数量限制及备用服务已在隔离模拟环境验证；真实供应商账号与图像效果尚未实测。详情见 [国内图片接入验收](verification/domestic-images-20261128.md)。

单图编辑沿用同一图片连接：把参考图保存到 Bot 获准访问的工作目录后，让 Bot 使用 `edit_image`。硅基流动需选择 `Qwen/Qwen-Image-Edit-2509`、`Qwen/Qwen-Image-Edit` 或 `Kwai-Kolors/Kolors`；前两者不能无图生成，也不接受额外比例参数。模型不兼容时会在发起请求前说明，不会偷偷切换模型。Seedream 和百炼的建议模型同时支持文生图与单图编辑。具体协议、工具调用及边界见[图片编辑验收](verification/native-image-edits-20261128.md)。

硅基流动和 MiniMax 的真实语音验收仍待专用密钥配置；当前默认工作区及环境变量未配置这两项，用户目前无法配置，因此没有发起真实语音调用。

## 新增国内服务的配置

三类能力继续在同一 AI 页面内分别配置。硅基流动图片、Qwen-TTS、Seed TTS、腾讯云朗读、Qwen 实时和豆包实时各用自己的凭据，不自动借用聊天或其他能力的密钥。Qwen 朗读和 Qwen 实时即使来自同一百炼账号，也分别保存。

Qwen 实时地址为 WebSocket 地址；默认提供兼容 Qwen3.5 的地址，Qwen3.8 使用 `wss://业务空间ID.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime`，地域与密钥须匹配。更换 Qwen 地址或豆包 App ID 时，旧凭据失效，需要填写该目标的密钥。

豆包朗读的 Seed TTS 3.0 API Key 与实时服务的 App ID／Access Token 不是同一套字段。腾讯云朗读需要 SecretId 与 SecretKey，两个字段都遮罩且加密；模型内部参数由适配器处理，仅让用户选择有权限的音色。

本批只完成协议适配、配置与隔离模拟验收。所有真实厂商账号权限、模型在线可用性、延迟、音质和真实生成效果仍待专用密钥实测。完整证据见[国内服务补齐验收](verification/domestic-services-20261128.md)。
