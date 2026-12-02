# Windows 完整复跑与模型夹具更新 · 2026-11-30

## 分片启动异常与定向复查

候选 `996df8d206bb91a0fb80da3d120a20c6c7635700` 的 [run 46690319795](https://github.com/zhshenry/ai-bot/actions/runs/46690319795) 有七个分片完成测试，覆盖 2486 个文件，34285 通过、208 失败、936 跳过。第八分片因 `vitest/runners` 模块加载失败，产生 357 项启动错误并生成空报告。安装门禁跳过，完整回归结果沿用下一节。

测试运行器改用 Vitest 4.1 的 `TestRunner` 导出，保留既有 CI 重试名单、次数和记录。定向检查 2 文件 449 项通过。另有 18 文件 642 项通过，覆盖设置链接、语言回退、显示及例行任务的实际行为。类型、Lint 和中英词汇检查通过。电子桌面和迁移前置检查在本机遇到创建符号链接的 EPERM，保留原有安全测试，在有权限的 Windows runner 核验。

## 最新全量结果

候选 `199215239caf133cac0687a2c15d0d367f69c379` 的正常 Windows [run 46749985858](https://github.com/zhshenry/ai-bot/actions/runs/46749985858) 已收齐八个分片，共 2843 个文件。38897 通过、0 失败、1023 跳过。真实 NSIS 当前用户安装、首次启动和写入便利贴通过。首次强制结束后重启时，Electron 加密状态尚未落盘，保险库密钥解锁失败。完整安装验收待修复复跑。 [安装任务](https://github.com/zhshenry/ai-bot/actions/runs/46749985858/job/143017822762)。

[分片与同提交的安装证据](evidence/closure-20261130/windows-vitest-199215239c.json)。WeLink 按用户要求后补。

本机隔离 Electron 对照复现了旧格式在首次强制结束后无法重启，正常退出再启动能够解锁。Windows 新建保险库密钥改用当前用户的系统保护，保留既有密钥的读取。真实 Electron 进程在配置加密状态尚未落盘时被强制结束，第二进程恢复了同一个密钥。7 项密钥测试以及类型、Lint 已通过。

### 安装重启复验与灵动岛语言修复

候选 `30b9bae0210b8bda11ac312c316f3690618af154` 的正常 Windows 第二次运行收齐八份同提交分片报告，共 2843 个文件、38897 通过、0 失败、1023 跳过。第 2 分片首次因本机测试端口被占用而无法启动主 API，单独重跑后通过。原始两次分片报告均已保留。[Windows 回归第二次运行](https://github.com/zhshenry/ai-bot/actions/runs/46755690100/attempts/2)。

同一提交的真实 NSIS 安装通过。安装包 SHA-256 为 `79c6cba38a6d9758b2ef6c74ee00735b821ea3248826202e95d7a3b8ac085074`。当前用户首装、应用启动、置物架创建与读取便利贴，以及强制退出后的同版本重启均通过。后续独立的隔离桌面步骤失败，截图显示灵动岛标题已是中文，欢迎提示和聊天输入框仍是英文。[安装及隔离桌面任务](https://github.com/zhshenry/ai-bot/actions/runs/46755690100/job/143047415739)。

本机保持灵动岛聊天窗口打开，在中英文间切换，复现欢迎提示和聊天输入框没有跟随语言变化。聊天组件改用现有语言订阅后，18 项隔离桌面检查通过，包含已打开窗口的双向切换、聊天、反馈预览和重启。另有 31 个相关回归文件的 234 项通过。主 API 夹具在启动前探测请求与 webhook 端口。

候选 `4214dd1b2c9acc601b6eb0ca6f88f84b028d2c4d` 首次运行中，第 7 分片的实时文件夹更新断言失败，另外七个分片通过。第 7 分片在第二次运行通过，全部 2843 个文件共 38897 通过、0 失败、1023 跳过。第二次运行的安装前迁移检查因 Windows 拒绝绑定反馈去重测试的临时端口而停止。第三次运行完成同提交的真实 NSIS 当前用户安装和强制退出后重启，安装包 SHA-256 为 `7027b985d249ed3cb5e205d4ee9948a6cb20d72f73c119d5605880be352b2af1`。独立的隔离桌面检查已完成初始中文界面与操作，随后报告 DevTools 导航错误。全部原始报告及错误日志均已归档。[第三次 Windows 安装任务](https://github.com/zhshenry/ai-bot/actions/runs/46764214287/job/143077643748)。

## 上一轮全量结果

候选 `9c544536f8e705607d83d3e502fc4fcb521d6a5f` 的正常 Windows [run 46746386992](https://github.com/zhshenry/ai-bot/actions/runs/46746386992) 已收齐八个分片，共 2843 个文件。38868 通过、29 失败、1023 跳过，7 个失败文件。安装门禁因前置回归失败而跳过。

[分片报告、摘要校验值与失败清单](evidence/closure-20261130/windows-vitest-9c544536f8.json) 绑定该候选 SHA。WeLink 按用户要求后补。

回归中有 27 项失败来自对仍关联例行任务的执行记录限制过宽。保留原有例行任务跟进、后台排队和团队审批，明确验证跟进结束后形成的归档记录拒绝续写。另两项改为等待实际浏览器导入回执和凭据续跑落库。

本机五个文件 42 项通过，覆盖真实 Pi 回答、容量与电脑权限、凭据卡的终态、浏览器导入范围。隔离桌面另有 17 项验收通过，包含重启持久化与反馈脱敏预览。

## 上一轮全量结果

候选 `98da6e14574924c6087cd7a98d1b251140af45f9` 的正常 Windows [run 46739776739](https://github.com/zhshenry/ai-bot/actions/runs/46739776739) 已收齐八个分片，共 2843 个文件。38853 通过、41 失败、1026 跳过，33 个失败文件。安装门禁因前置回归失败而跳过。

[分片报告、摘要校验值与失败清单](evidence/closure-20261130/windows-vitest-98da6e1457.json) 绑定该候选 SHA。WeLink 按用户要求后补。

## 最近的定向复查

在上一轮 41 项失败的基础上，复查已完成例行任务接收新消息、未读标记、历史记录、团队可见范围、当前模型菜单和 Windows 浏览器登录。Pi 退出与重启使用实际流式回复，技能评测继续核对三个有无技能对照。跨设备迁移核对等待任务只按所属 Bot 和指定键取消。备份校验保留了真实文件边界及读写并发用例。

35 个文件的定向复查去重后 290 通过，3 项既有平台条件跳过。其中卡片文件仅执行本轮修正的并发用例。类型、Lint、中英词汇检查和隔离打包服务启动通过。完整 Windows 分片和 NSIS 安装继续从新候选提交验证。

## 上一轮全量结果

候选 `e3a57f0a8e11b1e453e6752f8526b11057ca11bf` 的正常 Windows [run 46735189218](https://github.com/zhshenry/ai-bot/actions/runs/46735189218) 已收齐八个分片，共 2843 个文件。38823 通过、71 失败、1026 跳过，46 个失败文件。安装门禁因前置回归失败而跳过。

[分片报告、摘要校验值与失败清单](evidence/closure-20261130/windows-vitest-e3a57f0a8e.json) 绑定该候选 SHA。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `7b602fbd3ba2f59566b20f3eed822062d1c27e09` 的正常 Windows [run 46719296864](https://github.com/zhshenry/ai-bot/actions/runs/46719296864) 已收齐八个分片，共 2843 个文件。38760 通过、133 失败、1026 跳过，84 个失败文件。安装门禁因前置回归失败而跳过。

第 6 分片采用同一 SHA 的重跑报告。第一次尝试因依赖加载失败，未计入用例数。

[分片报告、摘要校验值与失败清单](evidence/closure-20261130/windows-vitest-7b602fbd3b.json) 绑定该候选 SHA。WeLink 按用户要求后补。

## 对话恢复、设置和权限

定向检查覆盖 34 个文件，345 项通过，13 项按原条件跳过，1 项因本机 Windows 文件符号链接权限不足失败。该用例继续在 GitHub Actions 中执行。

隔离 Pi 流程验证了真实服务进程崩溃后的排队恢复、停止、取消和已认领消息的防重放，以及记忆写入日志、技能导入和工作目录边界。设置 DOM 验证了执行记录参与者切换、数据与备份的管理权限和后台状态更新。TypeScript 和 lint 通过。

## Windows 依赖与 Pi 评测

[run 46728565364](https://github.com/zhshenry/ai-bot/actions/runs/46728565364) 的第 3、6、8 分片在还原 pnpm 缓存后退出，日志显示无法解析 Zod 入口。其余五个分片共 25035 通过、59 失败、733 跳过，33 个失败文件。安装任务跳过。这些分片不计作全量结果。

正常 Windows 工作流改用每个 runner 的独立依赖目录，继续按冻结锁文件安装，保留八分片和安装门禁。actionlint 通过，新的 runner 仍需验证。

定向检查共 10 个文件、84 项通过，覆盖 Pi 模型换钥与清空、只读历史入口、群组成员权限与来源、委派回放和桌面租约。TypeScript 和 lint 通过。

## 上一轮全量结果

候选 `3ca173a24b3c18808b9fc4f295044716c5fb2d22` 的正常 Windows [run 46710970260](https://github.com/zhshenry/ai-bot/actions/runs/46710970260) 已收齐八个分片，共 2843 个文件。38726 通过、167 失败、1026 跳过，103 个失败文件。安装门禁因前置回归失败而跳过。

第 5 分片采用同一 SHA 的重跑报告。第一次尝试因依赖加载失败，未计入用例数。

[分片报告、摘要校验值与失败清单](evidence/closure-20261130/windows-vitest-3ca173a24b.json) 绑定该候选 SHA。WeLink 按用户要求后补。

## 额度、备份和平台契约

窗口侧与服务侧的独立定向检查覆盖 23 个文件，共 289 项通过。额度耗尽时群组命名不再请求模型，调高额度后自动记忆捕获恢复。加密工作区恢复后，目标凭据仍在，Bot 沿用原对话。修正了 Windows 与 Linux 测试夹具，补验注册表主对话标记、团队签名读取、桌面借用权限和提示词长度。类型与 Lint 通过。该批次需要在候选 SHA 上完整复跑。

## 上一轮全量结果

候选 `92d2eb83911ec683acb42ff0c8acda89cf9896c3` 的正常 Windows [run 46704071408](https://github.com/zhshenry/ai-bot/actions/runs/46704071408) 已收齐八个分片：2843 个文件，38675 通过、218 失败、1026 跳过，127 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-92d2eb8391.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `88242cee2aa97fee64ff3c2bd2a4894bad44a2c6` 的正常 Windows [run 46669496138](https://github.com/zhshenry/ai-bot/actions/runs/46669496138) 已收齐八个分片：2843 个文件，38602 通过、292 失败、1026 跳过，184 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-88242cee2a.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `b4a052a44b797a6b28fabda2bcc93d3dbcfb5810` 的正常 Windows [run 46664877565](https://github.com/zhshenry/ai-bot/actions/runs/46664877565) 已收齐八个分片：2843 个文件，38580 通过、314 失败、1026 跳过，200 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-b4a052a44b.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `10dd07aecd57a4a9bb8a36759f75057b97364c1d` 的正常 Windows [run 46646024710](https://github.com/zhshenry/ai-bot/actions/runs/46646024710) 已收齐八个分片：2843 个文件，38545 通过、343 失败、1026 跳过，200 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-10dd07aecd.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `9e7848b6e38a1fb55d57b5b509629d39594bcdf9` 的正常 Windows [run 46642186576](https://github.com/zhshenry/ai-bot/actions/runs/46642186576) 已收齐八个分片：2843 个文件，38493 通过、393 失败、1026 跳过，227 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-9e7848b6e3.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `e84ca724b949e7adc4ba06efe3a2685bd21c1c57` 的正常 Windows [run 46637316964](https://github.com/zhshenry/ai-bot/actions/runs/46637316964) 已收齐八个分片：2843 个文件，38500 通过、381 失败、1026 跳过，229 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-e84ca724b9.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `e578b8e7033615a6dcec88c75ab7df79bb8f057a` 的正常 Windows [run 46628247545](https://github.com/zhshenry/ai-bot/actions/runs/46628247545) 已收齐八个分片：2843 个文件，38482 通过、399 失败、1026 跳过，231 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-e578b8e703.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `d856f7435499bdc4d89c3136c8b4d35c64a140bd` 的正常 Windows [run 46622607912](https://github.com/zhshenry/ai-bot/actions/runs/46622607912) 已收齐八个分片：2843 个文件，38469 通过、412 失败、1026 跳过，238 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-d856f74354.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `9d8982d6f83aa404fd3879c457bbb968f96d7dca` 的正常 Windows [run 46610529922](https://github.com/zhshenry/ai-bot/actions/runs/46610529922) 已收齐八个分片：2843 个文件，38438 通过、437 失败、1026 跳过，239 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-9d8982d6f8.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `6e6029356db9d06f3d536154491db1a2e16ad75c` 的正常 Windows [run 46601164963](https://github.com/zhshenry/ai-bot/actions/runs/46601164963) 已收齐八个分片：2843 个文件，38425 通过、450 失败、1026 跳过，242 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-6e6029356d.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `4785fd225f1740cdcc2947b1caf94309904c4f59` 的正常 Windows [run 46598702779](https://github.com/zhshenry/ai-bot/actions/runs/46598702779) 已收齐八个分片：2843 个文件，38416 通过、464 失败、1026 跳过，246 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-4785fd225f.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `b9dbd04888195ef86f8452bf36c79a66008d33d0` 的正常 Windows [run 46589181360](https://github.com/zhshenry/ai-bot/actions/runs/46589181360) 已收齐八个分片：2843 个文件，38396 通过、483 失败、1026 跳过，247 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-b9dbd04888.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `2130e1e2fc43572886617ed782456d682cd3202b` 的正常 Windows [run 46585775733](https://github.com/zhshenry/ai-bot/actions/runs/46585775733) 已收齐八个分片：2845 个文件，38396 通过、503 失败、1026 跳过，254 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-2130e1e2fc.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `e60df3d8d9bf3358c1cb6d9d9a2b48489be2dabd` 的正常 Windows [run 46583274598](https://github.com/zhshenry/ai-bot/actions/runs/46583274598) 已收齐八个分片：2845 个文件，38384 通过、515 失败、1026 跳过，256 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-e60df3d8d9.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `660bb968c10b9671665e28db42a0c6b7461a305a` 的正常 Windows [run 46581324656](https://github.com/zhshenry/ai-bot/actions/runs/46581324656) 已收齐八个分片：2845 个文件，38371 通过、528 失败、1026 跳过，260 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-660bb968c1.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `62761caa637485c4b480a9f0e374922b85986d66` 的正常 Windows [run 46579064810](https://github.com/zhshenry/ai-bot/actions/runs/46579064810) 已收齐八个分片：2845 个文件，38363 通过、536 失败、1026 跳过，262 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-62761caa63.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `81c7038b4d7a15d922da00cb7a792e3e7cf553ee` 的正常 Windows [run 46575893847](https://github.com/zhshenry/ai-bot/actions/runs/46575893847) 已收齐八个分片：2845 个文件，38360 通过、543 失败、1026 跳过，265 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-81c7038b4d.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `df62003a7a932ebc7ea7bcef2ec80cc2ebd6de18` 的正常 Windows [run 46572870688](https://github.com/zhshenry/ai-bot/actions/runs/46572870688) 已收齐八个分片：2845 个文件，38328 通过、557 失败、1041 跳过，267 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-df62003a7a.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `ef96f43fd8df68c1bc94b6054b50c0583792d197` 的正常 Windows [run 46567458815](https://github.com/zhshenry/ai-bot/actions/runs/46567458815) 已收齐八个分片：2845 个文件，38288 通过、597 失败、1041 跳过，288 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-ef96f43fd8.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `a43a6fdb493842441931017a05896e0bdde9b0e2` 的正常 Windows [run 46563653665](https://github.com/zhshenry/ai-bot/actions/runs/46563653665) 已收齐八个分片：2845 个文件，38236 通过、648 失败、1041 跳过，295 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-a43a6fdb49.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `09c86a26e08c5a29e9a054302fa8ce7201523538` 的正常 Windows [run 46560486105](https://github.com/zhshenry/ai-bot/actions/runs/46560486105) 已收齐八个分片：2845 个文件，38238 通过、645 失败、1041 跳过，300 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-09c86a26e0.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `f36d083d5c02105869ec51601a944e6ad8536d76` 的正常 Windows [run 46556932791](https://github.com/zhshenry/ai-bot/actions/runs/46556932791) 已收齐八个分片：2845 个文件，38199 通过、692 失败、1041 跳过，306 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-f36d083d5c.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `4181c04d37fbd16c2a2a319ab7dc82f9ad6f0f02` 的正常 Windows [run 46551108265](https://github.com/zhshenry/ai-bot/actions/runs/46551108265) 已收齐八个分片：2844 个文件，38177 通过、693 失败、1041 跳过，307 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-4181c04d37.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `7efca9a6703d3750a23d59d352b4d907f08286ac` 的正常 Windows [run 46490872607](https://github.com/zhshenry/ai-bot/actions/runs/46490872607) 已收齐八个分片：2844 个文件，38135 通过、739 失败、1041 跳过，314 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-7efca9a670.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `5ce423273a04ab85e963b886951adbfa291c7529` 的正常 Windows [run 46479450182](https://github.com/zhshenry/ai-bot/actions/runs/46479450182) 已收齐八个分片：2843 个文件，38009 通过、856 失败、1041 跳过，339 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-5ce423273a.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `59f50e0e6db59da91d7f9824ca4965619483c41e` 的正常 Windows [run 46471281838](https://github.com/zhshenry/ai-bot/actions/runs/46471281838) 已收齐八个分片：2841 个文件，37916 通过、916 失败、1041 跳过，361 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-59f50e0e6d.json) 绑定准确 SHA；后续本地定向通过不抵扣该结果。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `d7a9a1c0acccb66e69810e3232ab62de5cd0ad49` 的正常 Windows [run 46456645794](https://github.com/zhshenry/ai-bot/actions/runs/46456645794) 已收齐八个分片：2841 个文件，37842 通过、981 失败、1047 跳过，370 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-d7a9a1c0a.json) 绑定准确 SHA；运行时和定向修复见 [专项记录](runtime-contracts-20261130.md)。后续本地修复没有计入本次结果，不能用定向通过数抵扣。WeLink 按用户要求后补。

## 上一轮全量结果

候选 `23b7ab8d4870d493c49a04c49c11a9fc465d2e22` 的正常 Windows [run 46427120132](https://github.com/zhshenry/ai-bot/actions/runs/46427120132) 已收齐八个分片：2842 个文件，37708 通过、1110 失败、1061 跳过，381 个失败文件。安装门禁因前置回归失败而跳过，未执行真实安装。

[本次分片、digest 与失败清单](evidence/closure-20261130/windows-vitest-23b7ab8d4.json) 绑定准确 SHA。Pi 主运行时、历史图片和当前提示／权限修复及定向结果见 [专项记录](pi-regression-20261130.md)。之后的未提交修复不属于此 SHA，不能抵扣这里的失败数。

## 上一轮全量结果

候选代码 b6f5c28dc15ec9a295de08a43fde7d46f7dea353 已通过正常推送钩子：全部 3396 个变更文件，14.8 秒。正常 Windows [run 46386017736](https://github.com/zhshenry/ai-bot/actions/runs/46386017736) 已收齐八个分片：2841 个文件，37431 通过、1335 失败、1072 跳过，408 个失败文件。安装任务因前置回归失败而跳过，未绕过门禁。

[分片来源、digest 与完整失败文件清单](evidence/closure-20261130/windows-vitest-b6f5c28dc.json) 保留准确快照。旧 run 46357762611 的 1476 项失败与 424 个失败文件保留在原报告；新数量来自本次全量结果，没有用定向通过数扣减。

## 后续模型修复

- 当前模型列表使用 Pi 连接；本机 CLI 继续用于应用委派，未恢复为主聊天引擎。
- 修复再次点击当前模型改写 Bot 默认值的问题，保持线程与 Bot 的不同作用范围。
- 同名模型保留连接名和供应方；已选但不可用的连接保留状态行与配置跳转。
- 有效命名档位的显示读取已提供的模型元数据；这是界面合同验证，没有据此宣称 Pi 当前服务或真实厂商已支持命名推理档位。
- 原有 74 项静态用例全部保留；旧模式和主 CLI 的正向期望改为当前列表、权限与排除验证。键盘、焦点、组织策略、访客及加载中权限、线程独立配置、刷新串行与未知档位验证保留。
- 保留云状态的纯格式检查，删除对已退役计费运行时的测试导入，没有恢复计费模块。

[本批指纹与结果](evidence/closure-20261130/model-picker-repair.json)：6 个文件 192 通过、0 失败、0 跳过；类型、Lint、渲染构建、原文件大小限制及词汇检查通过。源码补丁经上下文校验同步到共享根目录，原索引保持不变。

本批结果属于隔离 DOM／静态检查与构建，未计作新一轮完整 Windows 结果、安装版或真实厂商推理验收。剩余服务端旧运行时、其他退役 UI 和平台夹具继续处理；安装、WeLink 内网、巡检提示及最终版本批准仍待完成。未合入 main、发版或修改调度。

## Pi 电脑、云端与权限复查

隔离服务通过本地合成模型运行 Pi。复验本机授权边界、主聊天与例行任务并行、手动及自动电脑绑定和失败恢复、转发审批、云端健康报告脱敏及 30 MB 视频分段下载。层级清理保留授权位置，触发器读取通过独立的内部路由。键盘组合键修复保留 IME 和弹窗拦截。菜单、归档、凭据及退役服务的断言核对当前入口。

28 个文件 390 项定向检查通过、2 项既有跳过。触发器 HTTP 测试仅执行权限用例。 类型与 Lint 通过。此前候选的打包服务冒烟通过，本机 Electron 1785 项通过、4 项符号链接权限失败、34 项既有跳过，迁移 40 项通过、1 项符号链接权限失败。符号链接安全用例继续在 Windows runner 验证。真实安装与同一提交的完整 Windows 回归待验收。

## Pi 会话、凭据和桌面数据回归

Windows [run 46732147866](https://github.com/zhshenry/ai-bot/actions/runs/46732147866) 使用独立 pnpm store，三个分片仍在 Zod 入口解析失败。实际执行的五个分片为 24351 通过、51 失败、527 跳过。后续保留冻结锁文件，复制依赖包并增加 Zod 原生加载检查。Windows [run 46735189218](https://github.com/zhshenry/ai-bot/actions/runs/46735189218) 的八个分片均执行了用例。

隔离的 Pi 会话权限 3 项通过，覆盖正常结束、Stop、降为询问以及删除。定向回归另有 16 个文件共 298 通过、6 项既有条件跳过。旧网关刷新模型会在服务端按作用范围读取密钥，编辑 Claude 连接时分别保存两个认证字段。覆盖已有账户、历史执行引用、云端桌面共享、文件同步、数据搬迁与重复执行、例行任务界面和代码块操作。新增修复等待同一候选的完整重跑，安装验收与 WeLink 送达仍待验证。
