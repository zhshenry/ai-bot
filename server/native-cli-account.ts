import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import type { NativeCliKind } from "../shared/native-cli.ts";

function content(path:string):string {
  try { return statSync(path).size <= 1024 * 1024 ? readFileSync(path, "utf8") : ""; }
  catch { return ""; }
}

export function hermesDirectory(env:NodeJS.ProcessEnv):string {
  const home=env.HOME || env.USERPROFILE || homedir();
  const local=env.LOCALAPPDATA && join(env.LOCALAPPDATA, "hermes");
  const root=env.HERMES_HOME?.trim() || (local && existsSync(local) ? local : join(home,".hermes"));
  if (env.HERMES_HOME && env.AI_BOT_HERMES_ROOT_ONLY === "1") return root;
  const name=content(join(root,"active_profile")).trim();
  if (!/^[\w-][\w.-]{0,127}$/.test(name) || name === "default") return root;
  const dir=join(root,"profiles",name);
  if (existsSync(join(dir,".deleted")) || existsSync(join(root,"profiles",".deleted",name))) return root;
  try { return statSync(dir).isDirectory() ? dir : root; } catch { return root; }
}

function hasSecret(value:unknown,depth=0):boolean {
  if (!value || typeof value !== "object" || depth>6) return false;
  return Object.entries(value).some(([k,v]) =>
    typeof v === "string" ? /^(?:access[_-]?token|refresh[_-]?token|token|api[_-]?key|auth[_-]?token|key|access|refresh|personal_access_token)$/i.test(k)
      && !!v.trim() && !v.startsWith("$") : hasSecret(v,depth+1));
}

export function nativeCredentials(kind:NativeCliKind,env:NodeJS.ProcessEnv):boolean {
  const home=env.HOME || env.USERPROFILE || homedir();
  const credentials=(root:string,...files:string[])=>files.some(file=>{
    const source=content(join(root,file));
    if(!source) return false;
    try { return hasSecret(file.endsWith(".yaml") ? parseYaml(source) : JSON.parse(source)); }
    catch { return false; }
  });
  const present=(...names:string[])=>names.some(name=>!!env[name]?.trim());
  const providers=["OPENAI_API_KEY","OPENROUTER_API_KEY","ANTHROPIC_API_KEY","GEMINI_API_KEY","DEEPSEEK_API_KEY","GROQ_API_KEY"];
  switch(kind){
    case "traeAgent":return present("TRAECLI_TOKEN","TRAECLI_PAT") ||
      credentials(join(env.TRAECLI_HOME || join(home,".trae"),"cli"),"auth.json","credentials.json","token.json","account.json");
    case "qoderCnAgent":return present("QODERCN_PERSONAL_ACCESS_TOKEN") ||
      credentials(env.QODERCN_CONFIG_DIR || join(env.QODERCN_CLI_HOME || home,".qoder-cn"),".credentials.json","auth.json","credentials.json","settings.json");
    case "workbuddyCodeAgent":return present("CODEBUDDY_API_KEY","CODEBUDDY_AUTH_TOKEN") ||
      credentials(env.CODEBUDDY_CONFIG_DIR || join(home,".codebuddy"),".credentials.json","auth.json","credentials.json") ||
      !env.CODEBUDDY_CONFIG_DIR && credentials(home,".codebuddy.json");
    case "piAgent":return present(...providers) || credentials(env.PI_CODING_AGENT_DIR || join(home,".pi","agent"),"auth.json","models.json");
    case "hermesAgent":{
      const dir=hermesDirectory(env);
      return present(...providers,"NOUS_API_KEY") || credentials(dir,"auth.json","config.yaml") ||
        /^[ \t]*(?:export[ \t]+)?[A-Z0-9_]+_(?:API_KEY|ACCESS_TOKEN)[ \t]*=[ \t]*["']?[^\s#"'$]/m.test(content(join(dir,".env")));
    }
    default:return false;
  }
}
