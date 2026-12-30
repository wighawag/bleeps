# The melodies' indexer

The list of melodies (`/melodies`, and the owner's in `/me`) comes from an indexer of our own: [etherfold](https://github.com/wighawag/etherfold) run as a server (`etherfold run`). It follows MeloBleeps' events, folds them into a row per melody in SQLite, and answers GraphQL. Nothing of it runs in the browser. It replaces the subgraph (`subgraph/`), which stays as the fallback until it is removed.

- `web/src/lib/melodies/indexer/`: the processor, what a melody's row is made of.
- `web/src/lib/melodies/index/etherfold.ts`: the app's side, asking the server.
- `source.mjs`: what is indexed, a deployment's MeloBleeps and the events the processor handles.
- `build.mjs`: the processor's bundle and the source, into `.generated/<deployment>/`.
- `serve.mjs`: the dev stack's server.
- `compare.mjs`: every melody compared with the subgraph's, for the move.

## Which source an app uses

`PUBLIC_MELODY_INDEXER_URL`, the server's GraphQL URL. Where it is empty, `PUBLIC_SUBGRAPH_URL`, the subgraph's. Where both are, melodies cannot be listed and the rest of the app works. They are read at build time; the demo's is in `web/.env.demo`. A build without MeloBleeps (mainnet) asks neither.

## On a dev chain

`pnpm start` runs it in its "melody indexer" pane (`pnpm melody-indexer:dev`), on `PORT_MELODY_INDEXER` (`dev/ports.env`), following the node on `PORT_NODE`. Its state is in memory: a restarted node is a new chain, and it starts again from there once the contracts are deployed. An edit to the processor is taken up when you restart the pane. No container is needed.

## On a server

```bash
pnpm melody-indexer:build demo      # web/melody-indexer/.generated/demo/
```

[etherplay-boxes](https://github.com/wighawag/etherplay-boxes) serves the demo's as its app `bleeps-demo`, at `https://etherfold.etherplay.io/bleeps-demo/graphql`; its README says how these files get there (`scripts/import-app.sh`). A change to the processor, or a redeployed MeloBleeps, is a new generation there: it is built beside the live one, which answers until the new one has caught up.

## Going live, and the way back

1. **The box.** Merge etherplay-boxes' `bleeps-demo` app and converge `etherplay-01`. Wait until `https://etherfold.etherplay.io/bleeps-demo/status` has `lastToBlock` at `latestBlock`: before that it answers with the melodies it has reached, so an empty or a short list. Back: remove the app and converge; no other app is affected. Once the site uses it (step 3), undo step 3 first.
2. **Compare**, live against live; it must say 0 differences:

   ```bash
   pnpm --filter ./web melody-indexer:compare https://etherfold.etherplay.io/bleeps-demo/graphql https://subgraphs.etherplay.io/sepolia/subgraphs/name/bleeps-sepolia
   ```

3. **The site.** Vercel publishes both sites, `main` at bleeps.art and `demo` at demo.bleeps.art. The variable is committed in `web/.env.demo`, which only a `demo` build reads, so nothing is set in Vercel (a value there would win); `PUBLIC_SUBGRAPH_URL`, which the demo's build gets from its host, stays. Merge into `main`: bleeps.art is built again and behaves as before, having no melodies. Then bring `demo` to `main`. Back: empty the variable in `web/.env.demo` and bring `demo` to that commit, and the list comes from the subgraph.
4. **Another day, the subgraph removed**, once the list has been on the indexer for a while. In one change:
   - `subgraph/`, its line in `pnpm-workspace.yaml`, and the overrides graph-cli's dependencies needed there;
   - the root scripts `externals`, `externals:down` and `subgraph:*`, and `externals.sh down` in `stop`;
   - `dev/docker-compose-subgraph.yml`, `dev/externals.sh`, `dev/compose.sh`, and `PORT_GRAPH_*`, `PORT_IPFS` and `PORT_POSTGRES` in `dev/ports.env`;
   - the root `.env`'s subgraph block and the root `.env.demo` (not `web/.env.demo`, which names the indexer);
   - `PUBLIC_SUBGRAPH_URL` (`web/.env`, `web/.env.localhost`, the comment of `web/.env.demo`, `index.env.ts`, `index.ts`), and the variable in Vercel's settings; `web/src/lib/melodies/index/subgraph.ts`, its test and the fallback's in `choice.test.ts`; `compare.mjs` and its script;
   - `web/test/dev-services.test.ts`: its `the subgraph` and `the externals` blocks;
   - the README's container runtime, `externals` and subgraph sections, and the entries of `.offshoot-divergences` that name them;
   - then the hosted subgraph itself, which old builds of the demo still ask.
