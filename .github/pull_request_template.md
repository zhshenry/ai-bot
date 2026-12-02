<!--
Please read CONTRIBUTING.md first — it's short. One concern per PR;
big changes should have an issue agreeing on the approach before code.
-->

## What changed

## Why

## How it was verified

<!-- For behavior changes, list the affected existing scenarios, changed expectations, compatibility checks and results on the integrated code. Mark pending verification. -->

## Screenshots (UI changes)

<!-- before/after images; video for anything animated -->

## Checklist

- [ ] Ran typecheck and recorded the affected regression tests and results in line with the [development standards](https://github.com/zhshenry/ai-bot/blob/main/docs/standards/README.md#行为变更与回归)
- [ ] Server behavior changes come with tests (see CONTRIBUTING.md → Tests)
- [ ] No `.aibot-scratch/build/server/` edits (it's build output)
- [ ] macOS-only code is platform-gated; no `shell: true` / cmd.exe string-building
- [ ] No secrets in logs, responses, events, or argv
