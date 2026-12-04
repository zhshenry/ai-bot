# v0.2.2 发行证据

本目录保留原始报告，入口为[发行记录](../../release-v0.2.2-20261204.md)。[发行摘要](release-summary.json)汇总不同阶段；完整门禁、安装、升级不混为一个 run。

- [regression-provenance.json](regression-provenance.json)：RC、冻结正式候选、后续校验器提交各自的准确 SHA、run／attempt、真实 Windows／Node 环境、八份报告哈希及 job 耗时。原始大分片在本机 scratch 和对应 Actions artifact；后续校验器的原始失败分片额外保留为 [tooling-failed-shard1.json](tooling-failed-shard1.json)。
- [stable-source-rc.json](stable-source-rc.json)：正式包的已发布 RC 来源；[rc-assets.json](rc-assets.json)、[stable-assets.json](stable-assets.json)记录两组原始四项资产及 SHA256。
- [rc-draft-install/](rc-draft-install/)、[rc-public-install/](rc-public-install/)、[stable-draft-install/](stable-draft-install/)、[stable-public-install/](stable-public-install/)：实际下载摘录、原始安装报告、上下文、桌面日志及便笺截图。正式草稿成功报告为 attempt 2，首轮失败独立保存在 [stable-draft-first-install/](stable-draft-first-install/)，不被覆盖。
- [upgrade-from-v021/upgrade.json](upgrade-from-v021/upgrade.json)、[upgrade-from-rc1/upgrade.json](upgrade-from-rc1/upgrade.json)：真实内置 updater 安装正式包、自动启动新版本和原便笺 ID 保留；两次目标均为正式版，未启用预发布偏好。
- [stable-published-release.json](stable-published-release.json)、[rc-preserved-release.json](rc-preserved-release.json)：按数字 Release ID 回读的公开元数据；[stable-direct-upload-result.log](stable-direct-upload-result.log)记录正式安装器上传返回 201 和准确字节数。
- [surface-pins-comparison.json](surface-pins-comparison.json)、[tooling-surface-pins-local.json](tooling-surface-pins-local.json)、[tooling-renderer3.json](tooling-renderer3.json)：后续主干检查的独立失败和定点复核。正式候选的全门禁、全部 UI 通过不等于后续主干全绿。

安装／升级原始报告、日志和截图从各自输出复制；发行摘要、回归来源表和候选对照为按原始资料生成的索引，未改写失败或合并 attempts。目录不包含安装器、用户数据、真实账号凭据或模型调用。UAC／SmartScreen、Linux、真实 RC → 下一 RC 以及保持预发布偏好开启的实装升级范围见发行记录。
