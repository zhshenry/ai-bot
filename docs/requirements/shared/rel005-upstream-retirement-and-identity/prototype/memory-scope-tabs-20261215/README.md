# 记忆范围页签隔离预览

从项目根目录启动：

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/memory-scope-tabs-20261215/serve.mjs
```

复用同需求的[真实概览预览入口](../memory-header-20261215/preview.tsx)，仅使用本次新建临时 Bot、私有长记忆和账号共享记录。点击「记忆」，默认「本 Bot」，通过顶部「所有 Bot」在原窗口切换，支持 `?lang=zh&skin=daylight` 或 `?lang=en&skin=midnight`。两侧草稿和滚动独立保留；编辑、置顶、历史及新增沿用原组件和 API。Ctrl+C 关闭并清理临时夹具。
