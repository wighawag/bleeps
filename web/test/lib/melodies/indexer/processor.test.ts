// No `.svelte.` infix, so this runs in the `server` project: node, no DOM.
// The chain is hardhat's, in this process, deployed by the repo's own scripts.
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
	encodeAbiParameters,
	encodeEventTopics,
	encodeFunctionData,
	keccak256,
	toHex,
} from 'viem';
import {executorToFetch} from '@etherfold/graphql';
import {deployInProcess} from 'bleeps-contracts/utils/in-process-chain.js';
import {
	indexInProcess,
	type IndexedInProcess,
} from 'bleeps-contracts/utils/indexer.js';
import {melodyProcessor} from '#lib/melodies/indexer/processor.js';
import {MELODY_EVENTS} from '#lib/melodies/indexer/events.js';
import {createEtherfoldMelodyIndex} from '#lib/melodies/index/etherfold.js';
import {emptyMelody, encodeMelodyToChainData} from '#lib/melodies/melody.js';
import {melodySource} from '../../../../melody-indexer/source.mjs';

/**
 * THE MELODIES' INDEXER held to the contract, and read as the app reads it:
 * MeloBleeps' own transactions, folded by the processor, listed by
 * `createEtherfoldMelodyIndex` over the GraphQL a server answers.
 */

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	vi.unstubAllGlobals();
	while (cleanups.length) await cleanups.pop()!();
});

/** The app's index, asking this indexer instead of a server. */
function listing(indexed: IndexedInProcess) {
	vi.stubGlobal('fetch', executorToFetch(indexed.execute));
	return createEtherfoldMelodyIndex('http://indexer.test/graphql');
}

function tune(note: number) {
	const melody = emptyMelody();
	melody.name = `tune ${note}`;
	melody.speed = 20;
	melody.slots[2] = {note, instrument: 4, volume: 6};
	return melody;
}

async function melodiesOnChain() {
	const chain = await deployInProcess();
	cleanups.push(chain.close);
	const contract = chain.env.get('MeloBleeps');
	const [artist, collector, minter] = chain.env
		.unnamedAccounts as `0x${string}`[];
	const execute = (
		account: `0x${string}`,
		functionName: string,
		args: readonly unknown[],
	) =>
		chain.env.execute(
			contract as never,
			{functionName, args, account} as never,
		);
	const request = (method: string, params: unknown[] = []) =>
		chain.provider.request({method, params} as never) as Promise<any>;

	const words = (note: number) => {
		const {data1, data2} = encodeMelodyToChainData(tune(note));
		return {name: tune(note).name, data1, data2, speed: 20};
	};
	const mint = (account: `0x${string}`, note: number) => {
		const {name, data1, data2, speed} = words(note);
		return execute(account, 'reserveAndMint', [
			name,
			speed,
			data1,
			data2,
			account,
		]);
	};
	const indexed = await indexInProcess({
		processor: melodyProcessor,
		provider: chain.provider as never,
		source: melodySource(
			{chain: {chainId: 31337}, contract: contract as never},
			melodyProcessor,
		) as never,
	});
	cleanups.push(() => indexed.close());
	return {
		...{chain, indexed, index: listing(indexed), artist, collector, minter},
		...{execute, request, words, mint},
		seconds: async () =>
			Number(
				(await request('eth_getBlockByNumber', ['latest', false])).timestamp,
			),
	};
}

describe("the melodies' indexer, on the contract", () => {
	it('lists a melody reserved, revealed and minted in one transaction', async () => {
		const {indexed, index, mint, artist, seconds} = await melodiesOnChain();
		expect(await index.list({})).toEqual([]);

		await mint(artist, 30);
		await indexed.indexToLatest();

		expect(await index.list({})).toEqual([
			{
				id: '1',
				creator: artist.toLowerCase(),
				owner: artist.toLowerCase(),
				minted: true,
				revealed: true,
				reservedAt: (await seconds()) * 1000,
				melody: tune(30),
			},
		]);
	}, 60_000);

	it('has no owner until the mint, then follows every transfer', async () => {
		const {chain, indexed, index, execute, words, ...accounts} =
			await melodiesOnChain();
		const {artist, collector, minter} = accounts;
		await execute(
			chain.env.namedAccounts.initialMeloBleepsMinterAdmin as `0x${string}`,
			'setMinter',
			[minter],
		);
		const {name, data1, data2, speed} = words(12);
		await execute(minter, 'reserveAndReveal', [
			artist,
			name,
			data1,
			data2,
			speed,
		]);
		await indexed.indexToLatest();
		let [melody] = await index.list({});
		expect(melody).toMatchObject({minted: false, revealed: true});
		expect(melody.owner).toBeUndefined();
		const {reservedAt} = melody;

		await execute(minter, 'mint', [1n, artist]);
		await indexed.indexToLatest();
		[melody] = await index.list({});
		expect(melody).toMatchObject({minted: true, owner: artist.toLowerCase()});

		await execute(artist, 'transferFrom', [artist, collector, 1n]);
		await indexed.indexToLatest();
		[melody] = await index.list({});
		expect(melody).toEqual({
			id: '1',
			creator: artist.toLowerCase(),
			owner: collector.toLowerCase(),
			minted: true,
			revealed: true,
			reservedAt,
			melody: tune(12),
		});
		expect(await index.list({owner: artist})).toEqual([]);
		expect(await index.list({owner: collector})).toEqual([melody]);
		expect(await index.list({creator: artist})).toEqual([melody]);
		expect(await index.list({creator: artist, owner: artist})).toEqual([]);

		// the processor has no burn to handle, because the contract has none
		await expect(
			execute(collector, 'transferFrom', [
				collector,
				'0x0000000000000000000000000000000000000000',
				1n,
			]),
		).rejects.toThrow(/NOT_TO_ZEROADDRESS/);
	}, 60_000);

	it('lists the most recent first, past ten and within one block', async () => {
		const {indexed, index, request, words, artist, chain} =
			await melodiesOnChain();
		const contract = chain.env.get('MeloBleeps');
		// twelve melodies in ONE block: their times are equal, their order is not
		await request('evm_setAutomine', [false]);
		for (let note = 1; note <= 12; note++) {
			const {name, data1, data2, speed} = words(note);
			await request('eth_sendTransaction', [
				{
					from: artist,
					to: contract.address,
					gas: toHex(1_000_000),
					data: encodeFunctionData({
						abi: contract.abi as never,
						functionName: 'reserveAndMint',
						args: [name, speed, data1, data2, artist],
					} as never),
				},
			]);
		}
		await request('evm_mine');
		await request('evm_setAutomine', [true]);
		await indexed.indexToLatest();

		const all = await index.list({});
		expect(all.map((m) => m.id)).toEqual(
			Array.from({length: 12}, (_, i) => String(12 - i)),
		);
		expect(new Set(all.map((m) => m.reservedAt)).size).toBe(1);
		expect((await index.list({first: 3})).map((m) => m.id)).toEqual([
			'12',
			'11',
			'10',
		]);
	}, 60_000);

	it('follows a reorg: what left the chain leaves the list', async () => {
		const {indexed, index, execute, request, mint, artist, collector} =
			await melodiesOnChain();
		await mint(artist, 30);
		await indexed.indexToLatest();
		const [kept] = await index.list({});

		const before = await request('evm_snapshot');
		await mint(artist, 31);
		await execute(artist, 'transferFrom', [artist, collector, 1n]);
		await indexed.indexToLatest();
		expect((await index.list({})).map((m) => m.owner)).toEqual([
			artist.toLowerCase(),
			collector.toLowerCase(),
		]);

		// another branch, longer: melody 2 is somebody else's, melody 1 never moved
		await request('evm_revert', [before]);
		await request('evm_mine');
		await mint(collector, 32);
		await request('evm_mine');
		await indexed.indexToLatest();

		const after = await index.list({});
		expect(after.map((m) => [m.id, m.creator, m.melody])).toEqual([
			['2', collector.toLowerCase(), tune(32)],
			['1', artist.toLowerCase(), tune(30)],
		]);
		expect(after[1]).toEqual(kept);
	}, 60_000);

	it('types its handlers against the events the contract has', async () => {
		const {chain} = await melodiesOnChain();
		const {contracts} = melodySource(
			{
				chain: {chainId: 31337},
				contract: chain.env.get('MeloBleeps') as never,
			},
			melodyProcessor,
		);
		const shape = (events: readonly any[]) =>
			events.map((event) => ({
				name: event.name,
				inputs: event.inputs.map((i: any) => [i.name, i.type, i.indexed]),
			}));
		expect(shape(contracts[0].abi)).toEqual(shape(MELODY_EVENTS));
	}, 60_000);
});

/**
 * What the contract cannot be made to do today, or only by a hostile caller, as
 * logs a node would give: a reservation with its hash alone (`reserve` is
 * internal), and names that are not text.
 */
describe("the melodies' indexer, on written logs", () => {
	const ADDRESS = '0x00000000000000000000000000000000000000aa';
	const ARTIST = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
	const word = (n: number) => toHex(n, {size: 32});
	const block = (n: number) => ({
		number: toHex(n),
		hash: keccak256(toHex(n)),
		parentHash: keccak256(toHex(n - 1)),
		timestamp: toHex(1_700_000_000 + n),
	});

	async function indexLogs(
		logs: {block: number; topics: unknown[]; data: string}[],
	) {
		const provider = {
			async request({method, params}: {method: string; params?: any[]}) {
				if (method === 'eth_chainId') return '0x7a69';
				if (method === 'eth_blockNumber') return toHex(20);
				if (method === 'eth_getBlockByNumber') return block(0);
				if (method === 'eth_getLogs') {
					const {fromBlock, toBlock} = params![0];
					return logs
						.filter((l) => l.block >= +fromBlock && l.block <= +toBlock)
						.map((l, i) => ({
							address: ADDRESS,
							topics: l.topics,
							data: l.data,
							blockNumber: toHex(l.block),
							blockHash: block(l.block).hash,
							blockTimestamp: block(l.block).timestamp,
							transactionHash: word(1000 + i),
							transactionIndex: '0x0',
							logIndex: toHex(i),
							removed: false,
						}));
				}
				throw new Error(`unexpected ${method}`);
			},
		};
		const indexed = await indexInProcess({
			processor: melodyProcessor,
			provider: provider as never,
			source: melodySource(
				{
					chain: {chainId: 31337},
					contract: {address: ADDRESS, abi: MELODY_EVENTS},
				},
				melodyProcessor,
			) as never,
		});
		cleanups.push(() => indexed.close());
		return listing(indexed);
	}

	const reserved = (id: number) => ({
		block: 10 + id,
		topics: encodeEventTopics({
			abi: MELODY_EVENTS,
			eventName: 'MelodyReserved',
			args: {artist: ARTIST},
		}),
		data: encodeAbiParameters(
			[{type: 'uint256'}, {type: 'bytes32'}, {type: 'bytes32'}],
			[BigInt(id), word(1), word(2)],
		),
	});
	const revealed = (id: number, name: `0x${string}`) => ({
		block: 10 + id,
		topics: encodeEventTopics({
			abi: MELODY_EVENTS,
			eventName: 'MelodyRevealed',
			args: {artist: ARTIST, id: BigInt(id)},
		}),
		// `bytes` is encoded as `string` is, and takes what is not UTF-8
		data: encodeAbiParameters(
			[{type: 'bytes'}, {type: 'bytes32'}, {type: 'bytes32'}, {type: 'uint8'}],
			[name, word(3), word(4), 16],
		),
	});

	it('lists a melody reserved and not revealed, with nothing to play', async () => {
		const index = await indexLogs([reserved(1)]);
		expect(await index.list({})).toEqual([
			{
				id: '1',
				creator: ARTIST.toLowerCase(),
				owner: undefined,
				minted: false,
				revealed: false,
				reservedAt: 1_700_000_011_000,
				melody: undefined,
			},
		]);
	});

	it('is not stopped by a name that is not text: anybody can mint one', async () => {
		const index = await indexLogs([
			reserved(1),
			revealed(1, '0xff00fe'), // not UTF-8, with a NUL inside
			reserved(2),
			revealed(2, toHex('🎵 "quoted" \\')),
		]);
		const [second, first] = await index.list({});
		expect(second.melody?.name).toBe('🎵 "quoted" \\');
		expect(first).toMatchObject({id: '1', revealed: true});
		expect(first.melody?.speed).toBe(16);
	});
});
