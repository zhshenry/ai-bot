# AI HUB-Huawei

`shared/welink-cli-install.mjs` adapts the MIT-licensed installer from
[core/company-assistant/welink-install.js](https://github.com/TianLin0509/ai-hub-huawei/blob/8e099ee2383cd28ed4b84420407b84279e712939/core/company-assistant/welink-install.js),
via EchoBuddy's 2026-12-15 implementation. It uses the same internal npm package,
checks its integrity, extracts only the Windows executable and verifies `--version`.

AI Bot keeps the fixed HTTPS origin, bounded streaming downloads, package identity
and version checks, tar header checks and isolated temporary directory. It does
not run package scripts or change the user's PATH or npm configuration.
The upstream license is preserved in [LICENSE](LICENSE) and shipped with the app.

`electron/feedback-welink-qr.mjs` also adapts the Unicode half-block QR parser
and SVG rendering from the same revision's `core/company-assistant/welink.js`,
via EchoBuddy's feedback login implementation. Login output stays in memory;
the UI receives parsed QR images and bounded status messages.
