// Compares every melody of an etherfold melody indexer with the subgraph's,
// field by field, and the order of the two lists. Exits 1 on any difference.
//
//   pnpm --filter ./web melody-indexer:compare <indexer>/graphql <subgraph>
//
// It is for the move from the subgraph, and goes with it.
const [indexer, subgraph] = process.argv.slice(2);
if (!indexer || !subgraph) {
	console.error('usage: node melody-indexer/compare.mjs <indexer> <subgraph>');
	process.exit(1);
}

/** The most a subgraph answers in one page. */
const FIRST = 1000;

/** @param {string} url @param {string} query */
async function ask(url, query) {
	const response = await fetch(url, {
		method: 'POST',
		headers: {'content-type': 'application/json'},
		body: JSON.stringify({query}),
	});
	const body = await response.json();
	if (!response.ok || body.errors?.length) {
		throw new Error(`${url}: ${response.status} ${JSON.stringify(body)}`);
	}
	return body.data;
}

const TIMES = 'reserveTimestamp revealTimestamp mintTimestamp';
const SAME = 'id name nameHash melodyHash data1 data2 speed';
const [ours, theirs] = await Promise.all([
	ask(
		indexer,
		`{melody(first: ${FIRST}, orderBy: {field: tokenId, direction: desc}) {${SAME} creator owner ${TIMES}}}`,
	),
	ask(
		subgraph,
		`{_meta {block {number} hasIndexingErrors} melodies(first: ${FIRST}, orderBy: reserveTimestamp, orderDirection: desc) {${SAME} creator {id} owner {id} revealed minted ${TIMES}}}`,
	),
]);

/** @param {any} value */
const seconds = (value) => (value === null ? null : Number(value));
/** @param {any} m */
const times = (m) => ({
	reserveTimestamp: seconds(m.reserveTimestamp),
	revealTimestamp: seconds(m.revealTimestamp),
	mintTimestamp: seconds(m.mintTimestamp),
});
/** @type {Record<string, unknown>[]} */
const a = ours.melody.map((/** @type {any} */ m) => ({
	...m,
	...times(m),
	revealed: m.revealTimestamp !== null,
	minted: m.mintTimestamp !== null,
}));
/** @type {Record<string, unknown>[]} */
const b = theirs.melodies.map((/** @type {any} */ m) => ({
	...m,
	...times(m),
	creator: m.creator.id,
	owner: m.owner?.id ?? null,
}));

let differences = 0;
/** @param {string} line */
const differ = (line) => {
	differences++;
	console.log(line);
};
const byId = new Map(b.map((m) => [m.id, m]));
let fields = 0;
for (const mine of a) {
	const other = byId.get(mine.id);
	byId.delete(mine.id);
	if (!other) {
		differ(`melody ${mine.id}: not in the subgraph`);
		continue;
	}
	for (const key of new Set([...Object.keys(mine), ...Object.keys(other)])) {
		fields++;
		if (mine[key] !== other[key]) {
			differ(
				`melody ${mine.id} ${key}: indexer ${JSON.stringify(mine[key])}, subgraph ${JSON.stringify(other[key])}`,
			);
		}
	}
}
for (const id of byId.keys()) differ(`melody ${id}: not in the indexer`);
// Most recent first in both. Melodies of one block have the same time, and only
// the indexer orders those, so the subgraph's are put in its order first.
b.sort(
	(x, y) =>
		Number(y.reserveTimestamp) - Number(x.reserveTimestamp) ||
		Number(y.id) - Number(x.id),
);
/** @param {Record<string, unknown>[]} list */
const order = (list) => list.map((m) => m.id).join(' ');
if (order(a) !== order(b)) differ(`order: ${order(a)} / ${order(b)}`);
if (a.length >= FIRST || b.length >= FIRST) {
	differ(`a list is full (${FIRST}): there may be more than was compared`);
}

console.log(
	`${a.length} melodies in the indexer, ${b.length} in the subgraph (at block ${theirs._meta.block.number}${theirs._meta.hasIndexingErrors ? ', WITH INDEXING ERRORS' : ''}); ${fields} fields compared, ${differences} differences`,
);
process.exit(differences ? 1 : 0);
