# 搜索名录隔离预览

从项目根目录运行：

```powershell
node docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/search-directory-20261214/serve.mjs
```

打开输出中的 `url`，使用实际 Sidebar、CommandPalette 和前端 reducer。服务使用独立临时数据、假引擎和固定搜索记录，不连接个人应用或账号。Ctrl+C 关闭本次预览和它拥有的服务；输出与服务日志保留。

参数：`language=zh|en`、`skin=daylight|midnight`、`many=1`、`rail=1`。例如在输出地址后添加 `?language=en&skin=midnight`。页面中的状态按钮仅更新夹具 Bot，不修改用户数据。搜索「签到」显示消息命中；`error` 返回隔离错误，`loading` 延迟响应以检查加载状态。窄窗通过 Ctrl+K 打开同一个弹窗。

依赖沿用项目的 Node、pnpm、React、Vite、测试启动器及真实组件，不增加生产依赖。当前实现与证据见[专项验收](../../qa-search-directory-20261214.md)；用户选中的原稿保留在[设计目录](../../design/search-directory-20261214/selected.png)。
