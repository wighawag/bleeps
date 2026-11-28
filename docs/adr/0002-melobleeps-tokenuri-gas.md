# 2. EIP-7825, the on-chain renderers, and the dev seeding

Date: 2026-08-01

Status: accepted

Supersedes an earlier draft of this ADR that claimed MeloBleeps' metadata was unreadable. That was wrong, see "What this is not" below.

## Context

Bleeps renders its own audio on chain: `tokenURI` returns a `data:application/json,` document whose `animation_url` is a base64 WAV synthesised in Solidity. MeloBleeps does the same for a 32-step melody, which is a great deal more sound to generate.

Moving to hardhat 3 changed which EVM the tests run against. Hardhat 2's predated EIP-7825, which caps a single TRANSACTION at 2^24 = 16,777,216 gas and is consensus on mainnet and Sepolia. Measured:

| call | gas |
| --- | --- |
| `Bleeps.tokenURI` | 7,531,857 |
| `MeloBleeps.tokenURI` | 34,162,981, for a 62,724-character URI |
| `Bleeps.multiMint` of all 576 to one address | 17,390,329 |
| EIP-7825 per-transaction cap | 16,777,216 |
| geth's default `--rpc.gascap` for `eth_call` | 50,000,000 |

The cap is a limit on transactions. `eth_call` is not bound by it: its gas allowance is node policy, and 34M sits comfortably inside a normal node's. EDR applies a single limit to both, configurable as `transactionGasCap`.

## Decision

**The dev seeding is batched.** `Bleeps.multiMint` of all 576 needs 17,390,329 gas, which is 3.5% over the cap, so the single call the old `003_dev` made now fails and took the whole dev deploy down with it. Seeding mints in batches of 48. (The current seeding buys through the sale instead, see ADR 0001, but the reserved instruments are still minted in bulk and the same limit applies.)

**Nothing is changed about the renderers.** Both are deployed, Bleeps on mainnet and MeloBleeps on Sepolia, and `pnpm verify:bytecode` holds them to the deployed code.

**The rendering test runs against a raised RPC gas cap**, `transactionGasCap: 50_000_000n`, which models geth's default rather than pretending the chain is old. The default connection stays faithful to consensus, so transaction-level limits are real in every other test. The test asserts the WAV output is well formed and pins the cost between the two bounds that matter: above the per-transaction cap, below a normal node's eth_call allowance. If either stops holding, that is worth being told about.

## Consequences

MeloBleeps metadata is readable by anything that reads it the normal way, over `eth_call`. Wallets, marketplaces and the web app are all fine.

What is not possible is calling `tokenURI` from inside a transaction, so no other contract can consume Bleeps or MeloBleeps metadata on chain. For a renderer this is a mild constraint rather than a defect; it is recorded so nobody designs on-chain composability around it.

An `eth_call` at 34M gas is not free of risk: providers set their own allowance and some tiers are lower than geth's default. If a provider ever refuses it, the answer is to change provider or render client-side from the `data1`/`data2`/`speed` already in the events, not to redeploy.

## Addendum (2026-11-28): the cost grows with the speed

The 34M above is one melody at speed 16. The render's cost is roughly proportional to the speed (the length of the audio) and depends on the notes, so "34M" is not a bound. Measured on EDR with the cap lifted, `MeloBleepsTokenURI.tokenURI`:

| melody | speed 8 | 12 | 16 | 20 | 24 | 32 |
| --- | --- | --- | --- | --- | --- | --- |
| the editor's starter tune (Old MacDonald) | 16.8M | 25.0M | 33.1M | 41.2M | 49.3M | 65.6M |
| the costliest the editor can make (every step loud on instrument 7, top note) | | | 45.9M | | | about 92M |

So past speed 16 a melody can need more than geth's default 50M, and then no standard node will render it, the dev node included (it models that default on purpose). This surfaced as F25 of the 2026-11 QA baseline: the editor opened on the starter tune at speed 24, estimated at 49.3M with the cap lifted, too close to the 50M allowance: on the dev node its first preview failed with "Transaction ran out of gas". (The table's figures are `eth_estimateGas` results; a call given exactly the allowance can still fail just under it.)

Decided (the user, 2026-11-28, option "a" of four): the editor opens at speed 16, and a render a node refuses for its gas tells the composer to lower the speed (`previewProblem` in `web/src/routes/editor/lib/preview.ts`). All six speeds stay offered; 24 and 32 render only on providers with a larger allowance. The dev node's cap is NOT raised, which would hide the production limit; nor are the speeds restricted to 16 or under. A client-side renderer remains the way to make every speed preview everywhere, and is a separate piece of work. Held by the contracts test "the editor's costliest melody at speed 16 renders within a node's allowance, and not at 32", the unit tests of `preview.ts` and `melody.ts`, and `web/e2e/tests/editor-preview.e2e.ts`.

The same applies to a MINTED melody's `tokenURI`: one minted at speed 24 or 32 may be unreadable on a standard node. The contract is frozen, so that is recorded rather than fixed.

A second consequence, also measured in that QA: EDR runs one call at a time, so while a render is in progress the dev node answers nothing else, `eth_chainId` included, for several seconds. A wallet that connects meanwhile can time out (the burner wallet through `@etherplay/connect`'s 5 s timeout: K4d-1, F24).

## What this is not

An earlier version of this ADR concluded that MeloBleeps "has metadata that most consumers cannot read" and that mainnet deployment "has to deal with this first", and the test suite carried a deliberately inverted assertion pinning the renderer as broken, plus a second connection on the `prague` hardfork to work around it.

That was a mistake, and specifically a mistake of taking a harness limitation for a property of the chain: EDR applies the transaction cap to `eth_call`, real nodes do not. The inverted test and the obsolete-hardfork connection have both been removed. The gas figures were right; the conclusion drawn from them was not.
