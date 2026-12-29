import {
	decodeMelodyFromChainData,
	DEFAULT_SPEED,
} from '#lib/melodies/melody.js';
import type {IndexedMelody, MelodyIndex, MelodyQuery} from './types';

/**
 * A `MelodyIndex` backed by our own indexer: an etherfold server
 * (`etherfold run`) folding `#lib/melodies/indexer/processor.js`, asked over its
 * GraphQL, whose schema is that processor's entity.
 *
 * It shares nothing with `./subgraph.ts`, so that one can be deleted without
 * touching this file.
 */

/** A row of the processor's `melody` entity, as far as the list reads it. */
type MelodyRow = {
	id: string;
	name: string | null;
	owner: string | null;
	creator: string;
	data1: string | null;
	data2: string | null;
	speed: number | null;
	/** Seconds; the last two are null until it happens. */
	reserveTimestamp: number;
	revealTimestamp: number | null;
	mintTimestamp: number | null;
};

/**
 * Most recent first: by token id, which is the order of reservation (see the
 * processor's `tokenId`).
 */
const MELODIES = `query Melodies($first: Int!, $where: MelodyWhere) {
	melody(first: $first, where: $where, orderBy: {field: tokenId, direction: desc}) {
		id
		name
		owner
		creator
		data1
		data2
		speed
		reserveTimestamp
		revealTimestamp
		mintTimestamp
	}
}`;

function toIndexedMelody(row: MelodyRow): IndexedMelody {
	return {
		id: row.id,
		creator: row.creator as `0x${string}`,
		owner: row.owner ? (row.owner as `0x${string}`) : undefined,
		minted: row.mintTimestamp !== null,
		revealed: row.revealTimestamp !== null,
		reservedAt: row.reserveTimestamp * 1000,
		// an unrevealed melody is a pair of hashes: there is nothing to decode
		melody:
			row.data1 && row.data2
				? decodeMelodyFromChainData({
						name: row.name ?? '',
						speed: row.speed ?? DEFAULT_SPEED,
						data1: row.data1,
						data2: row.data2,
					})
				: undefined,
	};
}

export function createEtherfoldMelodyIndex(endpoint: string): MelodyIndex {
	return {
		async list(query: MelodyQuery): Promise<IndexedMelody[]> {
			// the indexer keeps addresses lower-case
			const where = {
				...(query.owner ? {owner: {eq: query.owner.toLowerCase()}} : {}),
				...(query.creator ? {creator: {eq: query.creator.toLowerCase()}} : {}),
			};

			const response = await fetch(endpoint, {
				method: 'POST',
				headers: {'content-type': 'application/json'},
				body: JSON.stringify({
					query: MELODIES,
					variables: {first: query.first ?? 50, where},
				}),
			});

			if (!response.ok) {
				throw new Error(
					`the indexer answered ${response.status} ${response.statusText}`,
				);
			}

			const body = await response.json();
			if (body.errors?.length) {
				throw new Error(
					body.errors[0]?.message ?? 'the indexer returned errors',
				);
			}

			const rows: MelodyRow[] = body.data?.melody ?? [];
			return rows.map(toIndexedMelody);
		},
	};
}
