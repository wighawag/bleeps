import {
	createOnchainState,
	type OnchainStateStore,
} from '#lib/onchain/state.js';
import {notFoundYetMs} from '#lib/account/not-found-yet.js';
import {createViewState, type ViewStateStore} from '#lib/view/index.js';
import {saleDeployment} from '#lib/sale/deployment.js';
import type {Component} from 'svelte';
import type {ConnectionFlowViews} from '#lib/core/connection/connection-flow-state.js';
import type {TypedDeployments} from '#lib/deployments-store.js';
import type {CoreServices} from './core.js';

/**
 * THIS APP'S HALF OF THE CONTEXT. The part a fork replaces.
 *
 * `./core.ts` composes everything that is true of any app built on the
 * jolly-roger template: the connection, the executors, balances, transaction
 * observation, navigation and overlays. This file is Bleeps, and it is the only
 * one of the two that diverges from upstream on purpose.
 *
 * WHY THE SPLIT EXISTS, which is not tidiness. `core.ts` is merged down from
 * jolly-roger forever, so it wants to differ as little as possible; this file is
 * REPLACED, so it wants to be separable. Keeping both in one function meant
 * every merge had to tell the two apart line by line inside an 800-line
 * composition, which is exactly where the recorded conflicts landed.
 *
 * CORE BUILDS THIS, not the other way round, and the order is the reason.
 * `core.ts` calls the factory partway through its own construction, because the
 * app needs the connection and accountData, and core's refresh wiring and RPC
 * health then need the app's chain reads. Two passes in one direction, rather
 * than a cycle. See the injection point in `core.ts`.
 *
 * REACHED THROUGH THE `#app-specific` IMPORT, never by path (see the `imports` of web/package.json).
 * The framework imports `#app-specific`, so an app whose half lives elsewhere (a
 * game keeps it beside its own code) points the alias there and no framework
 * file is edited. What the alias must provide is what this module exports:
 * `createAppContext`, `AppMembers`, `operationScope`, `MAIN_PAGE`,
 * `APP_OVERLAYS` and `CONNECTION_FLOW_VIEWS`. Beside it, `#app-specific/e2e`
 * names the module the e2e suites read this app's pages from
 * (`web/e2e/routes.ts` here).
 *
 * IT MAY ALSO EXPORT `TOASTS`, where the toasts go and which operations raise
 * one (`./toasts.ts`): the bottom right, and all of them, when absent, as here;
 * and, for a build that gives its players an account (`PUBLIC_AUTO_ACCOUNT`),
 * `AUTO_ACCOUNT` (`./auto-account.ts`) and `DEVICE_LINK` (`./device-link.ts`).
 */
export function createAppContext(core: CoreServices): AppMembers {
	const {publicClient, deployments, accountData, chainFetchGate} = core;

	// Bleeps derives nothing chain-specific yet: the onchain read takes its
	// polling defaults. Kept as a named value rather than inlined so the app has
	// one place to grow its own configuration, the way `config.ts` grows core's.
	const config = {};

	const onchainState = createOnchainState({
		publicClient,
		deployments: deployments.get(),
		config,
		fetchGate: chainFetchGate,
	});

	const viewState = createViewState({
		onchainState,
		operations: accountData.watchField('operations'),
		// A sale contract is only deployed where a sale can still happen (dev
		// chains, and mainnet's spent one). Its presence is half of what decides
		// whether the app runs in mint or browse mode; the other half is whether
		// anything is left to buy. See lib/sale/mode.ts.
		saleDeployed: !!saleDeployment(deployments.get()),
		notFoundYetMs: notFoundYetMs(deployments.get().chain),
	});

	// `config` is not returned: it is this half's own construction detail, and
	// core neither uses it nor puts it in the context.
	return {onchainState, viewState};
}

/**
 * THE APP'S MAIN PAGE, named once for the inherited chrome that links to it:
 * the navbar's link (`name`) and the home page's button (`homeLink`), both to
 * `route`. Here it is the Bleeps page (this app's navbar and home page are
 * its own, and name it themselves). A descendant renames or moves its main
 * page HERE, in its own `#app-specific` module, and edits no shared file. The
 * e2e suites name the same page in `MAIN_PAGE` of the module
 * `#app-specific/e2e` names (`web/e2e/routes.ts` here); a descendant sets both.
 */
export const MAIN_PAGE = {
	name: 'Bleeps',
	route: '/bleeps/',
	homeLink: 'Bleeps',
} as const;

/**
 * THE APP'S OWN APP-WIDE COMPONENTS, mounted once for the whole session by
 * `./AcrossPages.svelte`, before its modals (so below them): a theme, a page
 * tag, a development panel, a trace started under `?debug`. Each takes no
 * props and reads what it needs from the app context. A descendant lists its
 * own HERE, in its own `#app-specific` module, and edits no shared file.
 * Bleeps has none.
 */
export const APP_OVERLAYS: Component[] = [];

/**
 * THE APP'S OWN VIEWS FOR THE CONNECTION FLOW, by modal: handed to the flow of
 * the app's connection by `./AcrossPages.svelte` (`views`, whose contract is
 * the prop's comment in `#lib/core/connection/ConnectionFlow.svelte`). A modal
 * with no view is core's; a second connection's flow (a payment rail) is
 * always core's. Bleeps has none, so every modal is core's.
 */
export const CONNECTION_FLOW_VIEWS: ConnectionFlowViews = {};

/**
 * What this app adds to the app context. `Context` (see `./types.ts`) is the
 * framework's members plus these, read through `#app-specific`, so the framework
 * names no type of this app's.
 *
 * Core reads `onchainState` for refreshes and RPC health, and states what it
 * needs of it as `AppContext`; a store that falls short is a compile error
 * where `./index.ts` hands this factory to core.
 */
export type AppMembers = {
	onchainState: OnchainStateStore;
	viewState: ViewStateStore;
};

/**
 * The address that scopes local operation data: which of this app's contracts
 * a browser's operation records belong to.
 *
 * A FUNCTION OF THE TYPED DEPLOYMENTS, not a contract name, so naming a
 * contract the deployment does not have is a compile error here, in the app,
 * rather than a lookup in the framework that answers `undefined`.
 *
 * The contract should be one whose address is stable for the deployment's
 * lifetime (e.g. the main proxy), not its implementation, which changes on
 * every hot contract replacement.
 */
export function operationScope(deployments: TypedDeployments): `0x${string}` {
	return deployments.contracts.Bleeps.address;
}
