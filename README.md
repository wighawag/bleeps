# Bleeps and Bleeps DAO

![Bleeps and Bleeps DAO](./web/static/logo-dao.png)

[bleeps.art](https://bleeps.art)

## What are Bleeps ?

The very first sounds of the EVM

Bleeps use the same pioneer concept introduced in Mandalas.eth, where the metadata is fully generated from the contract, zero externalities, no backend, no ipfs, nor any client code required. While mandalas generated bitmaps, Bleeps generate sounds!

## How to get a Bleep ?

Bleeps are initially mintable through a prelimary sale at 0.1 ETH each Bleep. 75% of the proceeds go to the Bleeps DAO. There is a hard-coded max supply of 1024 sounds but only 576 sounds are currently available made of 9 instrument each composed of 64 notes (frequencies). 128 of them are currently reserved by the Bleeps' creator (wighawag) and might be distributed differently. The rest of the Bleeps (448) do not yet exist but can potentially be created later at the discretion of the DAO.

## What are the benefits of owning a Bleep ?

Owning a Bleep transforms a mere user into a Bleeper. Bleepers are given vote in the Bleeps DAO and earn a passive revenue from Melodies created from Bleeps they own. They also get to vote on proposal about the DAO treasury which they manage. One Bleep, One Vote.

## Wait... Melodies ?

Melodies are the next steps for Bleeps. A Melody is a sequence of 32 Bleeps fine-tuned by their creator to output the most awesome tracks. Melodies are put on auction as they are minted, and the revenue from the auction is split between the Creator (90%), the Bleepers (5%) and the DAO (5%). You can test a demo version here.

## What about the Bleeps DAO ?

Like Nouns DAO, Bleeps DAO utilizes a fork of Compound Governance and its main governing body. The Bleep DAO treasury receives a share (5%) of the ETH proceeds from Melodies auctions. Each Bleep is an irrevocable member of the Bleep DAO and entitled to one vote in all governance matters. The DAO has full power over the future of Bleeps, new instruments (up to 16), evolution of Melodies and economic models.

![Bleeps Ecosystem](./web/static/images/bleeps/Core_2.svg)

## App Setup

### requirements :

This app requires [node.js](https://nodejs.org/) (v24 or later)

#### pnpm

This repo use `pnpm` for package management : https://pnpm.js.org

```bash
corepack enable
```

That makes `pnpm` the version `package.json` pins (`packageManager`, pnpm 11; corepack ships with Node 24).

`pnpm` is used because it has the best mono-repo support which this project relies on.
You might be able to switch to `yarn` but will most likely have to configure it to fix hoisting issues.
If you decide to use `yarn` you ll have to remove the script "preinstall" that by default force the use of `pnpm`

#### a container runtime with compose (docker or podman)

Only needed to run the [subgraph](https://thegraph.com) locally, which `pnpm start` no longer does: the melodies are listed by [our own indexer](web/melody-indexer/README.md). A compose runtime sets up the external services (a subgraph node and the ipfs node and postgres it needs), defined in `dev/docker-compose-subgraph.yml`.

The scripts call `dev/compose.sh`, which picks the runtime for you:

1. `$COMPOSE` if set, used verbatim (e.g. `COMPOSE="podman compose"`, `COMPOSE=podman-compose`).
2. otherwise `docker compose` if `docker` is installed.
3. otherwise `podman compose` if `podman` is installed. Podman needs a compose provider on PATH (the `docker-compose` binary, or `podman-compose`); it runs it against the rootless podman socket, so no Docker daemon is required.

If you prefer (or do not have access to a container runtime) you can run the services independently.

### install dependencies :

```bash
pnpm i
```

Installing also generates `web/src/lib/deployments.ts` (`scripts/ensure-deployments.mjs`), so the web app type-checks before anything is deployed locally.

`pnpm verify` is what a green tree means (the web app's type check and unit tests, the contracts' types and tests). In a fresh clone, run `pnpm exec offshoot tree fetch-stems` once before it: one of its tests compares this repository with the template it grows from ([jolly-roger](https://github.com/wighawag/jolly-roger)), and fails until that has been fetched. [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md) says how this repository takes an update from the template, and [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) what it inherits.

## Development

The following command will start everything up.

```bash
pnpm start
```

This opens a [Zellij](https://zellij.dev/) session (`dev/zellij.kdl`), each process in a pane of its own:

1. web: the web app's dev server, with hot module replacement, at <http://localhost:5173>, and the type checker.
2. common lib: watching for changes and recompiling to js.
3. booking service: the sale's booking service (`wrangler dev`).
4. contracts: a local node behind purgatory, the faucet, and the contracts compiled, deployed and built again on every change.
5. melody indexer: the server that lists the melodies ([`web/melody-indexer`](web/melody-indexer/README.md)), started again when their contract or the chain changes.

`pnpm stop` closes the session and brings down the containers of `pnpm externals`, if there are any. [`dev/README.md`](dev/README.md) says more about the dev stack this repo inherits from its template: the ports and how to move them, running several checkouts side by side with `pnpm localup start`, and what to do when a browser wallet signs with a stale nonce after the local chain restarted.

To list the melodies from the subgraph instead, as the app can still be told to, run the external services (ipfs, postgres and the graph node) and the subgraph, each in its own terminal, with `PUBLIC_MELODY_INDEXER_URL=` in `web/.env.localhost.local`:

```bash
pnpm externals
pnpm subgraph:deploy:local:watch
```

The external services do not outlive the shell that runs them: `pnpm externals` (`dev/externals.sh up`) brings its containers and their volumes down when it ends, whether by Ctrl-C, by its zellij pane being closed, or by `pnpm stop`. A graph-node left behind would otherwise keep polling whatever chain is next on the node's port (`PORT_NODE`, 8546). If containers were left over anyway (the shell was killed with SIGKILL, or the machine rebooted), `pnpm externals:down` or `pnpm stop` removes them. The compose project is named after the package (`name` in package.json), or under localup after the checkout's session (`DEV_SESSION`), so two checkouts never share containers; `COMPOSE_PROJECT_NAME` overrides both. Earlier versions used compose's default, `dev`, so containers left from those (named `dev-graph-node-1` and so on) are removed once with `COMPOSE_PROJECT_NAME=dev pnpm externals:down`, after checking that no other repo's indexer runs under that name.

The sale's booking service (the "booking service" pane, `wrangler dev` on `PORT_BOOKING`, through `booking-service/wrangler-dev.cjs`) keeps its Durable Objects in `booking-service/.wrangler/state`, or, under localup, in the start's state directory under the sale's address (`$STATE_DIR/booking/<sale address>/`): a persistent start keeps the bookings, a redeployed sale and a fresh start begin with none.

Each pane's script can also be run by hand, from another terminal.

## full list of commands

Here is the list of npm scripts you can execute:

`pnpm prepare`

As a standard lifecycle npm script, it is executed automatically upon install. It generate various config file for you, including vscode files.
<br/><br/>

`pnpm common:dev`

This will compile the common-library and watch for changes.
<br/><br/>

`pnpm common:build`

This will compile the common library and terminate
<br/><br/>

`pnpm contracts:deploy:watch [<network>]`

This will deploy the contract on localhost and watch for changes and redeploy when so (`pnpm contracts:compile:watch` recompiles).
<br/><br/>

`pnpm contracts:deploy [<network>]`

This will deploy the contract on the network specified.

If network is a live network, a mnemonic and url will be required. the following env need to be set:

- `MNEMONIC_<network name>`
- `ETH_NODE_URI_<network name>`
  <br/><br/>

`pnpm melody-indexer:dev`

This runs the server that lists the melodies of the local chain, on `PORT_MELODY_INDEXER`.
<br/><br/>

`pnpm melody-indexer:build <network>`

This builds what a server needs to list the melodies of the network specified ([`web/melody-indexer`](web/melody-indexer/README.md) says how it goes live).
<br/><br/>

`pnpm subgraph:deploy:local:watch`

This will setup and deploy the subgraph on localhost and watch for changes.
<br/><br/>

`pnpm subgraph:deploy [<network>]`

This will deploy subgraph on the network specified. If network is a live network, the following env beed to be set:

- `SUBGRAPH_DEPLOY_KEY`, the key that lets you deploy the subgraph (see "Deploying to a network" below)
  <br/><br/>

`pnpm web:dev [<network>]`

This will spawn a vite dev server for the webapp, connected to the specified network
<br/><br/>

`pnpm web:build [<network>]` or `pnpm build [<network>]`

This will build a static version of the web app for the specified network.

If no network are specified it will fetch from the env variable `NETWORK_NAME`. If no such env variable is set, it will try to fetch the git's branch name.
<br/><br/>

`pnpm web:serve`

This will serve the static file as if on an ipfs gateway.
<br/><br/>

`pnpm stop`

This kills the zellij session of `pnpm start` and brings the container services down (`pnpm externals:down`). It waits for the containers to be gone. It always succeeds: nothing running and no container runtime installed are fine, and an error removing the containers (a stopped Docker daemon, say) is printed but does not fail it.
<br/><br/>

`pnpm externals`
This spawn container services (via `dev/externals.sh` and `dev/compose.sh`, docker or podman): an IPFS node, postgres and a subgraph node. It wipes them first and brings them down when it exits. It runs through the `subgraph` package's ldenv, so graph-node, ipfs and postgres take their ports from `dev/ports.env` (`PORT_GRAPH_HTTP` 8000, `PORT_GRAPH_ADMIN` 8020, `PORT_GRAPH_INDEX_NODE` 8030, `PORT_GRAPH_METRICS` 8040, `PORT_IPFS` 5001, `PORT_POSTGRES` 5432), or from localup's allocation; under localup it still wipes them at each start, a persistent chain included (graph-node indexes it again from block 0).
<br/><br/>

`pnpm externals:down`
This stops and removes the container services and their volumes, first stopping a running `pnpm externals` and waiting for it.
<br/><br/>

`pnpm start`
It will spawn everything needed to get started: a web server, the melodies' indexer, and watch/build the common library, the web app and the contracts.
<br/><br/>

## where env variables come from

Each package that runs ldenv (`contracts`, `web`, `subgraph`, `booking-service`) loads its own `.env` files with [ldenv](https://github.com/wighawag/ldenv) (0.10) and declares the root as its base (`LDENV_BASE_FOLDER=..`), so the root's `.env` files fill in what the package does not set, kind by kind: root `.env` < package `.env` < the package's `LDENV_EXTRA_FILES` (`dev/ports.env`, then `.localup/env`) < root `.env.local` < package `.env.local` < root `.env.<mode>` < package `.env.<mode>` (then the `.local` of each mode) < your shell. The root `.env` holds the shared defaults (the subgraph's `SUBGRAPH_NAME`, `GRAPH_*`, `IPFS_URL`, written from the ports of `dev/ports.env`); put your own values in the root `.env.local` or `.env.<mode>.local`. The root's scripts only forward, with `ldrun` (the same command line as ldenv, loading no file), so a command gives the same values from the root as inside its package.

## Deploying to a network

A network is a mode: `<network>` below names the contracts' deployment folder (`contracts/deployments/<network>`) and the `.env.<network>` files ldenv loads (see "where env variables come from" above). `demo` is the Sepolia deployment. Secrets go in `.env.local` or `.env.<network>.local` files, which git ignores.

- **The contracts**: `pnpm contracts:deploy <network>`, with `ETH_NODE_URI_<network>` and `MNEMONIC_<network>` set (`contracts/.env` says where), then `pnpm contracts:verify <network>` to verify them on an explorer (`contracts/.env` names the Etherscan key).
- **The melodies' indexer**: `pnpm melody-indexer:build <network>`, then a server ([`web/melody-indexer`](web/melody-indexer/README.md)), named to the web app by `PUBLIC_MELODY_INDEXER_URL`.
- **The subgraph**, the fallback: `pnpm subgraph:deploy <network>`, with `SUBGRAPH_DEPLOY_KEY` set, and `SUBGRAPH_NAME`, `GRAPH_DEPLOY_ENDPOINT` and `IPFS_URL` naming the graph node to deploy to (the root `.env.demo` has them for `demo`). It refuses to run on uncommitted changes, since it labels the version with the commit.
- **The booking service**: `pnpm booking-service:deploy <network>` (a Cloudflare worker, deployed with wrangler).
- **The web app**: `pnpm build <network>` builds the common library, exports the contracts' deployment and builds the static site into `web/build`; `pnpm serve` serves it locally. `vercel.json` makes Vercel do the same (`pnpm install`, `pnpm build`, `web/build`).

Before a deployment of your own, check [web/src/web-config.json](web/src/web-config.json) (the app's name and description) and `web/static/preview.png`, the image used for Open Graph metadata.
