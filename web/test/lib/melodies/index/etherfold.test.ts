import {describe, expect, it, vi, beforeEach, afterEach} from 'vitest';
import {createEtherfoldMelodyIndex} from '#lib/melodies/index/etherfold.js';

// What it lists is held to the processor and the contract in
// `../indexer/processor.test.ts`; here, what it sends and how it fails.

const ENDPOINT = 'http://indexer.test/graphql';
const OWNER = '0xBBBBbbbbBBBBbbbbBBBBbbbbBBBBbbbbBBBBbbbb';

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
	fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('the etherfold melody index', () => {
	it('asks for 50, unfiltered, unless told otherwise', async () => {
		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({data: {melody: []}}),
		} as Response);
		const index = createEtherfoldMelodyIndex(ENDPOINT);

		expect(await index.list({})).toEqual([]);
		await index.list({owner: OWNER, first: 7});

		const sent = fetchMock.mock.calls.map(([url, init]) => [
			url,
			JSON.parse(init.body).variables,
		]);
		expect(sent).toEqual([
			[ENDPOINT, {first: 50, where: {}}],
			[ENDPOINT, {first: 7, where: {owner: {eq: OWNER.toLowerCase()}}}],
		]);
	});

	it('reports an HTTP failure', async () => {
		fetchMock.mockResolvedValue({
			ok: false,
			status: 502,
			statusText: 'Bad Gateway',
		} as Response);
		await expect(createEtherfoldMelodyIndex(ENDPOINT).list({})).rejects.toThrow(
			/502/,
		);
	});

	it('reports GraphQL errors, which come back with HTTP 200', async () => {
		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({errors: [{message: 'no such field'}]}),
		} as Response);
		await expect(createEtherfoldMelodyIndex(ENDPOINT).list({})).rejects.toThrow(
			/no such field/,
		);
	});
});
