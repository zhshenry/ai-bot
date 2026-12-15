# 模型菜单隔离预览

从项目根目录运行：

```powershell
node docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/model-menu-compact-20261215/serve.mjs
```

打开输出的 url。页面使用原 `ModelPicker` 与合成 Deepseek／GLM 连接，选择只更新夹具状态，不请求真实模型或个人账号。

参数：`lang=zh|en`、`skin=daylight|midnight`、`preset=1`（已有 DeepSeek 图标覆盖）、`long=1`（长模型名）。例如 `?lang=en&skin=midnight`。点击顶部模型按钮检查尺寸；键盘 g、Enter 选择 GLM，鼠标可切回；Escape 返回入口，账号管理沿用原设置请求并在夹具输出 engines。

依赖沿用现有 Node、pnpm、React、Vite 和测试启动器；没有新增生产依赖。Ctrl+C 关闭本次预览及其拥有的临时服务。
