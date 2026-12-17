# 25. CI for ready pull requests and changed paths

Status: Accepted (2026-12-17). Supersedes the workflow triggers and job conditions in [ADR 11](0011-required-ci-checks.md).

## Context

Draft pull requests and documentation changes used the same runner time as app changes. The app and its tests already keep their inputs beside the code and test suites.

## Decision

- Start pull request checks when a ready pull request opens, reopens, or receives a push, and when a draft becomes ready. Returning a pull request to draft cancels its in-progress run. Draft checks use no runners.
- Apply path detection to ready pull requests and pushes to `main`. Changes limited to documentation, optional development or research material, and local tooling run repository lint. App changes run lint, type checking, unit tests, and both end-to-end suites.
- Run the full app checks on merge queue entries, manual runs, oversized pull requests, and inconclusive diffs.
- Keep `CI passed` as the stable check name. It requires successful path detection and lint. It also requires success from both test jobs when app checks apply, or an intentional skip of both when they do not apply.
- Run `pnpm audit` for changes to the root package manifest, lockfile, or pnpm workspace configuration. It also runs on manual dispatch, when change filtering is inconclusive, and each Tuesday at 07:23 UTC. The weekly run uses only the audit job. Audit findings fail that job and the workflow. `CI passed` evaluates the app checks independently.
