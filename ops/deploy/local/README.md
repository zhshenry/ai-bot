# 本地 Docker Compose

在仓库根目录运行 docker compose up -d --build，访问 http://localhost:8080。
需要 Docker 的 Linux 容器环境。默认从本仓 Dockerfile 的 server 阶段构建
ai-bot:local，不拉取其他产品的应用镜像。

需要自定义时将根目录 .env.example 复制为 .env。AI_BOT_HTTP_PORT 设置本机
端口；AI_BOT_SERVER_NAME 设置服务显示名；ENGINES 设置可选本机 CLI 包。
Pi 负责 Bot 主对话，CLI 作为应用连接。模型和应用凭据通过当前 AI Bot 页面配置。

Caddy 使用 edge 卷内的 Unix socket 连接服务。默认仅绑定 127.0.0.1。
需要暴露给局域网或反向代理时设置 AI_BOT_BIND_ADDRESS、AI_BOT_PUBLIC_URL；
TLS 终止代理另需设置 AI_BOT_HTTPS_HOST 和 AI_BOT_TRUSTED_PROXY_CIDRS。
只信任实际 TLS 终止代理的地址。

Windows 可使用根目录 ai-bot.ps1 转发 Compose 命令。

数据保存在命名卷中。已有部署升级时，显式设置 AI_BOT_DATA_VOLUME 为原卷名，
确认使用原数据后再启动；不要运行带 -v 的清理命令。默认项目名改为 ai-bot，
不会自动重命名或删除旧卷。升级前导出备份。

本次仅检查配置和构建契约；镜像构建、容器启动及真实 CLI 登录需要在有
Docker 运行时的环境验收。
