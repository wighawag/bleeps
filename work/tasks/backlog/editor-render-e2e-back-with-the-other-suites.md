---
title: Run the editor render e2e with the other suites again, once the stalling wallet answers eth_chainId itself
type: task
status: backlog
created: 2026-12-01
from: QA baseline 2026-11-24, finding F24's remainder (the human, 2026-12-01: "F24 should be also attended to")
---

# Run the editor render e2e with the other suites again

## Why

`web/playwright.config.ts` runs `editor-preview.e2e.ts` in its own project, `chromium-heavy-renders`, after everything else (commit 2d1358c3, QA F24). One editor render is tens of millions of gas, and the hardhat node runs one call at a time, so while it renders it answers nothing else for seconds. The burner wallet no longer cares (`@etherkit/burner-wallet` 0.2.4 answers `eth_chainId` from memory), but the e2e stalling wallet (`web/e2e/fixtures/stalling-wallet.ts`, inherited from jolly-roger) still forwards `eth_chainId` to the node: run alongside the renders, account-panel and escape-hatch failed on "Your wallet is not responding" (2026-11-28). The separate project costs wall time and hides any interaction between the renders and the rest.

## Depends on

jolly-roger `work`: `work/tasks/backlog/stalling-wallet-answers-eth-chainid-from-memory.md` (the fix belongs in the fixture, at jolly-roger `main`, and reaches bleeps by the cascade). Do not fork the fixture here: bleeps keeps it identical to its stem.

## What

After that fix is cascaded into bleeps:

1. Fold `chromium-heavy-renders` back into `chromium` (drop `HEAVY_RENDER_SUITES` and the project's comment, or keep the comment as history in the commit message).
2. Run the full e2e (`pnpm --filter ./web test:e2e`) several times; watch account-panel, escape-hatch and pending-operation in particular.
3. If something still times out against a busy node, keep the separate project and rewrite its comment with the new reason.

## Acceptance

- Full e2e green, repeatedly, with the editor renders in the same project as the others; or the separate project kept with a recorded reason.
