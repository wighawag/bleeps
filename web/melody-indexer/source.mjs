/**
 * What the melody indexer indexes, as etherfold's `INDEXING_SOURCE`: one
 * deployment's MeloBleeps, from its deployment block, and of its ABI only the
 * events the processor has a handler for. The source is part of the indexed
 * stream's identity, so it is made in this one place.
 *
 * @param {object} deployment
 * @param {{chainId: string | number, genesisHash?: string}} deployment.chain the deployment folder's `.chain`
 * @param {{address: string, abi: readonly any[], receipt?: {blockNumber?: string | number}}} deployment.contract its `MeloBleeps.json`
 * @param {object} processor
 */
export function melodySource({chain, contract}, processor) {
	const startBlock = contract.receipt?.blockNumber;
	return {
		chainId: String(chain.chainId),
		...(chain.genesisHash ? {genesisHash: chain.genesisHash} : {}),
		contracts: [
			{
				abi: contract.abi.filter(
					(entry) =>
						entry.type === 'event' &&
						typeof (/** @type {any} */ (processor)[`on${entry.name}`]) ===
							'function',
				),
				address: contract.address,
				...(startBlock === undefined ? {} : {startBlock: Number(startBlock)}),
			},
		],
	};
}
