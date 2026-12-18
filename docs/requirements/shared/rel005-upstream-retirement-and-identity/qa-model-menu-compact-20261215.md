# 模型菜单收窄与连接图标

## 第二次收窄

2026-12-18 · 只改简洁列表的宽度和对应测试预期。全功能面板、触发按钮、快捷键、收藏及管理账户操作沿用原实现。没有新增依赖、打包资源或测试入口。

| 场景 | 原预期 | 当前预期与实测 |
| --- | --- | --- |
| 展开简洁菜单 | 288px | ModelPicker.simple.test.ts 断言 256px，窄窗仍限制在视口内 |
| 顶部按钮移动 | 左坐标为右边缘减 288px | ModelPicker.dom.test.ts 核对移动前后均为右边缘减 256px |
| 行内信息 | 模型名按剩余宽度省略 | 中文示例两个名称、支持图片和勾选完整，英文图片提示较长时名称更早省略，悬停可看全名 |

先修改预期，两个测试分别在宽度和定位处失败。调整后六个文件 209 项通过。组件测试有 localhost:3000 拒绝连接日志。隔离 Chrome 在 1440px 和 390px 窗口检查中文浅色、英文深色，另查窄窗预设图标和超长模型名。五组均通过，浏览器无警告和错误。截图与结果在 `.aibot-scratch/verify-evidence/model-menu-256-1218/first-ui.json` 所列路径。未安装或发布。

## 首次收窄

用户要求截图中的模型下拉菜单窄一些，并恢复左侧图标。本项只调整简洁列表，从 324px 收到 288px；模型行已有空图标槽接入原 `InstanceProviderMark`，尺寸与既有分组及当前项一致。未配置图标的连接沿用原默认标记，已配置的预设或上传图标仍由同一组件读取，不根据模型名称猜测品牌。

## 行为与兼容

| 场景 | 原行为 | 当前预期与实测 |
| --- | --- | --- |
| 简洁菜单 | 固定 324px | 稳定后 288px，小窗继续按既有视口规则适配 |
| 模型行图标 | 只保留空槽 | 原 14px 连接标记显示；已有配置覆盖继续生效 |
| 首字母定位 | 从整行文字读取 | 从模型文字区读取，图标字母不参与匹配；其他行保留原规则 |
| 选择、图片能力及账号管理 | 原值、作用域和入口 | 保留 |
| 全功能面板、顶部模型按钮 | 原尺寸 | 保留 |

产品改动为菜单宽度常量、模型行图标及受图标文字影响的键盘匹配。修改三个既有测试文件中的预期，不新增用例。`ModelPicker.tsx` 已有并行的 renderTrigger 修改按磁盘内容保留，本项不覆盖其字段、设置流程或其他作者的改动。修改前文件原件保留在临时验证目录用于范围核对；未改协议、语言目录、模型目录、权限或依赖。

## 实际检查

更新旧预期后，原实现两文件 82 项中四项失败：宽度与三种所有者状态的图标断言。第一次恢复图标后的扩展集合为 137 通过、三项失败，定位到首字母被默认图标 P 影响，以及旧停靠断言仍使用 324px。修正模型文字匹配与三条坐标预期后，六文件 140 项全部通过。原件：[before.json](evidence/model-menu-compact-20261215/before.json)、[after.json](evidence/model-menu-compact-20261215/after.json)、[当前定向结果](evidence/model-menu-compact-20261215/after-keyboard.json)。各批次不相加。组件批次有 localhost:3000 连接拒绝日志，不将它描述为无日志；当前实际退出为零、断言全部通过，浏览器另行严格检查控制台。

现有 CI 自动发现这六份源码／测试的消费者，未改测试选择和打包配置。首轮在共用工作区执行的[标准源码回执](evidence/model-menu-compact-20261215/handoff-source/receipt.json)失败，原件保留：类型、范围 Lint 和前三项必需检查通过，关联批次 219 文件中 215 文件通过，2,952 项通过、17 项失败。16 项后台失败均在隔离服务启动时命中并行桌面连接代码 `PeerBridgeError` 的 TypeScript 参数属性，Node strip-only 模式拒绝加载，尚未执行各自业务断言；另有一项桌面状态文案断言与其并行修改不一致。模型菜单用例均通过。本项没有修改这些后台或桌面文件。

并行作者保存加载语法修复与桌面状态用例调整后，从提交 `756b8012d56d4375508a8374ce08f3d0dfa7ccfc` 建立临时验证工作树，逐文件复制当时共用工作区的全部 175 份修改／新增文件，包含本项六文件与并行依赖，避免运行期间继续读到不同版本。原 dev 未切分支，用户资料未复制；依赖复用原安装目录。来源、原始摘要及六文件范围见[快照清单](evidence/model-menu-compact-20261215/snapshot-manifest.json)，复制的原始字节另保留在 [overlay 归档](evidence/model-menu-compact-20261215/working-snapshot-overlay.tar)。[快照核对](evidence/model-menu-compact-20261215/snapshot-verification.json)确认固定输入、原件与当前六文件一致；[清理记录](evidence/model-menu-compact-20261215/cleanup.json)确认临时工作树已移除，原 dev 与共用依赖保留。

固定副本仍使用默认 schema 2 的标准入口，未推迟消费者或放宽断言。[固定副本源码回执](evidence/model-menu-compact-20261215/handoff-source-snapshot/receipt.json)前五项检查通过，自动发现 194 个消费者；关联批次 219 文件中 218 文件通过，2,968 项通过、一项桌面状态文案断言失败，后续必需检查未执行。两次源码回执均保留 failed，不作为标准交接就绪。

为判断该失败是否影响本次交付，在同一固定副本、相同单 worker 环境单独执行桌面文件，再仅临时撤回菜单宽度、图标和键盘三处产品改动后执行相同文件。两组均八项通过、一项失败，失败名称及信息逐字一致；随后恢复固定副本原始字节。见[独立性核对](evidence/model-menu-compact-20261215/independent-failure.json)、[有菜单改动](evidence/model-menu-compact-20261215/independent-with-menu.json)及[无菜单改动](evidence/model-menu-compact-20261215/independent-without-menu.json)。失败是 `DesktopAppCard.dom.test.ts` 在 `problem: offline` 时期待 unavailable 文案，而组件实际显示断开连接文案；属于并行桌面连接范围，本项不改其组件、翻译或断言。

当前菜单实现、140 项定向和五组实际界面已经完成；完整标准源码交接受上述独立问题阻塞，未宣称就绪。当前文档与证据另做标准交接；实际回执、当前六文件及全部日志摘要由[最终状态](evidence/model-menu-compact-20261215/final-status.json)记录，featureVerified 与 developmentReady 分别记录功能验证和标准交接状态，不认证其他作者功能或之后变化的整合候选。

## 真实浏览器

流程：聊天头部模型按钮 → 展开完成的 288px 菜单 → 检查图标、图片能力及勾选 → 首字母 g 与 Enter 切到 GLM → 鼠标切回 Deepseek → Escape 返回入口 → 账号管理发送原 engines 设置请求。模型连接和选择状态均为隔离夹具，不访问个人账号，也不代表真实模型调用。

Browser 插件未提供，使用已获准的独立 Chrome、全新上下文和 Asia/Shanghai 时区。使用原 `launchVerificationServer` 与 `mountPreview`，实际 React 组件、菜单及 Store 选择回调均参与；合成模型只在预览中更新，不连接用户应用。可运行入口及参数见[预览说明](prototype/model-menu-compact-20261215/README.md)。

| 环境 | 视口 | 当前结果 |
| --- | --- | --- |
| 中文 Daylight | 1440×900 | 通过 |
| 英文 Midnight | 1440×900 | 通过 |
| 中文 Daylight | 390×844 | 通过 |
| 英文 Midnight | 390×844 | 通过 |
| 中文 Daylight，预设图标及长名称 | 390×844 | 通过 |

五组均检查页面 URL／标题与实际内容、无框架错误遮罩、稳定宽度 288px、菜单不越视口、所有图标可见、图片状态、键盘及鼠标切换、勾选同步、Escape／选择后焦点返回及账号管理。预设 DeepSeek 标记确实渲染 SVG；长名称不撑大菜单，title 和无障碍标签保留全称。没有改变字号、行高或图片提示。英文名称在有限空间按原规则省略，完整名称仍可读取。

首轮导航等待完整 load 时超过 30 秒，未开始交互；改为 DOM 解析完成后继续等待实际组件和控件。第二轮读到了菜单展开动画中的 282.05px，未当作最终尺寸；改为等待该元素实际动画结束再量测，未增加超时或放宽断言。原件分别为 [first-ui.json](evidence/model-menu-compact-20261215/first-ui.json)、[second-ui.json](evidence/model-menu-compact-20261215/second-ui.json)。[当前五组结果](evidence/model-menu-compact-20261215/third-ui.json)全部通过，未解释 console 警告／错误和 pageerror 均为零。

已查看[中文窄窗](evidence/model-menu-compact-20261215/third-zh-daylight-390.png)、[英文深色宽窗](evidence/model-menu-compact-20261215/third-en-midnight-1440.png)及[预设图标与长名称](evidence/model-menu-compact-20261215/third-zh-daylight-390-preset-long.png)。与用户截图相比，仅收窄菜单并接回原图标，连接名、图片能力、选中勾与管理入口均保留；无待修的遮挡或越界。

准确候选完整 Windows、真实安装及发行未请求、未执行。本项未发布。
