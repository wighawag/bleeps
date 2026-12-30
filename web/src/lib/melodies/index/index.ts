import {PUBLIC_MELODY_INDEXER_URL, PUBLIC_SUBGRAPH_URL} from '#lib/kit/env.js';
import {HAS_MELODIES} from '#lib/navigation.js';
import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
import {createEtherfoldMelodyIndex} from './etherfold';
import {createSubgraphMelodyIndex} from './subgraph';
import type {MelodyIndex} from './types';

export * from './types';

/**
 * The melody index the app uses, named by the environment:
 * `PUBLIC_MELODY_INDEXER_URL`, our own indexer (etherfold), and where that is
 * empty `PUBLIC_SUBGRAPH_URL`, the subgraph it replaces. The choice is the
 * build's, not made at run time: a configured indexer that does not answer is
 * reported as an error, never covered by the other.
 *
 * Returns undefined when neither is configured, so the app degrades to
 * "melodies cannot be listed" rather than failing to start: everything else,
 * including composing and minting, works without an indexer.
 *
 * Also undefined where the build has no MeloBleeps at all (mainnet): there is
 * nothing for an indexer to have indexed, so nothing asks one.
 *
 * The endpoint goes through `resolveURLForThisPage`, so `//:8000/...` means
 * "port 8000 on the host this page came from", as the node urls already do: a
 * dev stack opened from another machine reaches its own indexer rather than
 * the visitor's loopback. During prerender there is no page, so that notation
 * resolves to undefined here and the browser resolves it on the first render.
 */
export function createMelodyIndex(): MelodyIndex | undefined {
	if (!HAS_MELODIES) {
		return undefined;
	}
	if (PUBLIC_MELODY_INDEXER_URL) {
		const url = resolveURLForThisPage(PUBLIC_MELODY_INDEXER_URL);
		return url ? createEtherfoldMelodyIndex(url) : undefined;
	}
	const url = resolveURLForThisPage(PUBLIC_SUBGRAPH_URL);
	return url ? createSubgraphMelodyIndex(url) : undefined;
}
