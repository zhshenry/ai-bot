# AI Bot v0.2.4 正式版验收

2026-12-21 · [Windows x64 正式版](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4) 已发布并核对 GitHub Latest。

## 发布范围

用户在本次发版对话明确要求 RC 发布后转正式版。来源为已验收的 [v0.2.4-rc.12](release-v0.2.4-rc.12-20261221.md)，提交为 f0d951e5f4df152bf928bc59ec1c074de99f5bde。正式候选为 a5b7893f6466be42f06633af78807b0b006a3cfe。

复核 16 份交接，保留原功能和更新说明。差异仅涉及 package.json、数据格式发布版本、CHANGELOG 标题与应用内版本记录。重新构建安装包，保留原 RC 标签、预发布状态与四项资产。后续开发未并入。

## 验收结果

- [完整 Windows 回归](https://github.com/zhshenry/ai-bot/actions/runs/50684276942/attempts/1) 八片同轮通过。通过 41154 项，失败 0 项，跳过 1065 项，待办 3 项。跳过与待办未计入通过。
- [草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/50687699037) 和 [公开安装](https://github.com/zhshenry/ai-bot/actions/runs/50688201749) 通过。两个安装结果的应用包哈希一致，区别于 RC12。
- [从 0.2.4-rc.12 自动升级](https://github.com/zhshenry/ai-bot/actions/runs/50688201479) 通过，重启后确认 0.2.4。
- [从 0.2.3 自动升级](https://github.com/zhshenry/ai-bot/actions/runs/50688201086) 通过，重启后确认 0.2.4。
- 安装包 SHA256 为 ec252bd8bd100cd9897c669b02eb1b1e74490db0d0e875f08721f9d56516cb03。原始文件见[验收证据清单](evidence/release-v0.2.4-20261221/manifest.json)。

以上覆盖安装和升级。RC12 记录中的企业网络、真实账号及语义评估仍按原需求独立验证。
