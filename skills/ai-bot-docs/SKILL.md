---
name: ai-bot-docs
description: "Explain how this AI Bot installation works: settings, API model connections, native CLI applications, continuous chats, memory, skills and local data. Use for questions about AI Bot itself."
---

# AI Bot, from this installation

Answer in the person's language. Check the running app before explaining its
current values. Use the `app_settings` tool's `find` and `get` actions when
available; use `list_models` for the current model catalog. If a tool or file
is unavailable, distinguish documented behavior from unverified local state.

## Models and applications

- Bots run through the in-process Pi Agent using an API connection configured
  in Settings → AI → Model connections. The model connection supplies its API URL, key
  and model IDs.
- Claude Code, Codex, Grok, Cursor, pi, DSH and Hermes are separate native
  applications under 连接应用 → 本机 AI 应用. Pi delegates through `run_cli`
  and receives the result; each application keeps its own configuration,
  login and model defaults. Connecting one does not configure Pi's API model.
- Codex, Cursor, Claude Code and DSH can use supported Windows Desktop task
  engines. A detected program is not proof of authentication or a successful
  model task. Changing its path requires reconnecting the application.
- Settings → AI also owns image generation, speech replies, real-time calls
  and the JEV helper. These capabilities have their own connections and
  protocol requirements. Read the current settings instead of guessing that
  a chat-compatible endpoint supports every capability.

## Chats, memory and permissions

- Each Bot has one continuous main chat. Start fresh resets model context;
  it does not create a second main chat. Older separate conversations remain
  history. Background work and room tasks have their own execution records.
- `MEMORY.md` and `memory/` are the Bot's persistent notes. Memory, files and
  the main conversation stay with the calling Bot during CLI delegation.
  Read the Bot and team scopes before describing who can see a note.
- Approval mode and tool selection belong to the Bot. Pi applies the app's
  approval gateway; a CLI subtask also uses its driver's permission handling.
  Use the actual settings and available tools to explain what is allowed.
- Bundled skills are selected by request and available capabilities. Imported
  and learned skills have their own enabled state and review records. A skill
  is guidance; it does not install tools or grant additional permission.

## Local data and changes

The default data directory is `~/.aibot/` (`%USERPROFILE%\.aibot` on Windows).
`AI_BOT_DATA_DIR`, `AI_BOT_DATA_DIR` or `ONOBOT_DATA_DIR` can select another
directory. Use the running installation's resolved directory; do not merge
old folders or infer that an old folder is active merely because it exists.

| Relative path | Contents |
| --- | --- |
| `config.json` | App and model settings; contains secrets. Read only necessary fields and never quote a key back. |
| `bots.json` | Bot records, model choices, instructions and permissions. |
| `bots/<botId>/SOUL.md` | Mirror of a Bot's standing instructions. |
| `routines.json` | Routines and their records. |
| `workspaces/<botId>/` | Bot files, memory and private skills. |
| `skills-library/` and `skill-state/` | Shared skill library and per-Bot skill state. |

Change settings through `app_settings` or the app's supported API. Change Bot,
routine and memory records through their owning tools or API, not by editing
live storage files. Follow the response's restart requirements, then read back
the value and check runtime status before claiming the change took effect.
Credentials use the app's secure forms; do not ask the person to paste keys in
the conversation.

## Devices and current documentation

Remote phone/tablet pairing is unavailable. The Devices page may show saved
records and development status; do not offer pairing codes or relay setup.
Authorized USB Android control is a separate capability using the `phone`
tools; check its status and ask the person to unlock or authorize the device
when required.

In a source checkout, use the current pages relevant to the question:

- `docs/ai-bot-pi-runtime.md`: Pi, native applications and continuous chats.
- `docs/verification/aibot-data-dir-20261128.md`: the data-directory contract.
- `docs/verification/native-desktop-20261129.md`: Windows Desktop engines.
- `docs/verification/settings-consolidation-20261128.md`: current settings.
- `docs/verification/domestic-services-20261128.md`: image, speech and calls.
- `docs/memory.md` and `docs/approval-levels.md`: memory and permissions;
  check their details against this installation.

The running app wins when documentation differs. Name what you checked and
what remains unverified; do not substitute an upstream product's features for
this installation.
