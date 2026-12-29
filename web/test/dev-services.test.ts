import {execFileSync} from 'node:child_process';
import {
	mkdtempSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it} from 'vitest';

/**
 * bleeps' own dev services under localup (LD13 of jolly-roger's local dev
 * plan): the melodies' indexer runs on its port; the booking service keeps its Durable Objects in the state
 * generation, under the sale's address; graph-node, ipfs and postgres take
 * every port from dev/ports.env, follow the node on PORT_NODE, and are one
 * compose project per checkout (named from DEV_SESSION). Their volumes are
 * still wiped at each start, with or without localup (see
 * dev/docker-compose-subgraph.yml).
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);

function read(file: string): string {
	return readFileSync(ROOT + file, 'utf8');
}

/** `dev/ports.env`'s `NAME=<port>` lines (templint checks the file's format). */
function portsEnv(text: string): Map<string, number> {
	const ports = new Map<string, number>();
	for (const [, name, port] of text.matchAll(
		/^([A-Z][A-Z0-9_]*)=([0-9]+)$/gm,
	)) {
		ports.set(name, Number(port));
	}
	return ports;
}

function json(file: string): any {
	return JSON.parse(read(file));
}

/** A `.env` line's raw value (quotes kept), or undefined. */
function envLine(text: string, name: string): string | undefined {
	const line = text.split('\n').find((l) => l.startsWith(`${name}=`));
	return line?.slice(name.length + 1);
}

const SALE = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';

describe('the booking service', () => {
	const {wranglerDevArgs} = require(ROOT + 'booking-service/wrangler-dev.cjs');

	it('persists where wrangler always did, without localup', () => {
		expect(wranglerDevArgs({port: 8787, saleAddress: SALE})).toEqual([
			'dev',
			'--port',
			'8787',
		]);
		expect(
			wranglerDevArgs({port: 8787, stateDir: '', saleAddress: SALE}),
		).toEqual(['dev', '--port', '8787']);
	});

	it("persists in the state generation, under the sale's address", () => {
		expect(
			wranglerDevArgs({
				port: 28787,
				stateDir: '/s',
				saleAddress: SALE,
				extra: ['--log-level', 'warn'],
			}),
		).toEqual([
			'dev',
			'--port',
			'28787',
			'--persist-to',
			path.join('/s', 'booking', SALE.toLowerCase()),
			'--log-level',
			'warn',
		]);
	});

	it('refuses a sale address that is not one', () => {
		expect(() =>
			wranglerDevArgs({port: 1, stateDir: '/s', saleAddress: '../x'}),
		).toThrow(/not an address/);
	});

	it('is what the dev script runs, on PORT_BOOKING', () => {
		const dev: string = json('booking-service/package.json').scripts.dev;
		expect(dev).toMatch(/~~ node wrangler-dev\.cjs --port @@PORT_BOOKING @@$/);
		expect(dev).not.toMatch(/wrangler dev/);
	});
});

describe("the booking service's finality", async () => {
	const {defaultFinality} = await import('../../booking-service/src/finality');

	it('waits 2 blocks on every local dev chain, an in-range id included', () => {
		expect(defaultFinality('31337')).toBe(2);
		expect(defaultFinality('313370029089326')).toBe(2);
		expect(defaultFinality('1337')).toBe(3);
		expect(defaultFinality('11155111')).toBe(12);
	});
});

describe("the melodies' indexer", () => {
	it('runs in the dev layout, on the port the app asks', () => {
		expect(read('dev/zellij.kdl')).toContain('args "melody-indexer:dev"');
		expect(json('package.json').scripts['melody-indexer:dev']).toBe(
			'grun --filter ./web melody-indexer:dev',
		);
		expect(portsEnv(read('dev/ports.env')).has('PORT_MELODY_INDEXER')).toBe(
			true,
		);
		expect(
			envLine(read('web/.env.localhost'), 'PUBLIC_MELODY_INDEXER_URL'),
		).toBe('"//:${PORT_MELODY_INDEXER}/graphql"');
	});
});

describe('the subgraph', () => {
	const {chainNameOf} = require(ROOT + 'subgraph/chain-names.cjs');

	it('names every local dev chain localhost, an in-range id included', () => {
		expect(chainNameOf(31337)).toBe('localhost');
		expect(chainNameOf('1337')).toBe('localhost');
		expect(chainNameOf('313370029089326')).toBe('localhost');
		expect(chainNameOf(313379999999999)).toBe('localhost');
		expect(chainNameOf(11155111)).toBe('sepolia');
		expect(chainNameOf(1)).toBe('mainnet');
		expect(chainNameOf(313380000000000)).toBeUndefined();
	});

	it('loads the dev ports, which the root .env uses', () => {
		expect(envLine(read('subgraph/.env'), 'LDENV_EXTRA_FILES')).toBe(
			'../dev/ports.env,../.localup/env',
		);
		const rootEnv = read('.env');
		expect(envLine(rootEnv, 'GRAPH_DEPLOY_ENDPOINT')).toBe(
			'http://127.0.0.1:${PORT_GRAPH_ADMIN}',
		);
		expect(envLine(rootEnv, 'GRAPH_NODE_GRAPHQL')).toBe(
			'127.0.0.1:${PORT_GRAPH_HTTP}',
		);
		expect(envLine(rootEnv, 'IPFS_URL')).toBe('http://127.0.0.1:${PORT_IPFS}');
		expect(envLine(read('web/.env.localhost'), 'PUBLIC_SUBGRAPH_URL')).toBe(
			'"//:${PORT_GRAPH_HTTP}/subgraphs/name/bleeps/bleeps"',
		);
	});
});

describe('the externals (graph-node, ipfs, postgres)', () => {
	const ports = portsEnv(read('dev/ports.env'));
	const compose = read('dev/docker-compose-subgraph.yml');

	it('declares their ports, today values as defaults', () => {
		expect(Object.fromEntries(ports)).toMatchObject({
			PORT_GRAPH_HTTP: 8000,
			PORT_GRAPH_ADMIN: 8020,
			PORT_GRAPH_INDEX_NODE: 8030,
			PORT_GRAPH_METRICS: 8040,
			PORT_IPFS: 5001,
			PORT_POSTGRES: 5432,
		});
	});

	it('runs graph-node on those ports, against the node on PORT_NODE', () => {
		for (const flag of [
			'--http-port ${PORT_GRAPH_HTTP:-8000}',
			'--admin-port ${PORT_GRAPH_ADMIN:-8020}',
			'--index-node-port ${PORT_GRAPH_INDEX_NODE:-8030}',
			'--metrics-port ${PORT_GRAPH_METRICS:-8040}',
			'--ethereum-rpc localhost:http://127.0.0.1:${PORT_NODE:-8546}',
			'--ipfs 127.0.0.1:${PORT_IPFS:-5001}',
			'127.0.0.1:${PORT_POSTGRES:-5432}/graph-node',
		]) {
			expect(compose).toContain(flag);
		}
		// the image sets an empty GRAPH_NODE_CONFIG, read as a --config
		expect(compose).toMatch(/unset GRAPH_NODE_CONFIG &&\s+exec graph-node/);
		expect(compose).toContain("'${PORT_IPFS:-5001}:5001'");
		expect(compose).toContain("'${PORT_POSTGRES:-5432}:5432'");
		expect(compose).not.toMatch(/dev-ports: fixed/);
	});

	it('runs compose through the subgraph package, so its ldenv sets the ports', () => {
		expect(json('package.json').scripts.externals).toBe(
			'grun --filter ./subgraph externals',
		);
		expect(json('subgraph/package.json').scripts.externals).toBe(
			'ldenv ../dev/externals.sh up',
		);
		expect(read('dev/externals.sh')).toContain('--env-file dev/ports.env');
	});

	describe('the compose project, one per checkout', () => {
		const dirs: string[] = [];
		afterEach(() => {
			for (const dir of dirs.splice(0))
				rmSync(dir, {recursive: true, force: true});
		});

		/** `dev/externals.sh project` in a copy of the repo's layout */
		function project(env: Record<string, string>, localupEnv?: string) {
			const dir = mkdtempSync(path.join(tmpdir(), 'externals-'));
			dirs.push(dir);
			mkdirSync(path.join(dir, 'dev'));
			writeFileSync(
				path.join(dir, 'dev', 'externals.sh'),
				read('dev/externals.sh'),
				{mode: 0o755},
			);
			writeFileSync(path.join(dir, 'package.json'), '{"name": "@x/Bleeps"}');
			if (localupEnv !== undefined) {
				mkdirSync(path.join(dir, '.localup'));
				writeFileSync(path.join(dir, '.localup', 'env'), localupEnv);
			}
			const {PATH, HOME} = process.env;
			return execFileSync(
				'bash',
				[path.join(dir, 'dev', 'externals.sh'), 'project'],
				{
					env: {PATH: PATH ?? '', HOME: HOME ?? '', ...env},
					encoding: 'utf8',
				},
			).trim();
		}

		it("is the package's name without localup, as before", () => {
			expect(project({})).toBe('x-bleeps');
		});

		it("is localup's session, read from .localup/env", () => {
			expect(
				project({}, 'PORT_RPC=21000\nDEV_SESSION=Bleeps-main-7068\n'),
			).toBe('bleeps-main-7068');
		});

		it('takes DEV_SESSION from the environment first, then COMPOSE_PROJECT_NAME over all', () => {
			expect(
				project(
					{DEV_SESSION: 'bleeps-other-1234'},
					'DEV_SESSION=bleeps-main-7068\n',
				),
			).toBe('bleeps-other-1234');
			expect(
				project(
					{DEV_SESSION: 'bleeps-other-1234', COMPOSE_PROJECT_NAME: 'mine'},
					'DEV_SESSION=bleeps-main-7068\n',
				),
			).toBe('mine');
		});
	});
});
