---
title: Editor preview over plain eth_call once the demo's node lifts the Amsterdam cap; keep or drop the eth_simulateV1 fallback
type: task
status: backlog
created: 2026-12-01
from: QA baseline 2026-11-24, finding F30(1) (the human, 2026-12-01: "close by adding a work/task/backlog in bleeps")
---

# Editor preview over plain eth_call once the demo's node is fixed

## Why

The demo's Sepolia node, `https://sepolia.etherplay.io`, runs reth v2.10.0 (`web3_clientVersion` answers `reth/v2.10.0-f5192ac/x86_64-unknown-linux-gnu`, checked 2026-12-01). After Amsterdam, EIP-8037 made several clients bound an `eth_call`'s EXECUTION gas at 2^24 (16,777,216) whatever the caller asks. For reth that is paradigmxyz/reth#28579, fixed by paradigmxyz/reth#28583 ("fix(rpc): lift Amsterdam tx gas caps for eth_call", merged 2026-11-18, merge commit 3e515ff3). That fix is in no reth release yet: the latest, v2.11.0 (2026-11-11), predates it. The same bug in geth is ethereum/go-ethereum#35838 (fixed by #35845), in erigon erigontech/erigon#24520.

On that node even the starter tune at speed 8 (about 16.8M gas) fails over `eth_call`. So the editor's preview (`renderTokenURI` in `web/src/routes/editor/lib/preview.ts`) falls back to ONE `eth_simulateV1` (one block, one call, validation off, 100M gas) when the `eth_call` runs out of gas; that node does not cap the simulation, and speeds 8 to 32 render (19.8M to 77.6M gas). This landed in bleeps e3eda6ac (commits 9b546bc0 and b8fb7eca) and is recorded in `docs/adr/0002-melobleeps-tokenuri-gas.md`, "Addendum (2026-11-29): EIP-8037, and the eth_simulateV1 fallback".

The fallback is a workaround for a client bug, so once the node is fixed it should be re-judged.

## How to tell whether the node is still capped

The gas-left probe from ethereum/go-ethereum#35838 (code `GAS PUSH0 MSTORE PUSH1 0x20 PUSH0 RETURN` injected by a state override, 50M gas asked):

```sh
curl -s -H 'content-type: application/json' https://sepolia.etherplay.io -d '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"0x000000000000000000000000000000000000fe0f","gas":"0x2faf080"},"latest",{"0x000000000000000000000000000000000000fe0f":{"code":"0x5a5f5260205ff3"}}]}'
```

- `...ffc566` (16,762,214, that is 2^24 minus 15,002): still capped (the answer on 2026-12-01).
- `...2fa9e76` (49,978,998, that is 50M minus 21,002) or close to it: the cap is gone.

Also check `web3_clientVersion` for a reth release that contains #28583 (or a different client).

## What

Once the probe shows the cap gone on the node the demo uses (confirm which RPC the demo build uses in its Vercel env):

1. Verify a speed-32 preview of the costliest melody renders through plain `eth_call` (no fallback taken), for example by calling `MeloBleepsTokenURI.tokenURI` with 100M gas, or in the editor on demo.bleeps.art with the fallback temporarily logged.
2. Decide, with the human: keep the `eth_simulateV1` fallback (it still helps against any node with the same bug or a low `--rpc.gascap`) or drop it (less code, one path). Either way, append the outcome to ADR 0002's addendum.
3. If dropped: remove the fallback and `isSimulateUnsupported` from `preview.ts`, and their unit tests from `web/test/routes/editor/preview.test.ts`; the "Lower the speed" hint stays for nodes whose `eth_call` allowance is too low.

## Acceptance

- The probe result and the node's client version, dated, are recorded here or in the ADR.
- A speed-32 render over plain `eth_call` on the demo's node is shown to succeed.
- The keep-or-drop decision is recorded in ADR 0002; if dropped, `pnpm check` and `pnpm test` in `web` are green.

## Related (not part of this task)

F24's remainder, from the same QA baseline: the e2e's stalling wallet, like a real extension, still forwards `eth_chainId` to the node, so while a heavy editor render holds the single-threaded dev node, a concurrent connect can time out. That is why the editor render e2e keeps its own Playwright project, run after the others (2d1358c3). The human judged it fine as is (2026-12-01); revisit only if that project's isolation becomes a cost.
