# RC2 完整 Windows 环境认证调整提案

2026-12-11。尚未修改工作流、发布门禁或规范。语音回归修复独立进行。

## 实际证据

同一候选 `95a1fcc158fa97e49fef1edb67b8c2ecdc23179e`，run `48595488372` attempt 1 的八份原始 ZIP 已保存并校验 GitHub SHA256。六片使用 `win22-20261129.381.1-X64-24.22.3`，两片使用 `win22-20261207.389.1-X64-24.23.0`。现有 `validateCiProof` 要求完整环境字符串相同，现有 `node-version: 24` 在已安装缓存中解析出不同 patch。普通 GitHub hosted runner 不提供指定历史镜像小版本的选择，见 [GitHub runner-images 维护者说明](https://github.com/actions/runner-images/discussions/8674)。

此外一片有语音功能回归、一组 renderer 在导航前停留空白页；两者按原验收处理，本提案不将任何失败改成通过。

## 拟修改的确切范围

1. `.github/workflows/ci.yml` 的 `vitest` job 及 `.github/workflows/ai-bot-acceptance.yml` 的 Windows 八片固定 `node-version: '24.22.3'`。仍为 Windows 2022 x64、八片各两 worker，不减少用例，不增加重试／超时。
2. `scripts/release/release-progress.mjs` 仍要求八片来自同一 SHA、run、attempt、三天有效期、真实通过的测试步骤和完整报告。逐片验证 `win22-<ImageVersion>-X64-<NodeVersion>`，Node 完整版本必须相同；允许 Windows 2022 托管镜像的小版本不同。返回 proof 新增 `environments: [{shard, runtime}]` 保存八个真实环境，`runtime` 汇总全部实际镜像版本（排序后用 `_` 连接）与唯一 Node 版本，不伪称镜像相同。
3. `scripts/release/release-progress.node-test.mjs` 增加“同 Node、不同实际镜像可通过且八份环境被保留”的验证；不同 Node、非 Windows 2022、错误架构、分片失败／缺失、不同 SHA／attempt、过期原件继续拒绝。
4. `docs/operations/release.md` 明确更新该环境规则；REL002 的提案、原任务记录、需求总表和本次发行记录同步登记授权与验证。已有原件及历史失败不追改。

已有 `windows-regression.mjs` 的自动复用选择仍保守要求与调用方的单一环境完全匹配；本轮不扩大其复用范围。发布的认证消费端逐片保留实际环境。

## 验收与代价

先跑环境拒绝／允许契约、CI 结构检查和语音回归，再以新准确候选生成交接、本机预检与完整远端八片；全部通过后只构建一次，真实安装与两条升级保持。额外工作主要是新候选约 30 分钟的完整 CI，可与本机预检并行；具体不承诺固定时长。

该调整改变“八片镜像版本必须相同”的既定条件，因此按 `docs/standards/README.md:39` 需用户明确选择。风险是 Windows 镜像自带工具小版本存在差异；实际镜像、固定 Node、每片原始报告和 SHA256 全部保留，失败仍阻塞。若不调整，保留原规则，不能发布混合环境结果，需要等待托管镜像统一或另行安排固定镜像的 runner。
