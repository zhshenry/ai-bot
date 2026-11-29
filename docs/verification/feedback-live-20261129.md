# 反馈服务器与 GitHub 真实链路核查（2026-11-29）

结论：**AI Bot 当前尚未打通到 GitHub 建单。公网通信正常，现有 GitHub App 鉴权和私有仓库访问正常；阻塞在生产接收端不支持 `product=ai_bot`。**

本轮由用户明确要求核对“传输到服务器、GitHub 建单”的真实流程。使用独立客户端目录和一条明确标记的合成反馈；没有读取用户正式反馈历史、聊天或其他诊断，没有向 WeLink 发消息或调整 GrokBot 任务，没有部署、重启服务或修改权限。

## 本次实测

| 环节 | 实际结果 |
|---|---|
| HTTPS | `GET https://139.224.232.131/health` 返回 200、`{"ok":true}`，保持默认 TLS 证书校验。 |
| AI Bot 客户端提交 | 使用当前源码中的 `FeedbackService` 和独立构造的合成反馈记录，请求真实接收端。`POST /api/feedback` 返回 **400、`{"error":"unsupported_product"}`**。 |
| 服务器持久化 | 提交前、拒收后按原编号查询均为 404；以服务用户只读查询 SQLite，同一编号没有记录。客户端本机保留 pending＋错误，不能把该本机状态当作服务器已接收。 |
| GitHub | 连接器确认 `zhshenry/onosan-feedback` 为 private。服务器以实际服务用户、原 GitHub App 配置请求仓库级 Issues 写入令牌并完成 `checkAccess()`，返回 accessible／private=true。未输出密钥或令牌。 |
| 实际 Issue | 按本次反馈 UUID 搜索私有仓库，0 条；当前 `product:ai_bot` 搜索也为 0。由于接收端在产品校验处拒收，本次没有实际触发 GitHub 创建 Issue，不能宣称已验证建单成功。 |

本次反馈编号：`f33f862f-899d-45d4-825d-75aed8cbd787`。描述以 `[E2E TEST 2026-11-29]` 开头；平台、架构、页面和事件均为合成值。仅发送一次 POST，未创建测试 Issue，因此没有 Issue 需要关闭。去重检查以建单成功为前提，本轮未走到该步骤，没有为取得成功结果改用其他产品标识。

## 生产部署核对

使用现有阿里云 OAuth profile 只读确认上海轻量实例及 IP，然后执行一次受限诊断。云助手执行 `t-sh074htl4plwr28` 终态 Success、退出码 0；没有重装或改动共享服务。

- 实例：`1d8cd308e4594849a5b5cc894a7b89a1`，`cn-shanghai`，公网 IP `139.224.232.131`，Running。
- systemd：`onosan-feedback` 为 active／running，运行用户 `onosan-feedback`。
- 实际部署源码哈希为 `9595e2388e7bba302896a91b06a26d071be45e8ea366c2f03a01323862fb1db8`，与远端 `release.json` 一致；服务启动记录为 2026-11-25。
- 以远端实际 `normalize()` 对合成数据只读验证：`onosan_workbench`、`cmo_workbench`、`echobuddy` 支持；`ai_bot` 返回 400／unsupported_product。
- 本地 [payload.mjs](../../tooling/feedback-receiver/payload.mjs) 已有 `ai_bot` 映射，生产端尚未包含该映射。当前不能把本地实现或其他三个产品的历史验收当作 AI Bot 已上线。

## 下一步边界

先将 AI Bot 产品映射最小化同步到现有接收服务，保留其余产品、SQLite、GitHub App、Nginx 和证书；部署前须核对当前代码、备份并准备回滚。不要直接重跑首次安装脚本。

部署后沿用本次 UUID 再核对：接收回执 → 队列记录 → 唯一私有 Issue → `product:ai_bot` 标签 → 客户端 submitted → 同编号重复提交仍对应一个 Issue。若结果不明，只查原编号和执行 ID，不新建第二个测试反馈。真实 WeLink 和 GrokBot 接管仍是另外的未验收环节。

本轮完成验证和定位，**未执行生产修复，也未更改应用代码**。

## 证据

记录位于 `.aibot-scratch/compute-swas-open/feedback-e2e-20261129`。原始记录中的绝对路径保留执行时的值，查阅文件使用以下链接：

- [HTTPS 健康](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/health.json)
- [请求与回执](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/client-trace.json)
- [客户端结果](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/client-result.json)
- [拒收后查询](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/after-rejection.json)
- [服务器与 App 权限摘要](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/server-summary.json)
- [GitHub 仓库与 Issue 查询](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/github-check.json)
- [云助手执行记录](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/server-inspection.json)
- [汇总](../../.aibot-scratch/compute-swas-open/feedback-e2e-20261129/verification-result.json)
