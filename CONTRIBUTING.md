# Contributing to AI Bot

Start with [AGENTS.md](AGENTS.md), the [documentation index](docs/README.md),
and [development standards](docs/standards/README.md). Requirements use the
[REL register](docs/requirements/README.md); maintain each proposal, tasks
and actual acceptance results together.

## Development

Use Node.js 24 or newer and pnpm 10.33.0.

~~~sh
git clone https://github.com/zhshenry/ai-bot.git
cd ai-bot
pnpm install --frozen-lockfile
pnpm dev
~~~

The dev command starts the desktop. Use pnpm start:web for the web entry,
or pnpm dev:ui and pnpm dev:server for separate development processes.
Main Bot conversations use Pi and a configured model connection.
Claude, Codex, Cursor and other local CLIs are optional applications that
the Bot can delegate work to.

## Changes and verification

Keep changes focused. Explain the problem, resulting behavior and checks.
Preserve user data and unrelated work. UI work follows [DESIGN.md](DESIGN.md)
and [UX-CONTRACT.md](UX-CONTRACT.md), including failure, empty and narrow-window
states.

~~~sh
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm check:electron
pnpm test
~~~

Run meaningful targeted tests while developing, then the checks required
by the affected feature. Record failures and untested external integrations
explicitly. A compilation result does not prove vendor or hardware behavior.

For server and conversation changes, follow the
[isolated verification workflow](docs/verification/README.md):

~~~sh
node --experimental-strip-types scripts/control-ai-bot.ts launch
~~~

Use the fixture's printed URL for subsequent commands. Never verify mutations
against the user's running application or home directory.

## Files and releases

Shared previews belong in dev/previews/. Requirement-specific designs,
prototypes and retained evidence belong beside that requirement's proposal.
Disposable tools and results belong under .aibot-scratch/.
Build output is .aibot-scratch/build/{ui,server,native}.

The [release procedure](docs/operations/release.md) governs version, build,
checksums, GitHub Releases and installation acceptance. Windows releases use
the installer and update metadata; do not produce portable releases.
Publishing, tagging and version changes require the user's release request.

Keep [NOTICE](NOTICE) and third-party licenses. Source attribution is
independent of this product's hosting, feedback and updates.
