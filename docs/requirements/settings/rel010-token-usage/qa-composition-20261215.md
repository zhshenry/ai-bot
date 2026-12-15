# REL010 · 用量构成实施与隔离验收 · 2026-12-15

本页已按用户选中的[输入输出结构稿](design/token-composition-20261215/README.md)实现并通过专项验证。**标准开发交接未就绪**：整体服务端类型检查失败，后续自动关联与必需检查未执行。不把本页验证计作完整Windows或发行验收，未更新安装版、提交、推送或发布。

## 本次范围

复用原Token接口、权限、全历史账本、周期、K／M数值和完整整数浮层。调整为单Bot／全部Bot选择、统一周期、所选与同期工作区总量、缓存／未缓存输入／输出构成、模型数量及占比。全部Bot仅合并相同记录连接模型；保留同名连接、历史和未知记录，切换不额外请求。缺失上报时显示下界或破折号，并隐藏无法确定的构成和占比。

源码范围为页面、样式、模型列表、两份测试、视图计算及三份语言文件，共9文件。语言文件已有其他作者改动，本项仅增加Token页面键和调整缓存列中文名；交接摘要按当前完整文件留存，不能扩称其他功能由本项完成。未改动服务端、共享接口、依赖、CI配置或安装打包契约；原有web／locale检查入口仍覆盖这些路径。

## 实际检查

| 检查 | 结果与证据 |
| --- | --- |
| 最终定向回归 | 7文件93／93通过：[原始JSON](evidence/token-composition-20261215/targeted-tests-final.json)。涵盖用量页、视图计算、K／M、服务端统计、设置窗口与搜索定位。旧断言随列表→选择／构成行为更新，保留加载、退出取消、无金额、重试、历史与缺失语义 |
| 前端类型、范围Lint、语言 | 在[第二次源码交接](evidence/token-composition-20261215/handoff-source-2/receipt.json)前三项通过。语言12575键，中英文完整；没有跳过或压低断言 |
| 最终前端构建 | 通过，[原始日志](evidence/token-composition-20261215/frontend-build-final.log)。两条既有`::highlight`优化警告保留，未修改其来源 |
| 隔离服务 | [API原始结果](evidence/token-composition-20261215/api.json)：三周期总量与Bot／模型整数合计一致、缓存不重复、历史保留；无金额字段、no-store、无效时区400、配对客户端403 |
| 实际UI | 原生IAB，全部数据来自本次临时夹具；八组语言／主题／宽窄布局及主要状态通过，见[UI断言](evidence/token-composition-20261215/ui-assertions.json)、[几何与交互](evidence/token-composition-20261215/ui-result.json)及[图稿对照](evidence/token-composition-20261215/design-qa.md) |
| 文件指纹 | [9文件最终SHA256及Git对象](evidence/token-composition-20261215/verified-sources-final.json)，与第三次交接对照；第二次指纹原件另保留，准确状态以最终文件和原回执为准 |

### 整体类型与标准交接

按`pnpm release:handoff --input <检查单> --report <新目录>`实际执行，保留[检查单](evidence/token-composition-20261215/source.checklist.json)和[原回执](evidence/token-composition-20261215/handoff-source-2/receipt.json)。自动发现1107份关联测试、声明7组必需检查；工具在整体类型失败处停止，这些后续检查未实际运行，不能以93项定向代替。

第二次失败在本次未编辑的`server/native-office/weclaw-agent.test.ts`和`welink-auth.test.ts`：客户端模拟缺少`runResult`；另有`welink-mail-cache.ts`使用不满足`erasableSyntaxOnly`的语法。见[第二次失败日志](evidence/token-composition-20261215/handoff-source-2/check-4.log)。服务端tsconfig只包含server／companion／enterprise，本次9文件未更改这些来源。此前并行代码还短暂出现`chat-mcp-tools.ts`缺少description，后续检查该错误消失。

第一次交接在发现极小占比显示0%后主动中止以修正本页；[原状态](evidence/token-composition-20261215/handoff-source-1/receipt.json)保留，未完成回执不作为通过证据。第二次之后单独重跑整体类型曾通过，见[原日志](evidence/token-composition-20261215/typecheck-final.log)，因此继续执行[第三次交接](evidence/token-composition-20261215/handoff-source-3/receipt.json)。共享工作区继续有独立改动，第三次在`server/native-office/welink-mail-host.test.ts:29`的`Promise`返回值不满足`McpConfigResult`处再次失败，见[最终交接失败日志](evidence/token-composition-20261215/handoff-source-3/check-4.log)。最终回执仍为failed，未执行后续自动关联／必需检查；不能将中间一次类型通过写成最终就绪。需要在独立服务端改动整合稳定后继续原标准检查。

初次全局pnpm11入口尝试下载项目固定版本而失败，改为使用本机已缓存的pnpm10.33.0，未下载或修改依赖。默认沙箱的隔离服务虽监听但就绪检查未通过，按同一授权夹具在沙箱外成功重开；用户实际数据、账号及运行应用未参与。浏览器验证使用IAB，没有使用外部Chrome或Playwright CLI。

### 文档与证据交接

另按[78文件检查单](evidence/token-composition-20261215/docs.checklist.json)记录文档、图稿与证据指纹。[首次文档回执](evidence/token-composition-20261215/handoff-docs/receipt.json)在含`#`的沙箱临时目录发生Vite模块加载失败；原件保留后，在正常临时目录[重跑](evidence/token-composition-20261215/handoff-docs-2/receipt.json)，链接检查及CI契约通过。

第二次文档交接仍在公共源码守卫失败：`LibraryTab.tsx`直接写剪贴板触发两项断言；`chat-mcp-tools.ts`和`AttachmentPreview.tsx`的行数触发一项大小守卫。见[原始守卫日志](evidence/token-composition-20261215/handoff-docs-2/check-3.log)。这些文件不在本次9文件源码范围，没有为交接而修改实现、降低或跳过守卫。文档回执也不代表整体就绪。本段是失败后的状态补记，原回执覆盖执行时的78文件；[最终状态摘要](evidence/token-composition-20261215/status-supplement.json)另留本段和相关入口的文件摘要，不伪称失败回执认证了后写内容。

## 保留证据与边界

[桌面原生实屏](evidence/token-composition-20261215/zh-daylight-native-cua.jpg) · [最终窄窗](evidence/token-composition-20261215/zh-phone-final.jpg) · [全景对照](evidence/token-composition-20261215/comparison-full.png) · [原生局部对照](evidence/token-composition-20261215/comparison-focus-native.png)。归档中的原始截图、JSON和交接日志按字节保留，`.gitattributes`禁用文本转换。

完整Windows、真实安装与升级、外部部署及公开发行均未执行。本次只证明上述本页实现、隔离专项和实际记录的检查，不证明整个并行工作区可发布。
