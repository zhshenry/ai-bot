# 工作文件夹原型清理收口

本次仅修正 `prototype/working-folder-dialog-20261215/serve.mjs` 的清理退出：拒绝未知目标、保留主流程错误，路径经严格解析核对后才删除；不改变 UI、目录设置或授权行为。

- `node --check` 与范围 `oxlint --deny-warnings` 通过。
- 完整 `pnpm lint` 通过。
- [旧清理场景](before.json)：正常目录通过，未知目标与保留主流程错误两项失败。
- [修正后清理场景](after.json)：三个场景通过。直接执行脚本原清理段，使用自行创建的临时目录；预览／服务关闭为受控回调，不启动 UI 或 WeClaw。
- [其他守卫原件](unrelated-guards.json)：文件大小一项、剪贴板两项仍失败。当前文件与此前本聊天范围的核对见[归属记录](ownership.json)。这两份应用源码未修改，也未增加大小限额或豁免复制守卫。

补充标准交接的实际命令、文件原始／Git 摘要及日志见 [receipt.json](handoff/receipt.json)，最终摘要核对见 [final-status.json](final-status.json)。运行中或失败不计为就绪；原 UI 交接和失败日志保留，不覆盖。

本次未运行 WeClaw 功能测试、完整矩阵或发布。共享目录中的其他作者改动不作为本项完成范围。
