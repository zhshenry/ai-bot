# REL021 Pi压缩恢复本地验收

本轮在根目录dev完成本地实现；不更新安装版，不发布。源码、测试和共享文档的准确SHA256见[manifest.json](manifest.json)，开发交接的最终状态、必测清单和实际日志见[最新原始回执](../compaction-recovery-handoff-20261209-attempt-2/receipt.json)。[首次交接](../compaction-recovery-handoff-20261209/receipt.json)因本项暂停判断前缀被识别为不存在的语言键失败，已改成明确的真实错误键并补三项例行暂停测试。证据快照改用.snapshot后缀，防止被当成另一个可执行测试。两者原件保留。完整Windows八片在准确候选上另验，不能用本地回执替代。

## 已运行与结果

| 检查 | 结果与原件 |
| --- | --- |
| 原四文件基线 | 88项通过，[baseline.log](baseline.log) |
| 原实现失败复现 | 五项全部失败，[reproduction.log](reproduction.log) |
| 最终定向回归 | 19文件469项通过，1项原有跳过，[JSON](targeted-final.json) · [日志](targeted-final.log) |
| 完整隔离服务与核心 | 2条服务场景、8条核心通过，[JSON](service-final-latest.json) · [日志](service-final-latest.log) |
| 暂停判断与语言键补验 | 例行恢复75项及语言守卫2项通过，[JSON](routine-keys-final.json) · [日志](routine-keys-final.log)；替换旧例行集合后，本项行为共474项去重通过，语言守卫另计 |
| 类型／文案／范围Lint／源码长度 | 通过，[类型](typecheck-final.log) · [语言](i18n-final.log) · [Lint](lint-final.log) · [长度](source-size-final.log) |
| 完整构建 | 通过，[守卫修复后构建](build-after-guard-fix.log)；已有大分包提示保留 |
| 服务打包与冒烟 | 最终代码[重新打包及冒烟通过](packaged-server-after-guard-fix.log)；首轮service-trust fetch失败[原件](packaged-server-final.log)，同一旧构建[诊断复核通过](packaged-server-diagnostic-retry.log)，首轮具体原因未确认 |
| 实际App隔离窗口 | 中文浅色宽窗与窄窗、英文深色窄窗；主聊天2/8进度可见，窄窗横向溢出0，无错误响应提示，[checks.json](ui-after/checks.json) |

## 实际服务证据

使用真实Pi SDK及独立服务、数据目录和合成历史。第一条暖机工具仅执行一次，第一次摘要HTTP200但第二段JSON无效；已发生用量保留。明确继续后复用通过的片段，未重复工具，摘要应用与会话保存记录使用同一attemptId，落盘后清理断点。第二条由主管真实委派，第二次自动委派没有新增摘要调用，改128K到256K预算后恢复。原始服务记录在service-originals/。

## 实窗发现与复核

首轮发现普通模式未显示数字、摘要进展仍触发首响应连接提示；修复后复核通过。原图保留在ui/，修复图在ui-after/。侧栏既有5秒文案保持逻辑未改变。Browser插件不可用，使用已安装Playwright和本次独立Chrome profile，关闭了本次资源。唯一控制台警告为夹具favicon404。

![中文宽窗](ui-after/progress-wide-zh.png)

![中文窄窗](ui-after/progress-narrow-zh.png)

![英文深色窄窗](ui-after/progress-narrow-en.png)

## 边界

普通持久会话及主管持久委派可跨运行恢复；ephemeral只保存本次运行内缓存，不改变其不保存原生会话的边界。来源变更、连接变更、坏缓存、Stop及迟到返回、单次/总体超时均有测试。主调用与审核新增诊断不重复入账，缺少供应商用量不能认定免费。缓存校验保证结构与来源关联，不能证明语义无损。未实测真实GLM、准确候选完整Windows、安装、升级或远端旧事故死因。其他作者的共享文件改动保留，以前后快照和manifest标记实际范围。
