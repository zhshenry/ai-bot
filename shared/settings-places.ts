// Written by scripts/gen-settings-places.ts from Settings' own index and the English catalog; edit those, then run it.

/** A real settings destination; only limits it to the applicable environment. */
export interface SettingsPlace {
  id: string;
  path: string;
  words: string[];
  only?: string;
}

export const SETTINGS_HOW_TO_OPEN = "Open Settings from the profile menu or Ctrl+,. The ten sections are General, Appearance, Desktop island (desktop app only), Keyboard shortcuts, AI, Bot defaults and rules, Runtime environments, Data and backups, Vault, and About. The right Bot panel uses Details for capabilities and records, Library for outputs, Computer for its environment, and the gear for Bot settings.";

export const SETTINGS_PLACES = [
  {"id":"page:app","path":"Settings → General","words":["general","profile","language","notifications","typing","startup","通用","个人资料","语言","通知"]},
  {"id":"page:appearance","path":"Settings → Appearance","words":["appearance","theme","skin","dark mode","light mode","font","chat width","layout","外观","主题","字体"]},
  {"id":"page:island","path":"Settings → Desktop island","words":["desktop island","shelf","dock","灵动岛","置物架"],"only":"the desktop app"},
  {"id":"page:shortcuts","path":"Settings → Keyboard shortcuts","words":["keyboard shortcuts","hotkeys","cheat sheet","键盘快捷键","快捷键"]},
  {"id":"page:ai","path":"Settings → AI","words":["ai","models","providers","api keys","ollama","lm studio","image","speech","realtime","模型","图像","语音"]},
  {"id":"page:bots","path":"Settings → Bot defaults and rules","words":["bots","defaults","limits","rules","skills","workflows","机器人","默认","规则","技能"]},
  {"id":"page:desktops","path":"Settings → Runtime environments","words":["runtime","computer","desktop","browser","proxy","socks5","docker","podman","container","vps","cloud desktops","运行环境","本机","浏览器","私有桌面","云桌面"]},
  {"id":"page:data","path":"Settings → Data and backups","words":["data","storage","attachments","audit","import","export","backup","restore","grok","数据","备份","迁移","恢复"]},
  {"id":"page:vault","path":"Settings → Vault","words":["vault","password","logins","secrets","2fa","保险库","密码","密钥"]},
  {"id":"page:about","path":"Settings → About","words":["about","help","feedback","diagnostics","logs","updates","version","关于","帮助","反馈","诊断","日志","更新","版本"]},
  {"id":"wake-automations","path":"Automations, in the sidebar","words":["keep this computer awake for scheduled automations","awake"]},
  {"id":"always-on","path":"Settings → General → Keep running in the background","words":["always on","always-on","home server","spare computer","mini","server at home","run all day","24/7","open at login","awake"],"only":"the desktop app, on this computer's own page"},
  {"id":"domain","path":"Settings → Runtime environments → Address","words":["domain","dns","https","custom domain"],"only":"a Cloud's or server's own page"},
  {"id":"providers","path":"Settings → AI → Model connections","words":["model providers","openai compatible","openai-compatible","openai compat","兼容 openai","models","api","url","key","pi","anthropic","responses","router","openrouter","groq","base url","api key","模型连接","密钥"]},
  {"id":"local-models","path":"Settings → AI → Connect local models","words":["ollama","lm studio","local model","本地模型","lmstudio","bionic"]},
  {"id":"voice-services","path":"Settings → AI → Voice and calls → Speech replies","words":["语音","语音回复","voice","speech","tts","朗读","chatterbox"]},
  {"id":"call-mode","path":"Settings → AI → Voice and calls → Default call mode","words":["call mode","take turns","live","voice calls","通话模式","默认通话","轮流说话","语音与通话"]},
  {"id":"device-call-mode","path":"Settings → General → Call mode on this device → Default call mode","words":["call mode","take turns","live","voice calls","通话模式","默认通话","轮流说话"],"only":"Settings without the AI page, for team members or remote clients"},
  {"id":"realtime-services","path":"Settings → AI → Voice and calls → Realtime calls","words":["实时通话","realtime","live calls","azure"]},
  {"id":"keys","path":"Settings → AI → Model connections","words":["api keys","api key","keys","key","openai","anthropic","api url"]},
  {"id":"routing","path":"Settings → AI → Decision model configuration","words":["decision","routing","who answers","jev","typesafe","rlcd","决策模型"]},
  {"id":"cloud-desktop","path":"Settings → Runtime environments → Cloud desktops","words":["boat","box","cloud desktop","云桌面","云端桌面"]},
  {"id":"server-desktop","path":"Settings → Runtime environments → Your Linux servers","words":["vps","ssh","own server","服务器连接"]},
  {"id":"images","path":"Settings → AI → Image generation","words":["image generation","images","generate","picture"]},
  {"id":"about-you","path":"Settings → General → Your name, photo and about you","words":["name","my name","photo","avatar","picture","profile","profile picture","about me"]},
  {"id":"shared-rules","path":"Settings → Bot defaults and rules → Instructions for your bots","words":["rules","rules for every bot","instructions"]},
  {"id":"away-emails","path":"Settings → General → Email me when I'm away","words":["away","emails","email me"],"only":"a team's or a self-hosted server's Settings, for admins"},
  {"id":"limits","path":"Settings → Bot defaults and rules → Runtime limits","words":["group turns","timeout","tool time limit","parallel threads","concurrency"]},
  {"id":"parallel","path":"Settings → Bot defaults and rules → Runtime limits → Parallel threads","words":["parallel","threads","concurrency"]},
  {"id":"group-turns","path":"Settings → Bot defaults and rules → Runtime limits → Group turns","words":["group","turns"]},
  {"id":"skills","path":"Settings → Bot defaults and rules → Skills","words":["skills","library"],"only":"a place with the skills library on"},
  {"id":"early","path":"Settings → Bot defaults and rules → Early features","words":["experimental","early","preview","write their own skills"]},
  {"id":"browser","path":"Settings → Runtime environments → Built-in browser","words":["browser","profiles","browser profiles","open sites","new browser"]},
  {"id":"browser-proxy","path":"Settings → Runtime environments → SOCKS5 proxy","words":["socks5","proxy","代理","SOCKS5 代理"]},
  {"id":"browser-engine","path":"Settings → Runtime environments → Use the Chrome control engine","words":["chrome driver","browser engine","agent-browser","浏览器控制引擎"]},
  {"id":"desktop-kinds","path":"Settings → Runtime environments → Desktops","words":["private desktop","sandbox","docker","podman","container","vps","own server","cloud desktops","desktop","vm"]},
  {"id":"saved-steps","path":"Settings → Runtime environments → Repeat computer tasks without AI","words":["repeat","saved steps","without ai"]},
  {"id":"vault","path":"Settings → Vault","words":["password","passwords","login","logins","secrets","2fa","totp"]},
  {"id":"grok-move","path":"Settings → Data and backups → Bring things in → Move from Grok Bot","words":["grok","grok bot","move from","import","bring","another app"]},
  {"id":"ai-apps","path":"Settings → Data and backups → Bring things in → From your AI apps","words":["import","bring","skills","mcp","claude code","codex","cursor","gemini","hermes","openclaw"]},
  {"id":"backup-import","path":"Settings → Data and backups → Bring things in → Import backup","words":["restore","import","bring","backup","backups","bring back"]},
  {"id":"bring-in","path":"Settings → Data and backups → Bring things in","words":["import","move from","bring"]},
  {"id":"backup-export","path":"Settings → Data and backups → Take things out → Export full backup","words":["backup","backups","export","full backup","download"]},
  {"id":"take-out","path":"Settings → Data and backups → Take things out","words":["export","backup"]},
  {"id":"storage","path":"Settings → Data and backups → Storage","words":["attachments","clear attachments","event log","cleanup","retention"]},
  {"id":"activity","path":"Settings → Data and backups → Activity","words":["activity","audit","audit log","history","who did what"],"only":"AI Bot in a browser"},
  {"id":"members","path":"Settings → General → Members","words":["invite","roles","admins"]},
  {"id":"bot-access","path":"Settings → General → Bot access","words":["who can","share","permissions"]},
  {"id":"account","path":"Settings → General → Your account","words":["sign in","log in","log out","sign out","email","account","ai bot cloud"]},
  {"id":"organization","path":"Settings → General → Organization","words":["company","organisation","managed"],"only":"a company's managed AI Bot"},
  {"id":"updates","path":"Settings → About → Updates","words":["update","version","check for updates","release","更新","版本"],"only":"the desktop app"},
  {"id":"troubleshooting","path":"Settings → About → Troubleshooting","words":["logs","log folder","open logs folder","troubleshooting","日志","日志文件夹","故障排查","troubleshoot"],"only":"the desktop app"},
  {"id":"help","path":"Settings → About → Help","words":["help center","feedback","diagnostics","反馈","诊断"]},
  {"id":"language","path":"Settings → General → Language","words":["language","translate","翻译"]},
  {"id":"send-key","path":"Settings → General → Send messages with","words":["enter","return","shift+enter","new line","keyboard"]},
  {"id":"talk","path":"Settings → General → Talk shortcut","words":["voice","microphone","mic","dictation","talk"],"only":"the desktop app"},
  {"id":"notifications","path":"Settings → General → Notifications","words":["notifications","notify","alerts","sounds","mute","silent","chime","通知音效","提示音"]},
  {"id":"startup","path":"Settings → General → Startup","words":["open at login","startup","launch"],"only":"the desktop app"},
  {"id":"theme","path":"Settings → Appearance → Theme","words":["skin","looks","themes"]},
  {"id":"bubbles","path":"Settings → Appearance → Use the bot's color for my messages","words":["message color","my messages","bubbles"]},
  {"id":"desktop-island","path":"Settings → Desktop island → Desktop island settings","words":["shelf","dock","置物架","桌面灵动岛"],"only":"the desktop app"},
  {"id":"tool-calls","path":"Settings → Appearance → Chat","words":["tool calls","this run","chat width","font","typeface"]},
  {"id":"skill-burger-switch","path":"Settings → Bot defaults and rules → Skill Burger","words":["skill burger","skill burgers","burger","saved runs","workflows"]},
  {"id":"native-cli","path":"Connect apps → Local AI applications","words":["local clis","local ai","本机 ai"]},
  {"id":"apps","path":"the Apps panel (Connect apps, at the bottom of the sidebar)","words":["apps","gmail","slack","calendar","notion","connect app","integrations"]},
  {"id":"bot-settings","path":"a bot's own Settings (click the bot's name at the top of its chat)","words":["a bot's own settings","approvals","safety","routines","memory","bot's notifications"]},
  {"id":"shortcuts","path":"Settings → Keyboard shortcuts","words":["keyboard shortcuts","hotkeys","cheat sheet","键盘快捷键","快捷键"]},
  {"id":"sidebar","path":"the sidebar","words":["sidebar","order","pin","group","archive"]},
] as const satisfies readonly SettingsPlace[];

export type SettingsPlaceId = (typeof SETTINGS_PLACES)[number]["id"];
