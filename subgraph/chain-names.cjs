/**
 * graph-node's name for each chain we deploy to.
 *
 * A local chain is `localhost`, which must match the network name graph-node is
 * started with (see dev/docker-compose-subgraph.yml): 31337 and 1337, and every
 * id of rocketh's local dev range (`31337` followed by ten digits, which
 * `DEV_CHAIN_ID=fresh` and localup give the dev node).
 */
const chainNames = {
	1: 'mainnet',
	11155111: 'sepolia',
	1337: 'localhost',
	31337: 'localhost',
};

const LOCAL_DEV_RANGE_START = 313370000000000n;
const LOCAL_DEV_RANGE_END = 313379999999999n;

/**
 * @param {number | string} chainId
 * @returns {string | undefined}
 */
function chainNameOf(chainId) {
	const id = BigInt(chainId);
	if (id >= LOCAL_DEV_RANGE_START && id <= LOCAL_DEV_RANGE_END) {
		return 'localhost';
	}
	return chainNames[String(id)];
}

module.exports = {chainNameOf};
