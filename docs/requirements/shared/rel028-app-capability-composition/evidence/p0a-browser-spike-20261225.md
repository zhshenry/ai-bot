# REL028 P0-A 技术验证记录：内置浏览器网络拦截与独立分区隔离

- 日期：2026-12-25
- 性质：**真实 Google Chrome 隔离夹具技术验证（Spike）**，未改动主程序业务源码（`server/`、`src/`、`shared/`），不等同于正式 `P4` 实施验收或 Electron 桌面窗实机联调。
- 测试环境：Windows + 真实 Google Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）+ 仓库真实 `BrowserService` / `LocalBackend` / `CdpBrowser` / `CdpPage` / `FileChoosers` / `ProfileControl` / `PaneBackend.panePartition` + 本地环回双站点 `FixtureServer`（`127.0.0.1` + `localhost`）
- 验证脚本：`.aibot-scratch/verify-tools/rel028-p0a-browser-spike.ts`
- 运行命令：`$env:AI_BOT_CDP_E2E="1"; $env:AI_BOT_BROWSER_SANDBOX="0"; $env:AI_BOT_CDP_TEST_TMP="$PWD\.aibot-scratch\verify-evidence\p0a-tmp"; node --experimental-strip-types .aibot-scratch/verify-tools/rel028-p0a-browser-spike.ts`
- 运行结果：**通过**（退出码 `0`，输出 `P0A_BROWSER_SPIKE_PASSED`，同时实证捕获 **2 处关键安全实现陷阱** 并验证了正确解法）

---

## 一、实证捕获的两处关键陷阱（直接指导 `P4` 实现）

### 陷阱 1（高危）：现有 `AuthChallenges.watch` 与二次 `Fetch.requestPaused` 存在竞态放行
- **实测证据（A0）**：`LocalBackend`（[backends.ts#L202](../../../../../server/browser/backends.ts#L202)）与 `PaneBackend`（[pane/backend.ts#L78](../../../../../server/browser/pane/backend.ts#L78)）均默认开启 `handleAuth: true`，导致 [auth.ts#L34-L36](../../../../../server/browser/cdp/auth.ts#L34-L36) 先注册了无条件 `Fetch.continueRequest` 监听。实测直接叠加第二个 `Fetch.requestPaused` 监听时，被禁止的 `POST /api/submit` 因竞态被 `AuthChallenges` 抢先放行并命中服务端。
- **已验证解法（A1 + A2）**：`P4` 必须引入**单会话唯一权威 `FetchCoordinator`**，统一接管 `Fetch.enable({ patterns: [{ urlPattern: "*", requestStage: "Request" }], handleAuthRequests: true })`、`Fetch.requestPaused`（先判开放式 Web 策略再决定 `failRequest` 或 `continueRequest`）与 `Fetch.authRequired`。实测同一会话下 HTTP Basic Auth（`401 → 200 AUTH_OK_ALICE`）与物理写拦截 **100% 共存**。

### 陷阱 2（高危）：跨站 OOPIF `<iframe>` 会绕过仅挂在主页面会话上的 `Fetch.enable`
- **实测证据（A4）**：主页面位于 `127.0.0.1`，内嵌跨站 `localhost` iframe（真实 Chromium OOPIF，位于独立 `CdpSession`）及 Dedicated Web Worker：
  - Dedicated Web Worker 发起 `POST /api/worker-write`：被主会话 `Fetch.enable` 拦截（服务端命中 `0` 次）；
  - 跨站 OOPIF `<iframe>` 发起 `POST /api/iframe-write`：**未被主会话 `Fetch.enable` 拦截**（`oopifCaughtByMain = false`）；
  - 将 `FetchCoordinator` 挂载到子 OOPIF `CdpSession` 后，跨站 iframe `POST` 被 **100% 物理拦截（服务端命中 `0` 次）**。
- **P4 强制要求**：在 [page.ts#L162](../../../../../server/browser/cdp/page.ts#L162) `CdpPage.#child` 与 [targets.ts#L69](../../../../../server/browser/cdp/targets.ts#L69) `setUpDocumentSession` / `setUpWorkerSession` 中，必须在发送 `Runtime.runIfWaitingForDebugger` **之前**为每个子 `iframe` 会话（及 worker 会话作纵深防御）同步启用 `FetchCoordinator`。

---

## 二、全部 8 项验证结果明细

| 编号 | 验证项 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| **A0** | 现有 `AuthChallenges` 竞态复现 | ✅ 已复现定位 | 二次挂载监听被抢先 `continueRequest`，确认 `P4` 必须统一协调 |
| **A1** | 统一 `FetchCoordinator` + HTTP Basic Auth 共存 | ✅ 通过 | 单一 `Fetch.enable` 下 `401` 触发 `Fetch.authRequired` 并凭据应答返回 `200 AUTH_OK_ALICE` |
| **A2** | 只读模式全向量写拦截 | ✅ 通过 | `GET /api/expenses` 返回 `200`；`fetch POST`、`XHR PUT`、`XHR DELETE`、HTML `<form method="POST">`、`navigator.sendBeacon` 全部物理阻断（**0 次命中服务端**） |
| **A3** | GraphQL 单端点（`POST /graphql`）请求体解析与 Fail-Closed | ✅ 通过 | `query` 只读放行（`1` 次命中）；`mutation`、非法文本、multipart `FormData` 全部 Fail-Closed 阻断（**0 次命中服务端**） |
| **A4** | 跨站 OOPIF `<iframe>` 与 Web Worker | ✅ 发现并验证解法 | Worker 被主会话拦截（`0` 次）；OOPIF 需子会话挂载 `FetchCoordinator`，挂载后 **0 次命中服务端** |
| **A5** | 宿主接管文件选择框 + 未授权上传阻断 | ✅ 通过 | `Page.setInterceptFileChooserDialog` 成功拦截 `<input type="file">`，`FileChoosers.answer` 注入 `invoice-001.pdf`，随后未授权 `POST /api/upload` 被物理阻断（**0 次命中**） |
| **A6** | `REL019` 用户接管立即中止 Bot 自动操作 | ✅ 通过 | `ProfileControl.take` 后 `agent_browser_status` 返回 `heldByPerson: true`，自动化 `agent_browser_click` 立即抛出 `BROWSER_CONTROL_REFUSAL` |
| **A7** | 多 Bot 同业务账号独立浏览器分区隔离 | ✅ 通过 | ① 真实 Chrome 下 `bot:bot-dev:expense` 与 `bot:bot-admin:expense` 使用同一 `accountIdentity = zhangsan` 各自持有独立 HttpOnly Cookie 与 `localStorage`（零串用），`bot-dev` 登出清除 Cookie 后 `bot-admin` 会话完全不受影响；② `PaneBackend.panePartition` 为 `bot:bot-dev:expense` / `bot:bot-admin:expense` / `shared:expense:zhangsan` 生成 3 个互异 `persist:aibot-pane-<hash>` 分区，与现有 [profile.ts#L10](../../../../../server/browser/chrome/profile.ts#L10) `KEY` 规则天然兼容 |

---

## 三、待在 `P4` 正式实施时补齐的验证边界
- 本次实测在 `LocalBackend`（真实 Google Chrome）完成全量 CDP 验证，并对 `PaneBackend` 的 `panePartition` 分区隔离与 [endpoint.ts#L86](../../../../../server/browser/pane/endpoint.ts#L86) `Fetch.*` 放行规则完成静态核对；Electron 桌面窗 `PaneBackend` 实机下的 `FetchCoordinator` 与跨站 OOPIF 拦截将在 `P4` 隔离实窗验收中补齐。
- 本次未测试真实企业 SSO 站点与生产账号；`P4` 开放 `Web-A / Web-B / Web-C` 前仍需按阶段验收门禁逐级验证。
