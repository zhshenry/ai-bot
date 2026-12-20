# 应用图标来源

图标用于标识连接的服务，版权和商标归相应权利人所有。2026-12-01 下载官方 App Store 列表返回的 512 × 512 原图，本地打包；未裁剪、重绘或修改图片内容。高德地图和高德打车共用高德 App 图标。

| 文件 | 官方列表与发布者 | 原图 |
| --- | --- | --- |
| `amap.jpg` | [高德地图－高德打车](https://apps.apple.com/cn/app/id461703208)，AutoNavi Information Technology Co. Ltd. | [Apple CDN](https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/47/36/74/4736744e-e536-3313-1981-d3879684d2a9/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg) |
| `didi.jpg` | [滴滴](https://apps.apple.com/cn/app/id554499054)，Didi Chuxing (Beijing) Network Platform Technology Co., Ltd | [Apple CDN](https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/c2/82/63/c28263a6-5164-3a1d-615c-5dae46533ed2/AppIcon_default-0-0-1x_U007emarketing-0-6-0-0-85-220.png/512x512bb.jpg) |

原图来源通过 Apple 官方 Lookup API 核实：[高德](https://itunes.apple.com/lookup?id=461703208&country=cn)、[滴滴](https://itunes.apple.com/lookup?id=554499054&country=cn)。

SHA-256：

- `amap.jpg`：`bb851cc9b8bf1db49db96e54cd68ae9793a9e5657eb061b9162b71e82d74dbb9`
- `didi.jpg`：`ca7403e943b9a25ff7712d5b501b604d37846a4d1e484137b20cf155de8016f7`

## 腾讯会议

2026-12-20 通过 [Apple Lookup](https://itunes.apple.com/lookup?id=1484048379&country=cn) 核实[腾讯会议](https://apps.apple.com/cn/app/id1484048379)发布者为 Tencent Technology (Shanghai) Company Limited。`tmeet.jpg` 使用 [512 × 512 官方原图](https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ad/ee/5b/adee5b6e-755a-83be-2a58-fe0877852894/AppIcon-Release-0-0-1x_U007epad-0-9-0-85-220.png/512x512bb.jpg)，随应用本地打包。

SHA-256：`b3ccc138f4275180907eaf91a580c7ef8cd64be0c77f4fb6e5be9d60a3694f49`。

## Gmail

2026-12-02 的 `gmail.png` 使用本机 OpenAI 官方 Gmail 插件 `gmail@openai-curated-remote` 0.1.10 自带的 Google 品牌图标，原文件为 `assets/gmail.png`，未裁剪或重绘。与上方经 Apple 下载的两张出行图片来源不同；图片随应用本地打包，仅用于标识 Gmail 连接。

SHA-256：`94b90b1c5fca7defb96588f4d7032af87f9514c895cc9f2f3846d829ca9c7cba`。

## GitHub

2026-12-02 从 [GitHub 官方品牌资产](https://github.com/logos) 下载 [GitHub-Mark.png 原图](https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png)，作为 `github.png` 随应用本地打包，未裁剪、重绘或修改像素，仅用于标识 GitHub 连接。

SHA-256：`6d6ef7bede0416b6ebee2014be5852576dbce89235fe16ea5c44ed01bd522132`。

## 本机 Desktop 应用

2026-12-08 从本机已安装程序的首个 Windows 图标组中原样提取 256 × 256 PNG 帧。只以资源数据方式读取可执行文件，不运行程序；不裁剪、重绘、转码或修改像素。图标随 AI Bot 静态资源打包，用于应用列表与详情，运行时不依赖厂商安装目录。

| 文件 | 原生来源与版本 | 图标资源 | SHA-256 |
| --- | --- | --- | --- |
| `workbuddy.png` | WorkBuddy 5.12.2.0，`WorkBuddy-app.exe` | group 1 / icon 11 | `f101c1e777dac49e31359f97130d1d34267c175f0e6dda0ee89c057926785758` |
| `trae-cn.png` | TRAE CN 3.4.25，`Trae CN.exe` | group 1 / icon 3 | `9628b260bb2ee441d827a024ffeef8a1f57c37c1badfaec36b97dccfda12f938` |
| `qoder-cn.png` | Qoder CN 0.6.1.0，`Qoder CN.exe` | group 1 / icon 7 | `d9ab00ebc067f3d5dfb07c954be7d9dcf59add0170a06fd2d27c1cb7a9bfc538` |
