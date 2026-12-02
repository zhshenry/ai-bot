# 侧栏的旧云购买流程已退役

侧栏保留本机工作区的选择、创建、命名、颜色和移除确认。购买旧云套餐、新建付费组织、旧云账号注册和远程设备配对不再是可用功能。历史能力标志不能启动付款、注册或配对请求。

当前组件是 `src/components/PlacesRail.tsx` 与 `src/components/PlaceAddSheet.tsx`；工作区、取消、焦点与退役操作的检查在 `src/components/PlacesRail.test.ts`、`src/components/PlaceAddSheet.test.ts`。新工作区与 Bot 操作环境是不同范围。
