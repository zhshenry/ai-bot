# AI Bot 自托管

## 本仓源码

使用 Node 24+、pnpm 10.33.0，安装锁定依赖后运行 pnpm start:web。
需要专用后台服务时使用 pnpm bot serve --help 查看当前参数。
主对话使用 Pi 和自己的模型连接；本机 CLI 是可选应用。

## Docker

在仓库根目录运行 docker compose up -d --build，访问 http://localhost:8080。
默认从本仓源码构建；详细配置见 [Compose](../ops/deploy/local/README.md)。
需要公网访问时自行配置域名、TLS 代理及授权。没有内置上游账户或域名服务。

## Linux 后台服务

在永久安装目录运行 pnpm bot service install，检查生成的 ai-bot.service
和打印的 systemd 安装命令后再执行。临时 npx 路径会被拒绝，不会自动下载包。
服务命名改变不会停用旧系统服务；已有部署须先停止旧服务，确认数据目录和
备份，再安装新服务。不要让两个服务共同写入一份数据。

## 浏览器

### Ubuntu 24.04 browser sandbox

浏览器提示 `No usable sandbox` 时，由管理员核对实际 Chrome 路径及其所有权。
Ubuntu 的用户命名空间限制见 [官方说明](https://documentation.ubuntu.com/security/security-features/privilege-restriction/apparmor/)。
AI Bot 只为 `/opt/` 下无空格、无通配符且由 root 管理的单个可执行文件提供规则；
该文件和父目录不能由运行 Bot 的普通账号修改。

例如可执行文件是 `/opt/ai-bot/resources/chrome/chrome` 时，将以下内容保存为
`/etc/apparmor.d/aibot-chrome`；实际路径不同时修改精确路径，不使用通配符：

```text
abi <abi/4.0>,
include <tunables/global>

profile aibot-chrome /opt/ai-bot/resources/chrome/chrome flags=(unconfined) {
  userns,
  include if exists <local/aibot-chrome>
}
```

由管理员重新加载这一个配置，再重启浏览器：

```sh
sudo apparmor_parser -r /etc/apparmor.d/aibot-chrome
```

重新加载命令见 [Ubuntu 官方管理指南](https://ubuntu.com/server/docs/how-to/security/apparmor/)。
应用不会自动修改宿主安全配置；此处不要求全局关闭 AppArmor 或用户命名空间限制。

## 数据与升级

默认本地数据目录为 ~/.aibot，可显式设置 AI_BOT_DATA_DIR。Compose 使用命名卷；
已有部署应显式指定原数据卷。不要通过删除卷完成升级。
旧备份和秘密文件的必要读取迁移受安全规则保护；新写入使用本产品格式。
本次源码修改不修改正在运行的部署，也不代表已完成真实服务器或 Docker 验收。
