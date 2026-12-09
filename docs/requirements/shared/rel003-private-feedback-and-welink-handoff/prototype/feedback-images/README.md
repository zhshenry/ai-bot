# AI Bot · 图片反馈高保真

REL003 的独立浏览器原型。设计入口：[图片反馈方案](../../design/feedback-images-20261208.md)。

## 查看

本轮预览：[http://127.0.0.1:4187/](http://127.0.0.1:4187/)。本机预览进程需保持运行。

左侧选择空白、图片、核对、成功、补传、送达未知、内网、离线、历史和到期场景。右上角切换窄窗口与 Daylight／Midnight。正文可编辑，支持本机选图、在填写区域粘贴、逐张移除和放大。主流程可从保存预览走到模拟发送结果。

支持 scene 与 theme 查询参数，例如 ?scene=preview 和 ?scene=partial&theme=midnight。场景导航与原型提示是评审工具，不进入正式产品。

核对页已按用户意见精简为「确认反馈」单标题、图片和单行发送方式；诊断及编号折叠在反馈详情中。[直接查看新版](http://127.0.0.1:4187/?scene=preview)。

## 运行

这是 React＋Vite 原型，依赖均声明在本目录 package.json，不修改 AI Bot 根依赖。运行 npm install 后用 npm run dev -- --host 127.0.0.1 --port 4187 --strictPort。

本轮独立依赖安装遇到 TLS 下载错误，随后直接复用项目根已安装的 React 19.2.8、Vite 7.3.8、plugin-react 4.7.0、Lucide 0.539.0 和 Geist，实际预览与构建均通过。原型依赖目录没有留存失败的安装内容。Vite 缓存写到根 .aibot-scratch/build/ui/rel003-feedback-vite/。

本轮构建命令在本目录执行：

```powershell
node ../../../../../../node_modules/vite/bin/vite.js build --outDir ../../../../../../.aibot-scratch/build/ui/rel003-feedback-prototype
```

## 演示边界

- 描述、图片、记录和编号仅在页面内存中演示，刷新恢复合成场景。
- 所有反馈发送、回执、网络检测、重试和 ZIP 保存均为模拟，不调用 AI Bot／WeLink／GitHub。复制转交说明只在用户明确点击后写入剪贴板。
- 不在原型内实现真实主进程磁盘保存、ZIP 生成、位图转码、服务端校验、图片清理或完整历史版本持久化。对应规则在设计稿中，仍待正式开发。
- 示例图片复制自项目已有 about-page-20261130-desktop-zh.png 隔离截图，不包含本轮用户聊天截图。
- 仅中文；正式实现仍需中英文和原生安装验收。

本轮实际检查与截图见 [design-qa.md](design-qa.md)。
