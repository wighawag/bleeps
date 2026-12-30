/**
 * The MeloBleeps events the melody processor folds, as a type for its handlers.
 *
 * Written here rather than taken from `#lib/deployments.js`, because a mainnet
 * build's deployments have no MeloBleeps and the processor must type-check in
 * every build. What is INDEXED is the deployment's own ABI
 * (`web/melody-indexer/source.mjs`); a test holds the two equal.
 */
export const MELODY_EVENTS = [
	{
		type: 'event',
		name: 'MelodyReserved',
		inputs: [
			{indexed: true, name: 'artist', type: 'address'},
			{indexed: false, name: 'id', type: 'uint256'},
			{indexed: false, name: 'nameHash', type: 'bytes32'},
			{indexed: false, name: 'melodyHash', type: 'bytes32'},
		],
	},
	{
		type: 'event',
		name: 'MelodyRevealed',
		inputs: [
			{indexed: true, name: 'artist', type: 'address'},
			{indexed: true, name: 'id', type: 'uint256'},
			{indexed: false, name: 'name', type: 'string'},
			{indexed: false, name: 'data1', type: 'bytes32'},
			{indexed: false, name: 'data2', type: 'bytes32'},
			{indexed: false, name: 'speed', type: 'uint8'},
		],
	},
	{
		type: 'event',
		name: 'Transfer',
		inputs: [
			{indexed: true, name: 'from', type: 'address'},
			{indexed: true, name: 'to', type: 'address'},
			{indexed: true, name: 'tokenId', type: 'uint256'},
		],
	},
] as const;
