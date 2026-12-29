// The melodies' indexer for the dev stack: `etherfold run` over the local
// chain's MeloBleeps, in place of docker's graph-node.
//
//   pnpm melody-indexer:dev [<deployment>]     (default: localhost)
//
// It waits for the deployment, builds (./build.mjs), and starts the indexer
// again whenever what it would index changes: a MeloBleeps deployed anew, or a
// restarted node, which is a new chain.
// Its state is in memory, so nothing is left to clean: a dev chain is short,
// and folding it again takes a moment.
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildMelodyIndexer, readDeployment} from './build.mjs';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const deployment = process.argv[2] ?? 'localhost';
const {PORT_NODE: nodePort, PORT_MELODY_INDEXER: port} = process.env;
if (!port || !nodePort) {
	console.error(
		'PORT_MELODY_INDEXER and PORT_NODE (dev/ports.env) are not set: run `pnpm melody-indexer:dev`',
	);
	process.exit(1);
}

/** @param {number} ms */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What decides the source: another value is another indexer. */
function fingerprint() {
	try {
		const deployed = readDeployment(deployment);
		return deployed && JSON.stringify([deployed.chain, deployed.contract]);
	} catch {
		// a file being rewritten: the next look reads it whole
		return undefined;
	}
}

/** @type {import('node:child_process').ChildProcess | undefined} */
let child;

async function stop() {
	const running = child;
	child = undefined;
	if (!running || running.exitCode !== null || running.signalCode !== null)
		return;
	const gone = new Promise((resolve) => running.once('exit', resolve));
	// its state is in memory, so there is nothing for it to finish
	running.kill('SIGKILL');
	await gone;
}

/** @param {{bundle: string, source: string}} built */
function start({bundle, source}) {
	const started = spawn(
		process.execPath,
		[
			path.join(web, 'node_modules/etherfold/dist/cli.js'),
			...['run', '-p', bundle, '--indexer', 'bleeps'],
			...['--store', 'sqlite', '--db', ':memory:', '--port', String(port)],
		],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				INDEXING_SOURCE: source,
				ETH_NODE_URI: `http://127.0.0.1:${nodePort}`,
				POLL_INTERVAL_MS: '1000',
			},
		},
	);
	started.once('exit', (code) => {
		// stopped on its own: a node that is gone, or that runs another chain than
		// the deployment's until the deploy catches up. The loop starts it again.
		if (child === started) {
			console.log(`the indexer stopped (${code}), starting again`);
			child = undefined;
		}
	});
	return started;
}

// set before the indexer is stopped, so the loop below does not start another
let ending = false;
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
	process.on(signal, () => {
		ending = true;
		void stop().then(() => process.exit(0));
	});
}

/** @type {string | undefined} */
let running;
let said = false;
while (!ending) {
	const wanted = fingerprint();
	if (!wanted && !child && !said) {
		console.log(`waiting for contracts/deployments/${deployment} ...`);
		said = true;
	}
	if (wanted && (!child || wanted !== running)) {
		try {
			await stop();
			const built = await buildMelodyIndexer(deployment);
			if (ending) break;
			child = start(built);
			running = wanted;
			said = false;
		} catch (error) {
			// a deployment being rewritten, or a processor being edited
			console.error(error);
		}
	}
	await wait(2000);
}
