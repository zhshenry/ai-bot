# 资料库来源标签隔离验证

从项目根目录运行：

```powershell
node docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/library-main-label-20261215/serve.mjs
```

打开输出中的 `url`。页面复用实际资料库和文件控件，仅使用临时服务、假模型与四份合成 CSV，不连接个人应用或账号。支持 `?lang=zh&skin=daylight` 与 `?lang=en&skin=midnight`。

流程：查看四份文件均无「主聊天」→ 点击文件名实际下载 CSV → 点击表格图标打开原表格弹窗 → Escape 关闭并返回图标。Ctrl+C 关闭本次预览及其拥有的临时服务。依赖沿用项目既有安装，不增加生产依赖。
