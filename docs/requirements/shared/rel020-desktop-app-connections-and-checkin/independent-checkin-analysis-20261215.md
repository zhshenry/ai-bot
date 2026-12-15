# TRAE CN／Qoder CN 独立签到可行性 · 2026-12-15

## 结论与证明范围

两家都有可实施的独立签到路径：浏览器授权 → AI Bot 保存自己取得的凭据 → 自动续期 → HTTP 查询／领取／回查。请求逻辑本身不要求桌面窗口常驻，适合向 WorkBuddy 的签到通道对齐。

本轮读取当前安装程序的公开代码，在独立 Node 进程中执行其中的原生函数，用合成账号、注入的设备元数据和自建 loopback 服务验证，13 项通过。**这证明当前请求生成、续期签名和调用流程可独立运行，不证明厂商服务器已经接受真实设备、授权或领取。**没有真实登录／签到，没有读取用户凭据，也没有启动或改变用户的 Desktop。

产品连接器本轮未修改；安装版仍使用既有桌面通道。正式接入、真实设备初始化和厂商端到端验收继续待完成。

## 当前依据

| 项目 | WorkBuddy 对齐基准 | Qoder CN | TRAE CN |
| --- | --- | --- | --- |
| 本轮版本 | 现有 `workbuddy-api.ts` 实现 | 本机 0.6.9 | 本机 **3.4.33** |
| 授权 | 浏览器授权、状态轮询 | 浏览器设备授权、PKCE、nonce、凭据轮询 | 本地回调、PKCE、设备公钥绑定 |
| 续期 | 独立保存刷新凭据 | `/api/v1/deviceToken/refresh` | `ExchangeToken`、P-256 设备签名 |
| 签到 | 状态／领取／回查 HTTP | campaigns 查询与指定活动 claim | checkin_credits 状态与 claim |
| 是否必须开着窗口 | 当前签到实现不依赖 | 请求逻辑不依赖；真实设备组件尚未验收 | 请求逻辑不依赖；真实设备注册尚未验收 |
| 完成层级 | 已有产品实现 | 当前原生代码＋隔离协议验证 | 当前原生代码＋隔离协议验证 |

旧 OnOSan 只作为协议线索。本轮直接核对当前产品，未迁移旧工作台 Token 或用户数据。TRAE 历史适配中的注册设备 ID 不能拿 OS machine ID 替代；当前设备服务实现仍须按新版验证。

## Qoder CN 的独立通道

- 当前产品配置为 `productId=qoder-cn`、`bizVariant=qoder`，prod client ID 为 `732aef47-9cf2-46a2-95fe-4cebb5d0d1fa`，stable redirect 配置为空。旧 QoderWork 的 client ID 和 `qoder-work-cn://` 回调不能直接复用。
- 当前原生流程生成 `/device/selectAccounts` 授权参数，并包装为 `/users/sign-in` 浏览器登录。AI Bot 可保存自己的 verifier／nonce，通过 `GET /api/v1/deviceToken/poll` 领取本次授权凭据，不需要 Desktop 窗口接收回调。
- 续期为 `POST /api/v1/deviceToken/refresh`。必须原子保存旋转后的 access／refresh token，不能持续使用旧 refresh token。
- 签到读取 `GET /sash/api/v1/me/campaigns`，领取为对应活动的 `POST /sash/api/v1/me/campaigns/:id/claim`。只处理每日 Credits 活动，不把推荐、新人或其它权益作为每日签到。
- 原生通用 HTTP 客户端会在未授权的读取后续期并补读一次；写请求不会自动重放。结果不明时应查状态。
- 当前程序带独立 `runtime-info.exe` 设备组件，调用包含 `--account-stdin`。它不等于整个 Desktop 必须运行，但真实组件的账号输入、风险元数据和服务器接受情况尚未执行验证。

本轮从 `app.asar` 读取 `out/main/electronMain.js`、`out/main/chunks/BVxBfgIk.js` 的当前实现。原生函数名、偏移及 SHA256 记录在原始证据中，不把混淆函数名作为长期接口。

## TRAE CN 的独立通道

- 当前 IDE 登录包含 PKCE、本地 `/authorize` 回调、`login_channel=native_ide`、个人登录范围及设备公钥信息。必须使用当前 IDE 参数，不能混入 SOLO 客户端配置。
- 授权码换票和续期均为 `POST /trae/api/v3/oauth/ExchangeToken`。当前 IDE client ID 选择分支的缺省值为 `ono9krqynydwx5`。
- 续期签名使用 P-256，签名内容关联 HTTP 方法、路径、client ID、refresh token、时间戳和随机 nonce。AI Bot 可独立生成并保存自己的设备密钥；仅复制一个 Token 不足以长期续期。
- 查询为 `POST /trae/api/v2/ug/checkin_credits/status`，领取为 `POST /trae/api/v2/ug/checkin_credits/claim`；当前 IDE body 使用 `req_source:1`。HTTP 200 与业务成功分别判断。
- 当前设备注册经过原生 AHA／device service，必须取得厂商认可的原设备身份。原型只注入了合成元数据，**没有证明首次设备注册可完全脱离厂商组件**。实际可能需要首次打开原应用或使用对应原生组件完成初始化；这和每天都要开着原应用是不同的条件。
- 当前本机已经升级到 3.4.33，现有 AI Bot Desktop bridge 仅声明 3.4.25。本轮版本守卫已真实捕获差异，未擅自扩大生产版本支持范围。

本轮直接读取当前安装的 `resources/app/out/main.js` 与 `product.json`。登录 URL 的个人范围字段为静态核对；PKCE、密钥生成、签名、换票请求、签到请求的原生函数已实际执行。

## 隔离验证

[可复现原型](prototype/independent-checkin-20261215/verify.mjs)在独立进程提取并执行当前厂商函数。HTTP 传输仅映射到随机 loopback 端口，没有请求厂商服务；平台服务与设备字段显式注入，不能将其当作已完成设备注册。进程退出前关闭自己的 HTTP 服务和连接。

```powershell
node docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/independent-checkin-20261215/verify.mjs
```

版本、原生函数摘要、请求方法／路径／字段名及每项断言见[首次通过原始输出](evidence/independent-checkin-20261215/native-proof-first.log)。不输出真实 Token、私钥或聊天。原始[版本守卫失败](evidence/independent-checkin-20261215/initial-version-guard.log)与[原型上下文依赖失败](evidence/independent-checkin-20261215/initial-context-failure.log)按字节保留，没有覆盖为成功。

| 原生代码验证组 | 实际通过项 |
| --- | --- |
| Qoder 授权与续期 | 当前产品授权 URL、PKCE、poll、refresh 旋转 |
| Qoder 调用边界 | GET 401 后仅续期补读一次；POST 401 不重放；响应丢失只回查；其它 origin 拒绝 |
| TRAE 授权与续期 | PKCE、P-256、公钥验签、篡改拒绝、授权码／刷新请求字段 |
| TRAE 签到与账号 | 状态→领取→回查、IDE 参数；账号变化时在提交前拒绝 |

这不是完整产品防重、定时权限或 CSV 验收。13 项中部分共用一个原生函数；总数不能扩大解释为 13 个真实厂商场景。

## 接入方式与完成条件

1. 保留原应用入口，为每家增加独立签到授权状态；Desktop 关闭时会话不可用，但已验证的签到通道可以单独可用，不启动原 IDE。
2. 在当前机器完成自己的浏览器授权与合法设备初始化，将凭据、刷新令牌及必要设备密钥保存到现有保险库。设备注册暂未验证时明确显示未就绪，不能拿随机 ID 或其它账号的凭据兜底。
3. 两家适配接入现有状态／领取／回查和按账号、活动、周期的防重记录。读取可在续期后补读；领取请求结果不明只回查。令牌账号变化须重新核验，不能继承原账号授权。
4. 继续由已授权 Bot 调用连接器，复用已有例行授权和执行记录。按用户后续更正，CSV 属于个人文件任务，不进入三家连接器；用户要求时由普通文件工具处理。签到独立授权不能扩展为桌面会话控制或文件写入权限，见[实施记录](independent-checkin-implementation-20261215.md)。
5. 在自建隔离厂商夹具完成权限、并发、续期、重启、CSV 和代理打包后，另用受控测试账号验证浏览器登录、合法设备注册、真实状态及一次领取回查。**关闭所有目标 Desktop 进程后，跨 token 过期续期并完成查询／领取回查**才算“不依赖 Desktop 常驻”的端到端验收。不能用本轮 VM 结果抵扣。

后续产品修改重点是两家各自的签到 auth／API adapter、保险库用途和当前连接摘要；Bot 签到与 CSV 共用流程应继续复用，不另造一套调度器。具体实现文件与回归范围在生产开发开始前按当前源码重新核对。

## 官方边界与资料

- [Qoder CN 活动规则](https://docs.qoder.cn/zh/events/100credits)明确列出桌面端、移动端和 IDE 领取渠道。已找到的内部 HTTP 流程不能称为官方向第三方承诺的公共签到 API；活动及资格以实际返回为准。
- [TRAE 套餐与计费](https://docs.trae.cn/ide_plans-and-billing)说明每日签到奖励，但不是第三方签到接口契约。原生请求协议仍有版本依赖。
- [现有两家 Desktop 接入](qoder-trae-connectors-20261214.md)与本轮独立签到研究分别记录；本轮未发版。
