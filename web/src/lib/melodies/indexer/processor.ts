/**
 * THE MELODIES' INDEXER LOGIC: an etherfold `EntityProcessor` folding
 * MeloBleeps' events into one row per melody. It reproduces what the subgraph's
 * mapping keeps of a melody (`subgraph/src/melobleeps.ts`); its accounts, its
 * summaries and its auctions are left out, because the app reads none of them.
 *
 * It runs on a server (`etherfold run`), never in the tab: see
 * `web/melody-indexer/` for its build and the dev server, and
 * `#lib/melodies/index/etherfold.ts` for what asks it.
 *
 * There is no burn to handle: MeloBleeps has none and refuses a transfer to the
 * zero address (`NOT_TO_ZEROADDRESS`), so a melody once minted always has an
 * owner.
 */
import {
	declareEntities,
	type EntityProcessor,
} from '@etherfold/processor-entities';
import type {MELODY_EVENTS} from './events.js';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export const melodyEntities = declareEntities([
	{
		name: 'melody',
		/** The token id, as a decimal string. */
		id: 'id',
		fields: {
			/**
			 * The token id again, as a number: what a list is ordered by, since an
			 * id sorts as text ("10" before "9"). The contract numbers melodies as
			 * they are reserved, so this is the order of reservation, inside one
			 * block too, where timestamps are equal.
			 */
			tokenId: {storage: 'blob', type: 'u256'},
			/** Addresses are kept lower-case, as a filter compares them. */
			creator: 'text',
			owner: 'text',
			nameHash: 'text',
			melodyHash: 'text',
			name: 'text',
			data1: 'text',
			data2: 'text',
			speed: 'integer',
			/** The block's time, in seconds, null until it happens. */
			reserveTimestamp: 'integer',
			revealTimestamp: 'integer',
			mintTimestamp: 'integer',
		},
	},
]);

export const melodyProcessor: EntityProcessor<typeof MELODY_EVENTS> = {
	entities: melodyEntities,

	onMelodyReserved(state, event) {
		const {id, artist, nameHash, melodyHash} = event.args;
		state.set(
			'melody',
			{id: id.toString()},
			{
				tokenId: id,
				creator: artist.toLowerCase(),
				nameHash,
				melodyHash,
				reserveTimestamp: event.blockTimestamp,
			},
		);
	},

	async onMelodyRevealed(state, event) {
		const {id, name, data1, data2, speed} = event.args;
		await state.update(
			'melody',
			{id: id.toString()},
			{name, data1, data2, speed, revealTimestamp: event.blockTimestamp},
		);
	},

	async onTransfer(state, event) {
		const {from, to, tokenId} = event.args;
		await state.update(
			'melody',
			{id: tokenId.toString()},
			{
				owner: to.toLowerCase(),
				...(from === ZERO_ADDRESS ? {mintTimestamp: event.blockTimestamp} : {}),
			},
		);
	},
};
