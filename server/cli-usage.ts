import { HEADLESS_VERBS } from "./headless/args.ts";

export { HEADLESS_VERBS as HEADLESS_VERB_NAMES };


export function routeCli(argv: readonly string[]): { headless: boolean; argv: string[] } {
  if (argv[0] === "account") return { headless: false, argv: ["login", "logout", "status"].includes(argv[1] ?? "") ? argv.slice(1) : ["--help"] };
  if (argv[0] === "login" && argv.some((arg) => /^--(?:email|relay)(?:=|$)/.test(arg))) return { headless: false, argv: [...argv] };
  return { headless: HEADLESS_VERBS.has((argv[0] === "help" ? argv[1] : argv[0]) ?? ""), argv: [...argv] };
}

export const HEADLESS_USAGE = `Drive a running workspace (scripts, CI, other agents):
  ai-bot login [SERVER]            sign this terminal in once: AI Bot shows a card to allow it (logout, whoami, use NAME, servers)
  ai-bot status                    every bot at a glance: working, waiting on you, paused, failed or idle, and its computer
  ai-bot bots delete|pause|resume|stop (BOT… | --team T | --all)   act on bots; delete asks first (--yes, --dry-run)
  ai-bot stop (BOT… | --team T | --all)   stop their work now, without pausing
  ai-bot threads list|clear|delete BOT    a bot's conversations
  ai-bot computers list|start|sleep       the bots' cloud computers
  ai-bot doctor                    check the server answers and an engine is ready
  ai-bot credentials export|preview|import|rollback   encrypted personal credential recovery (see help credentials)
  ai-bot doctor --host             check this Linux machine can run a server (exit 7 if not)
  ai-bot doctor --data [--fix]     check (and safely repair) this computer's data folder (exit 8 if a problem is left)
  ai-bot bots | channels | models  your bots, your rooms, the engines and their models
  ai-bot run BOT "do this"         give a bot one job and wait until it and every teammate it asked are done
  ai-bot send BOT "text"           send one message and return at once
  ai-bot wait BOT                  wait on work already running
  ai-bot messages BOT              the latest messages of a conversation
  ai-bot interrupt BOT [--tree]    press Stop (--tree: and every teammate on its job)
  ai-bot export BOT --out DIR      write a job's transcripts, files and screens to DIR
  ai-bot events [--job THREAD]     the server's live events as JSON lines
  ai-bot team apply FILE           make the workspace match a team file (team export writes one)
  ai-bot engine set claude --key-env ANTHROPIC_API_KEY   give it an engine without a screen
  ai-bot connect URL --code CODE --out FILE              get a token for a workspace elsewhere
  ai-bot token create NAME --out FILE [--expires 90d]    a token for CI that ends on its date (token list, token revoke ID)
  ai-bot new-bot | new-channel | set-model | edit | mcp

  Server: --url URL (or AI_BOT_URL), --port N (or OMB_PORT), else the one you signed in to, else this computer's.
  Token: your ai-bot login, or AI_BOT_TOKEN or --token-file FILE for scripts. --json prints one JSON document;
  progress goes to stderr (--quiet drops it). Exit: 0 done, 1 failed, 2 usage, 4 needs login, 5 not allowed,
  6 busy, 7 not found. ai-bot help VERB for the details.`;

/** The usage text, its commands written the way this CLI was started (`npx ai-bot …`). */
export function usage(prefix = "ai-bot"): string {
  return USAGE.split("\n").map((line) => line.replace(/^(\s+)ai-bot(?= )/, `$1${prefix}`)).join("\n");
}

export const USAGE = `ai-bot — your team of AI bots, ready in a few steps

  ai-bot                         set up once, then open your workspace
  ai-bot setup [--data-dir DIR]
  ai-bot start [the same options as serve]
  ai-bot serve [--port 8799] [--data-dir DIR] [--label NAME]
  ai-bot pair  [--label NAME] [--ttl 24h] [--public-url https://host]
  ai-bot devices [revoke ID]
  ai-bot --version
  ai-bot access list | add EMAIL [--chat-only] | remove EMAIL
  ai-bot service install [the same way-in options as serve] [--port N] [--data-dir DIR] | uninstall
                    [--sentinel]   (the health scan below, every two minutes, instead of the server)
  ai-bot sentinel [--data-dir DIR] [--out DIR] [--once] [--json]   (read-only health scan; see --help)
  ai-bot config backups | restore NAME    (dated copies of the settings file; see --help)
  ai-bot browser install [--with-deps] | status
  ai-bot fleet init --domain HOST [--operator USER] | create NAME --admin EMAIL [--member EMAIL] [--brand FILE]
                    [--anthropic-key-file FILE] [--cap USD] [--memory 1G]
                  | list | users NAME add|remove EMAIL [--chat-only] | suspend NAME | resume NAME
                  | delete NAME --yes [--keep-data] | upgrade   (all take --dry-run)
                  | agent [--socket PATH] [--group USER]   (root; installed by init --operator)

setup   choose AI access; keep existing bots and chats
start   use your saved settings and open the workspace
serve   start the server without prompts
pair    issue a one-use browser sign-in code for the running server
sessions list browser sign-ins; revoke ID signs one out
access  who may sign in with an emailed code at /pair: an address or
        @domain; --chat-only gives chat and approvals without settings.
        Takes effect at once, no restart.
service keep the server running across reboots: writes a systemd unit
        (Linux) for the same serve options and
        prints the commands that install it. Run from npx, it first
        installs a copy of this version next to your data for the service.
browser install: the bots' browser engine (agent-browser, pinned) into the
        data dir, and Chrome for Testing into the user's browser cache.
        --with-deps also installs
        the Linux libraries Chrome needs (run as root once). Then run
        browser install as the user running serve, from that user's home.
        status: what the current user and data directory have.
fleet   many client workspaces on one Linux server, each its own account,
        service, data folder, brand, sign-in list and keys at NAME.HOST
        behind the system Caddy. Plans are printed unless run as root;
        --dry-run always prints. Install the package permanently first.
        init --operator USER also installs the fleet agent, a root service
        on a Unix socket only USER may open, so the workspace running as
        USER manages the others from Settings → Installations.

Ways in (pick one; --lan can join any):
--public-url you already have HTTPS in front (cloudflared, Caddy, nginx):
             the link uses that address, after checking it reaches this
             server. http:// is accepted only for a private network address.
--lan        this network only, plain http: listens on this machine's
             private addresses and answers nobody on the open internet
--domain     serve at https://HOST on your own domain: a pinned Caddy is
             downloaded once and run alongside the server, and gets the
             certificate itself. Point the domain's DNS at this machine and
             open ports 80 and 443.

--no-open   do not open a browser window
--no-pair   do not print a pairing code
--local     start locally this time, ignoring saved remote-access settings

${HEADLESS_USAGE}

Install once with \`npm install -g ai-bot\`, then type \`ai-bot\`.
Or run without a global install: \`npx ai-bot\`. Node 24+ is required.
`;
