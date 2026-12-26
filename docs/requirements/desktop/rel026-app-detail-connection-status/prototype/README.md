# REL026 交互原型

2026-12-22 与用户逐点确认的高保真原型。单文件 `index.html`，图标内联，只引用同目录的五张应用图标，不访问网络。

## 打开

直接用浏览器打开 `index.html`，或在仓库根目录起一个静态服务：

```sh
node -e "const h=require('http'),f=require('fs'),p=require('path'),d=p.resolve('docs/requirements/desktop/rel026-app-detail-connection-status/prototype');h.createServer((q,s)=>{const x=p.join(d,q.url.split('?')[0]==='/'?'index.html':q.url.split('?')[0]);f.readFile(x,(e,b)=>{s.writeHead(e?404:200,{'Content-Type':x.endsWith('.png')?'image/png':'text/html; charset=utf-8'});s.end(e?'not found':b)})}).listen(4862)"
```

然后访问 `http://127.0.0.1:4862/`。

地址栏参数用 `#` 连接：`app=workbuddy|claude|trae|welink|codehub|weixin|qq|feishu|list`，`scene=a|b|c`，`skin=daylight|midnight`，`width=wide|narrow`，`marks=0` 关掉标注，`capture=1` 进入截图模式，`folds=0-0,1-1` 预先收起块，`view=flow` 看连接器更新流程。

## 与实现的出入

- 状态卡圆角：原型 14px，实现 12px，遵守 DESIGN.md 的圆角档位。
- 命令行块的行：实现比原型多一行「登录」（原有的在终端配置入口），桌面端内置引擎同样显示这些行。
- WeLink 未配置状态在原型里没有画；实现里命令行工具、应用版本和「手动填写路径」按同一套行排。

## 截图

`shots/` 是确认时的截图：`01`–`09` 为整体、独立折叠、悬停、命令行就绪、窄窗、深色和标注图；其余按应用和状态命名，`36-flow-updates-all.png` 是连接器更新流程，`52-update-confirm.png` 是更新确认。
