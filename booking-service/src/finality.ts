// How many blocks a booking's payment needs before it counts, by chain. A local
// dev chain (31337, and every id of rocketh's local dev range, `31337` followed
// by ten digits, which localup and `DEV_CHAIN_ID=fresh` give the node) mines
// only when it is sent something, so it waits 2 blocks; 1337, 3; anything else,
// 12.
const LOCAL_DEV_RANGE_START = 313370000000000n;
const LOCAL_DEV_RANGE_END = 313379999999999n;

export function defaultFinality(chainId: string): number {
	if (chainId === '1337') return 3;
	if (chainId === '31337') return 2;
	if (/^\d+$/.test(chainId)) {
		const id = BigInt(chainId);
		if (id >= LOCAL_DEV_RANGE_START && id <= LOCAL_DEV_RANGE_END) return 2;
	}
	return 12;
}
