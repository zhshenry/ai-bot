# REL003 · 本机反馈历史逐条删除

2026-12-21 · [需求](proposal.md) · [任务](tasks.md)

已与 `origin/dev` `3e1b3631b37e7ea8fe0c6968ab1cfdb06ab7def6` 整合。保留 RC12 的预览页「删除本机记录」、30 天清理和截图附件删除；反馈记录列表仍按方案 v1 提供逐条行内确认删除。

「发送反馈」的「反馈记录」可为每条记录单独删除。删除只从本机 `feedback-history.json` 去掉该条；行内确认后才执行，取消不删。若删掉的是当前预览记录，预览收起，描述框文字保留。记录数低于 100 条后可以再次预览保存。不删除远端反馈单，不删除已导出或下载目录中的反馈包，也不改发送、转交、查询、复制/导出和 100 条上限本身。

## 验证

- `electron/feedback.node-test.mjs`：17 项通过。覆盖删除后其余记录与顺序、重建服务后仍不出现、无效或不存在编号不改文件、删除不发网络请求、已保存反馈包仍在、与同编号进行中的发送串行后不复活、满 100 条后删除一条可再保存，以及原有 30 天清理。
- `src/components/feedback/FeedbackDialog.dom.test.ts`：27 项通过。覆盖中英文行内确认、取消不删、删除当前预览记录后收起预览并保留描述、满 100 条失败后删除一条可再次预览。
- `electron/feedback-images.node-test.mjs`：20 项通过。`pnpm i18n:check`、`tsc -b` 与改动文件 oxlint 通过。

本环境的 Linux 宿主已退役，未能启动隔离 Electron 桌面做真实窗口点击和进程重启。`pnpm release:handoff` 因语言包改动选入大量服务测试，其中多项在 Linux 上因宿主退役失败；同样失败可在未改动的基线 `175a040ed` 上复现 `server/cli.test.ts` 与 `server/sentinel/cli.test.ts`。Windows 安装包、真实远端反馈单、完整候选回归和通过的交接另验。未发布。
