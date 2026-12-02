# CI job selection

AI Bot's product host and desktop release target is Windows x64. Linux host support and Antigravity integration are retired; see the [retirement record](requirements/shared/rel005-upstream-retirement-and-identity/platform-antigravity-retirement-20261202.md). The [previous CI guide](archive/platform-retirement-20261202/ci.md) is retained as history.

Every pull request runs preflight and the CI gate. Preflight validates localization, the model manifest, announcements, source guards, lint and CI selection. A failing preflight fails the gate.

The current workflow and selector are [.github/workflows/ci.yml](../.github/workflows/ci.yml) and [scripts/ci-scope.mjs](../scripts/ci-scope.mjs).

| Changed area | Selected checks |
| --- | --- |
| Documentation | Documentation tests on Windows |
| Locales | Build and focused locale tests on Windows |
| Renderer | Build, Windows suite and renderer smoke |
| Script tests | Windows suite, renderer smoke and browser identity |
| Server or desktop | Build, Windows suite, behavior evaluations, packaged-server smoke, renderer smoke, browser identity and browser driver |
| Windows computer control | Server checks plus the Windows CUA job |
| Unknown or broad infrastructure | Every selectable check |

The complete suite uses eight Windows shards with two files in parallel per shard. All end-to-end files are eligible on Windows (AI_BOT_VITEST_E2E=all), including general application tests previously assigned only to Linux. Platform-specific negative guards can still run on Windows. Supported shared download, hash, path, permission and archive protections stay covered. A platform-dependent fixture can still skip; a skip is reported separately from a pass.

Pull requests use changed-file selection. Main pushes and merge groups use the main scope; nightly and manual runs use the complete scope. A commit already verified by the merge queue can reuse that result through the existing gate. Each shard finishes independently because the matrix disables fail-fast.

The separate [Windows acceptance workflow](../.github/workflows/ai-bot-acceptance.yml) runs every eligible Vitest file in eight shards, then type, lint, locale, native and packaged checks, Windows release build, real NSIS installation and isolated UI acceptance. A failed test shard prevents installation acceptance from starting. No Linux supplement or packaging workflow remains.

The source changes alone do not prove a new complete Windows run or a released installer. Record the candidate, checks, skipped tests, real installation and release as separate results in the requirement's QA record.
