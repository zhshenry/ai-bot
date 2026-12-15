# 工作文件夹弹窗隔离预览

在项目根目录运行：

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/working-folder-dialog-20261215/serve.mjs
```

使用命令输出的 `/__working-folder-dialog.html`，参数 `lang=zh|en`、`skin=daylight|midnight`，`busy=1` 模拟运行中状态。

真实 StoreProvider、BotSettingsDialog、BotPanel、文件编辑器和权限列表参与渲染。服务、Bot、主聊天与文件夹均由本脚本临时创建，模型使用原隔离启动器的回环夹具；路径保存通过真实隔离 API，不写入个人数据。预览代理沿用隔离服务自身 Origin，以保留本机所有者校验。

工作目录分别包含一个保留文件、可切换目录与不存在的错误目录。API 入口及目录记录在 scratch 的 preview.json；Ctrl+C 关闭预览与服务并清理本脚本创建的目录。浏览器中的本机选择器检查仅模拟既有 preload 回调，未操作真实系统文件夹选择窗口。
