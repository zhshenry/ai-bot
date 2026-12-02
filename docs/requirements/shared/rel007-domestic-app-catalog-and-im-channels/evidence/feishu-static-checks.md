# 飞书首版静态与构建检查

日期：2026-12-01；本地开发工作区，未提交、部署或发布。

| 命令／检查 | 结果 |
| --- | --- |
| `node node_modules/typescript/bin/tsc -b --pretty false` | 退出 0 |
| `node node_modules/typescript/bin/tsc -p tsconfig.server.build.json` | 退出 0；生产服务类型检查与编译通过 |
| `node scripts/bundle-server.mjs` | 退出 0；[打包日志](feishu-server-bundle.log) |
| 改动范围 `oxlint --deny-warnings` | 退出 0 |
| `node scripts/generate-locale.mjs --check` | 退出 0；中英文目录及源文案摘要有效 |
| `node --experimental-strip-types scripts/gen-settings-places.ts` 及目录一致性测试 | 通过；[报告](feishu-settings-places-tests.json) |
| UI `vite build` | 退出 0；[日志](feishu-build.log) |
| 完整服务端 `tsc -p tsconfig.server.json --noEmit` | 退出 1；两个未改动测试的类型错误，[原始输出](feishu-server-typecheck.log) |

定向回归的最终报告是 [112 项全部通过](feishu-tests.json)。本轮没有运行全量测试。

打包冒烟首次发现 SDK 在 ESM 中读取 `__dirname` 导致初始化失败。`scripts/bundle-server.mjs` 为 CommonJS 依赖补充此目录变量后，重新打包，再启动独立的临时服务，以本机飞书 REST／WebSocket 夹具验证连接、配对回复、确认配对和删除凭据，全部通过：[结果](feishu-bundle-smoke.json)、[服务日志](feishu-bundle-smoke-server.log)。这项检查没有 Bot 回合，也不代表安装包或真实账号验证。

`pnpm run build:server` 启动器曾因查询 npm 注册表受网络限制退出；最终执行的是该脚本的两条本地命令，即上表的生产 TypeScript 编译与 bundle。没有更改依赖版本、放宽类型检查或更改发布流程。
