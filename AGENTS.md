# AI Bot agent notes

## Protect project rules

Read and reuse existing instructions before setup or development. Follow the
[project rules policy](docs/standards/README.md#项目规范保护). Explain the reason
and impact before changing project rules. Creating, editing, replacing or
deleting them requires explicit user authorization. Never weaken tests,
handoff checks or release requirements to pass a task.

## Applications and connectors

For every application or connector change, follow the
[connector standard](docs/standards/connectors.md) and record the impact on
packages, the host, permissions and existing users in the handoff. Keep enterprise
connector sources separate. Only signed catalogs and GitBook scaffolding belong
on the intranet ai-bot connector_pages branch.

## Branches and worktrees

Develop in the project root on local `dev`, tracking `origin/dev`. Keep only
`dev` locally and `dev` plus `main` on origin. `main` is the production release
branch for both RC and stable releases. Integrate and verify an authorized
release candidate on `main` before tagging and publishing it. Development
merges do not authorize a release.

Before editing or pushing from the project root, run
`pnpm release:status --development` and follow the
[parallel RC rules](docs/standards/README.md#云端-rc-期间的开发). During
candidate preparation, hand off the affected files and pause changes to them.
Once the release session confirms the frozen SHA, develop, test, commit and
push the next version on `dev`, including during rehearsal. Leave `main`,
release worktrees, frozen inputs and tags to the release session. Never merge
next-version changes into the active RC. Hand off each requirement separately.
Keep the agreed RC scope and explicit wait instructions. Check the handoff
list with `pnpm release:status --scope <scope.json>`. Follow the cloud plan
check's `next` result before an authorized release. Report verified public
installation and upgrades separately from completed local archival.

Coordinate active writers before switching branches or removing worktrees.
Preserve uncommitted work, unique commits and original evidence before cleanup.
Temporary build or verification worktrees must be removed after their task;
do not leave extra development branches or repositories behind. See the
[development standards](docs/standards/README.md#分支与工作树).

## Documentation and requirements

Start with the [documentation index](docs/README.md) and
[development standards](docs/standards/README.md). Before adding, naming or
moving a requirement, read the [requirements rules and register](docs/requirements/README.md).
Keep its REL number, use `proposal.md` as the entry, and link its design,
prototype, specification, tasks and actual verification. Update the existing
task list, proposal and register together; distinguish implementation,
isolated verification, external deployment and released versions.

Before claiming a server or conversation change works, follow
[`docs/verification/README.md`](docs/verification/README.md). Always launch an
isolated fixture; never verify mutations against the user's live app or data.

UI changes follow [`DESIGN.md`](DESIGN.md) and
[`UX-CONTRACT.md`](UX-CONTRACT.md).

## Development files

Keep shared component preview entry points in `dev/previews/`. Put
requirement-specific runnable prototypes and their dependencies in that
requirement's `prototype/`, and retained evidence in its `evidence/`.
Only `index.html` and `rail.html` belong at the project root. Put disposable
verification output and generated build caches under `.aibot-scratch/`. Use `verify-evidence/` for
reports and screenshots, `verify-tools/` for verification tools, `tsbuild/` for
compiler state, and `archive/` for completed experiments. Preserve original
evidence contents when relocating them. Historical plans do not override these
directory conventions.

Build output lives in `.aibot-scratch/build/{ui,server,native}`. Deployment
assets live in `ops/deploy/`, behavior evaluations in `tests/evals/`, release
tools in `scripts/release/`, and feedback operations in `scripts/feedback-receiver/`.

## Releases and regression

Release requests default to `X.Y.Z-rc.N` GitHub prereleases, starting at rc.1.
Publish a formal `X.Y.Z` only when the user explicitly asks to make it formal.
Prepare it from the latest published RC's frozen tag and commit, not later main;
removing the suffix requires a new build and installed acceptance. Keep the RC
and its assets intact. Follow [the release rules](docs/operations/release.md).

Behavior changes include their affected expectations, fixtures, CI selection
and packaging contracts in the same change. Follow the
[regression standard](docs/standards/README.md#行为变更与回归); keep implementation,
targeted verification, complete Windows gates and public release evidence separate.

For scope, blockers and progress, follow the
[delivery rules](docs/standards/README.md#交付范围与阻塞判断).

When changing shared defaults, permissions or common fixtures, check downstream
flows in the same change. Update the impact checks in `scripts/release/preflight.mjs`
for dependencies the import graph cannot see. Resolve failures introduced by
the change before marking development complete.

Every development handoff must include classified user-facing changes in
`releaseNotes.items` or explain an internal-only change in
`releaseNotes.internalReason`. Before freezing an RC, generate and review the
[release notes](docs/operations/release.md#发布说明与更新弹窗) with `pnpm release:notes`.

Before handing off completed development, record the scoped file hashes,
actual checks and remaining work with `pnpm release:handoff`; follow the
[checked handoff rules](docs/operations/release.md#开发交接与自动接续).
Use one checklist per independent change, including when another agent
developed it. Check the selected downstream tests before declaring it done.
Before pushing a frozen RC to main, run `pnpm release:quick --input <notes-input.json>`
against the receiving branch. Keep the full Windows and installation gates.

## Comments

Write a comment only for what the code cannot say:

- a license or attribution notice;
- a fact forced by something outside this code (a vendor, CLI, OS, browser,
  Electron or protocol behaviour), with its version when it has one;
- the doc comment of a public contract: the wire types in `shared/`, the
  driver interface, the preload bridge, `config.json` fields people edit;
- a link to an upstream issue;
- a security invariant or a known open risk.

Do not narrate what the next line does, restate a name, record history ("used
to", "no longer", PR or issue numbers, plan or slice names: git has it), point
at other files, draw banners or leave commented-out code. When our own code
needs a paragraph to explain a surprise, change the code instead: a better
name, a type, an extracted function, one shared helper. A rule ("never X",
"must match Y") belongs in a type, a test or a lint rule. Never suppress a lint
rule that guards correctness; fix the code.

More specific `AGENTS.md` files override this note within their directories.
