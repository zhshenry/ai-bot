# CI job selection

Development uses `dev`; production RC and stable releases use `main`. Pushes to both branches trigger CI. Local development stays in the project root on `dev`, tracking `origin/dev`; see the [branch rules](standards/README.md#分支与工作树).

AI Bot's product host and desktop release target is Windows x64. Linux host support and Antigravity integration are retired; see the [retirement record](requirements/shared/rel005-upstream-retirement-and-identity/platform-antigravity-retirement-20261202.md). The [previous CI guide](archive/platform-retirement-20261202/ci.md) is retained as history.

Every pull request runs preflight and the CI gate. Preflight validates localization, the model manifest, announcements, source guards, lint and CI selection. A failing preflight fails the gate.

The current workflow and selector are [.github/workflows/ci.yml](../.github/workflows/ci.yml) and [scripts/ci-scope.mjs](../scripts/ci-scope.mjs).

| Changed area | Selected checks |
| --- | --- |
| Documentation | Documentation tests on Windows |
| Locales | Build and focused locale tests on Windows |
| Renderer | Build, two affected renderer shards and renderer smoke |
| Isolated release-verification tools | Verifier contracts and migration checks; no application fan-out |
| Script tests | Windows suite, renderer smoke and browser identity |
| Server or desktop | Build, Windows suite, behavior evaluations, packaged-server smoke, renderer smoke, browser identity and browser driver |
| Windows computer control | Server checks plus the Windows CUA job |
| Unknown or broad infrastructure | Every selectable check |

The complete suite uses eight Windows shards with two files in parallel per shard. All end-to-end files are eligible on Windows (AI_BOT_VITEST_E2E=all), including general application tests previously assigned only to Linux. Platform-specific negative guards can still run on Windows. Supported shared download, hash, path, permission and archive protections stay covered. A platform-dependent fixture can still skip; a skip is reported separately from a pass.

Pull requests use changed-file selection. Renderer tests cover src/; locale subsets already include src/ and therefore do not duplicate the renderer or documentation subset. Changes to server code, shared contracts, dependencies, packaging or unknown paths retain the complete runtime checks. The release publisher and regression selector are not classified as isolated verifiers. Main pushes and merge groups use the main scope; nightly and manual runs use the complete scope. A commit already verified by the merge queue can reuse that result through the existing gate. Each shard finishes independently because the matrix disables fail-fast.

CI and the [Windows acceptance workflow](../.github/workflows/ai-bot-acceptance.yml) use windows-2022 and Node 24. Acceptance is manual: ordinary PRs and main pushes do not start a second complete matrix or rebuild an installer. For an integrated candidate, or for a feature that needs installed-app verification, dispatch acceptance on its exact revision before release.

Full CI shards publish the same evidence names as acceptance. Acceptance can link to eight passing shards from CI or an earlier acceptance run for that exact SHA and attempt. Forks, PR merge runs, focused subsets, failed or skipped test steps, expired artifacts and environment mismatches cannot count as full proof. All eight reports must match the actual Windows image version, architecture and Node version on the planning runner; the windows-2022 label alone is insufficient. A change in the lockfile or suite changes the SHA. Missing evidence triggers a fresh suite. Both paths proceed to type, lint, locale, native and packaged checks, release build, real NSIS installation and isolated UI acceptance. See the [release standard](operations/release.md#构建与四项-windows-产物) for the separate checks on downloaded release bytes.

Renderer smoke has three shards with one worker per runner. Each runner prepares its pinned browser before the test timer starts; files are not run concurrently against that runner's browser. Deleted test paths are checked in preflight. Pi rendering fixtures and CLI application fixtures retain their own roles; former UI routes are updated with the corresponding capability checks, rather than skipped. Each shard uploads its JSON and screenshots. A manual CI dispatch defaults to `scope=all`; `scope=ui` runs preflight and renderer smoke for focused diagnosis. UI-only success cannot authorize skipping the suite on a later docs push, satisfy release CI, or supply the eight full-suite reports required by acceptance.

Each matrix job records JSON results and its slowest 20 test files in the job summary. Update the duration sequencer's weights with `node scripts/testing/update-shard-weights.mjs --run <full-run-id>` after a representative complete Windows run; this supports CI and acceptance reports and drops deleted files. The [dated implementation record](requirements/shared/rel002-release-and-issue-workflow/ci-optimization-20261204.md) separates measured baseline, targeted checks and actual new-run results.

The source changes alone do not prove a new complete Windows run or a released installer. Record the candidate, checks, skipped tests, real installation and release as separate results in the requirement's QA record.
