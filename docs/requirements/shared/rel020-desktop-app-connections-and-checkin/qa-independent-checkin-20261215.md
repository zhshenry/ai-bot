# 独立签到与个人文件任务分离 · 验收记录

2026-12-15。归属 [REL020](proposal.md)，范围与契约见[实施说明](independent-checkin-implementation-20261215.md)。本轮不发布、不改用户账号、不操作真实签到或 Desktop 聊天。

## 行为与兼容

- 三家连接器只负责授权、账号核验、查询、领取、回查、签到防重账本及执行回执。删除内置 CSV 写入和补写任务；旧文件、个人指令、普通文件工具和旧回执读取保留。
- TRAE／Qoder 新增独立浏览器授权和 HTTP 签到。同一应用入口分别连接签到与 Desktop 会话；签到不启动 IDE，断开 Desktop 不撤销独立签到。设备缺失时提示先完成原生初始化，不生成替代身份。
- 有效签名例行仅放行当前 Bot、当前账号的两个内置签到工具；文件和其他工具仍走原权限。Pi 与 Chat Completions 使用共同判断，外部原生 CLI 仍保留厂商审批规则。
- 接口不明、账号变化、设备变化、授权撤回、周期改变和写入结果未知时不能重放领取。保留原生聊天和其他连接器行为。

## 协议依据

只读核对本机 Qoder CN 0.6.9 与 TRAE CN 3.4.33 的程序代码及公开产品元数据，没有读取其 token、cookie 或私钥。

| 当前实现依据 | 核对结果 |
| --- | --- |
| Qoder 浏览器授权 | 当前产品 client、PKCE、nonce、账号选择回调；不复用旧 QoderWork 配置 |
| Qoder 设备信息 | `com.qodercn.app.stable/auth.machine-id` 与 `resources/umid/runtime-info.exe`；原生组件取首行结果后自行结束，不启动 Desktop |
| Qoder 有效期 | 当前 `expires_in` 为毫秒；200 无 token、202、404 均继续等待授权 |
| TRAE 设备与版本 | 已注册设备 ID、OAuth machine ID、独立 P-256 密钥分别核验；授权使用 `tronBuildVersion`，不拿应用版本代替 |
| TRAE 回调 | 本机临时端口、固定回调路径、Host、trace、来源及单次消费；允许当前双重编码的授权结果 |

这些是当前版本的代码与隔离协议证据，不能替代真实厂商的授权、设备资格或领取验收。

## 实际验证

| 范围 | 结果与原件 |
| --- | --- |
| 完整前后端类型、范围 Lint | [核心交接](evidence/independent-checkin-implementation-20261215/handoff-core/receipt.json)第 1、2 项通过 |
| 实际服务构建与包内启动 | 同回执第 3 项通过，包括打包入口与 compile cache 两次启动；[包内容核对](evidence/independent-checkin-implementation-20261215/package-contents.json)确认两家独立签到实现存在、旧 CSV 写入／重试器不存在；不等于安装器验收 |
| CI／选测契约 | 同回执第 4 项通过 |
| 双语／宽窄最终界面 | [24 组实际组件结果](evidence/independent-checkin-implementation-20261215/ui-final/result.json)通过；授权点击只请求 checkin/login，未访问厂商或用户浏览器 |
| 三家 Pi 闭环原件 | [WorkBuddy](evidence/independent-checkin-implementation-20261215/pi-success/workbuddy-desktop.json)、[Qoder](evidence/independent-checkin-implementation-20261215/pi-success/qoder-cn-desktop.json)、[TRAE](evidence/independent-checkin-implementation-20261215/pi-success/trae-cn-desktop.json)各一次领取并回查；两家独立签到没有 Desktop 连接，默认 ask，续期各一次，没有 CSV 写入 |
| 连接器、Bot 例行、工具权限及兼容 | 核心失败后按原必测清单单独执行[剩余检查](evidence/independent-checkin-implementation-20261215/remaining-checks-attempt-2/result.json)，逐项结果以原始记录为准；续跑不代替成功标准回执 |

剩余五组必需检查均通过，主回归为 37 文件／1,145 项；前后 36 个范围文件指纹不变，并与首次核心回执一致。之后仅补修服务繁忙分类：TRAE `9074` 和 HTTP `429` 返回 busy，设备校验的 `9095`／`11140` 仍单独拒绝，领取结果仍不自动重放。[修复前复现](evidence/independent-checkin-implementation-20261215/busy-red.log)保留三项失败；[最终增量](evidence/independent-checkin-implementation-20261215/final-delta/result.json)对四份 HTTP／夹具源码及三份语言文件重新核验，6 文件／68 项、完整类型、服务包、文案和 Lint 均通过，前后指纹不变。两个测试批次有重叠，不能相加作为独立用例总数。

[元数据标准交接](evidence/independent-checkin-implementation-20261215/handoff-metadata/receipt.json)完成文案、原型 Lint 与 CI 契约，仍受相同三项公共守卫失败阻断。最终范围、当前字节摘要、各回执差异及后续待验写入[收尾记录](evidence/independent-checkin-implementation-20261215/final-status.json)；该记录不充当成功标准交接。原核心和元数据失败原件均未修改。

原型使用新建临时资料目录、合成账号、回调与厂商 loopback 服务。真实 Pi 走完整服务进程和工具通道；测试不把模型口头回复当成签到完成，而核对连接器账本、回查与执行回执。个人 CSV 用原字节比较，未授予签到以外的文件权限。

## 失败记录与交接边界

核心标准交接在 source-guards 阶段失败，原始日志、退出码和 SHA256 保留；本轮不降低守卫，不将后续单独通过的检查拼成成功标准回执。

| 失败 | 范围定位 |
| --- | --- |
| AttachmentPreview 文件长度 | 当前 1,038 行，`HEAD 756b8012d56d4375508a8374ce08f3d0dfa7ccfc` 为 1,025 行，守卫上限 1,025；该文件不在本次 36 文件核心范围 |
| 资料库剪贴板两项断言 | `LibraryTab.tsx` 直接调用 `navigator.clipboard?.writeText`，守卫要求 `copyText`；该文件不在本次核心范围，HEAD 没有这次新增调用 |

以上失败都由守卫直接扫描对应 UI 源码触发，与签到、CSV 退役和权限判断无依赖；作为并行界面改动的独立维护事项保留。仍会阻断整个工作区的标准交接，不能称当前候选就绪。

初次续跑脚本缺少 pnpm 运行入口而中止；其 `remaining-checks/` 原件保留。修正验证器入口后的实际检查使用全新 `remaining-checks-attempt-2/`，不改原失败回执。早期 HTTP 解析、隔离环境传递、工具名字夹具和例行通用审批的失败均保留在 scratch；修复审批时仅增加受签名限制的内置工具放行，未将例行改成 Full access。

## 待外部验收

真实浏览器授权、服务端设备资格、原生组件在目标电脑上的接受结果，以及关闭 Desktop 后跨凭据过期的真实签到仍待受控验收。首次设备初始化可能需要原应用。外部 CLI 引擎审批、完整准确候选 Windows 八片、安装／升级及发布均不由隔离测试认证。
