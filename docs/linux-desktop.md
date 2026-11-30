# Linux 桌面

当前正式发布通道为 Windows x64 安装版；Linux 构建脚本保留供平台维护与验证。
本仓没有可保证可用的 Linux Release 下载地址。

使用 Node 24+、pnpm 10.33.0 安装依赖，运行 pnpm dev。Linux 打包入口
为 pnpm package:linux；需要对应架构的 Cua、浏览器及系统依赖。
Xorg、Wayland 的屏幕控制能力必须分别在实际桌面验收，编译成功不能替代。

发布要求见 [发布规范](operations/release.md)，隔离验证见
[验证指南](verification/README.md)。
