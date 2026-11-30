# 旧远程客户端连接入口已退役

当前桌面应用不提供旧设备配对、服务器链接添加或远程客户端登录流程。旧地址和链接不能重新启用这些入口；当前运行环境设置管理本机状态和 Bot 操作环境。

退役与保留能力的隔离检查为 `scripts/testing/compat-retirement.test.ts`、`src/components/PlacesRail.test.ts`。SSH、容器运行时和本机 CLI 应用各自具有独立用途，不能因为旧配对退役而删掉它们。
