import {beforeEach, describe, expect, it, vi} from 'vitest';

const env = vi.hoisted(() => ({
	PUBLIC_MELODY_INDEXER_URL: '',
	PUBLIC_SUBGRAPH_URL: '',
}));
const navigation = vi.hoisted(() => ({HAS_MELODIES: true}));
vi.mock('#lib/kit/env.js', () => env);
vi.mock('#lib/navigation.js', () => navigation);
vi.mock('../../../../src/lib/melodies/index/etherfold', () => ({
	createEtherfoldMelodyIndex: (url: string) => ({etherfold: url}),
}));
vi.mock('../../../../src/lib/melodies/index/subgraph', () => ({
	createSubgraphMelodyIndex: (url: string) => ({subgraph: url}),
}));

const {createMelodyIndex} = await import('#lib/melodies/index/index.js');

beforeEach(() => {
	env.PUBLIC_MELODY_INDEXER_URL = '';
	env.PUBLIC_SUBGRAPH_URL = '';
	navigation.HAS_MELODIES = true;
});

describe('which melody index a build uses', () => {
	it('our own indexer, when its url is set, whatever the subgraph', () => {
		env.PUBLIC_MELODY_INDEXER_URL = 'https://indexer.test/graphql';
		env.PUBLIC_SUBGRAPH_URL = 'https://subgraph.test';
		expect(createMelodyIndex()).toEqual({
			etherfold: 'https://indexer.test/graphql',
		});
	});

	it('the subgraph, when only it is set', () => {
		env.PUBLIC_SUBGRAPH_URL = 'https://subgraph.test';
		expect(createMelodyIndex()).toEqual({subgraph: 'https://subgraph.test'});
	});

	it('none, when neither is', () => {
		expect(createMelodyIndex()).toBeUndefined();
	});

	it('none on mainnet, which has no melodies, whatever is set', () => {
		navigation.HAS_MELODIES = false;
		env.PUBLIC_MELODY_INDEXER_URL = 'https://indexer.test/graphql';
		env.PUBLIC_SUBGRAPH_URL = 'https://subgraph.test';
		expect(createMelodyIndex()).toBeUndefined();
	});
});
