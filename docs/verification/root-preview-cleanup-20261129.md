# 根目录预览整理与原因核查

日期：2026-11-29。整理基线为本地提交 `cbf7e826dc0871a5b3d3203a233a7f033d09de62`。

## 整理范围

- 根目录仅保留正式页面入口 `index.html` 和 `rail.html`。
- 九个有对应 React 模块的预览入口迁到 [`dev/previews/`](../../dev/previews/)，模块仍位于 `src/`，保留类型检查与既有隔离验证使用方式。
- 删除五个没有对应模块的 HTML：`cancel-plan-preview.html`、`cloud-buy-preview.html`、`phone-relay-preview.html`、`room-card-preview.html`、`usage-meter-preview.html`。
- 更新贡献说明、截图工具及其测试、现行验证文档、预览注释和 CI 路径识别。历史计划文档保留当时的路径记录。
- TypeScript 构建缓存改为 `.aibot-scratch/tsbuild/frontend.tsbuildinfo`，删除根目录已有的 `tsconfig.tsbuildinfo`；重新检查类型后不会在根目录生成该缓存。
- 在 `AGENTS.md` 明确开发预览与生成文件的位置，项目首页和新目录 README 同步说明。

## 为什么会放到根目录

### 可以确认的事实

1. 清理前的十四个预览 HTML 与原始上游快照 `134cc5f8c4ab79a8c7be71d834ab6765ae8286dd` 中的同名文件逐一一致。它们在 AI Bot 这轮设置精简、发版与 README 修改之前就已存在。
2. 该快照的 `CONTRIBUTING.md` 第 17 行示例为 `pnpm shots '/room-card-preview.html?state=memory' --name before`，使用根路径的预览地址。
3. 同一快照的 `docs/ci.md` 第 21 行将根目录 `*-preview.html` 列为 web 范围，CI 代码也专门识别根目录预览文件。
4. 历史计划 `docs/archive/upstream/plans/2026-09-09-onboarding.md` 的预览与验证章节使用 `onboarding-preview.html` 和 `src/onboarding-preview.tsx` 这一文件组合。
5. 原始与清理前的 `AGENTS.md` 都没有要求预览 HTML 必须放在根目录，也没有明确规定专用预览目录。

证据指向沿用上游项目已有的开发习惯，贡献指南、设计计划中的例子和 CI 约定会强化这种做法。Vite 不要求这些预览必须位于根目录；本轮九个子目录预览及其入口模块均成功通过 HTTP 检查。

本地仓库是浅克隆，没有这些页面最初创建时的完整提交链，也没有最初开发者与模型的对话。因此不能确认原作者使用过哪一段实际提示词，或将这一布局归因于某个模型的系统提示词。

### 编译缓存是另一类原因

`tsconfig.tsbuildinfo` 是 TypeScript 构建模式生成的缓存。原配置未指定缓存文件位置，因而生成在根目录；这属于工具默认行为。现在显式指定到已被 Git 忽略的 `.aibot-scratch/tsbuild/`。

## 验证

- 前端构建模式与服务端类型检查通过；确认新缓存存在、根目录缓存未重新生成。
- `scripts/ci-scope.test.ts` 与 `scripts/shots.test.ts` 共 184 项通过，保留既有截图尺寸、主题及同源地址拒绝断言。
- 涉及脚本的严格 lint 通过。
- 九个新预览地址及九个入口模块均返回 HTTP 200；正式客户端构建通过，HTML 输出仅为 `index.html` 和 `rail.html`。

本轮不改变产品页面功能，不访问个人应用或会话。预览检查使用独立端口与临时 API 目标；测试日志保存在 `.aibot-scratch/preview-cleanup-20261129/`。
