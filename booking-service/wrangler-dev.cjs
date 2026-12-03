/**
 * `wrangler dev` for the dev stack: `pnpm dev` runs it once generate.cjs has
 * written src/contracts.json from the sale's deployment.
 *
 *   node wrangler-dev.cjs --port <port> [more wrangler dev arguments]
 *
 * It adds one thing to `wrangler dev`: under localup (STATE_DIR set, from
 * .localup/env through this package's ldenv) the Durable Objects are kept in
 * the state generation, under the SALE's address,
 * `$STATE_DIR/booking/<sale address>/` (`--persist-to`). So a persistent start
 * keeps the bookings, a redeployed sale (a new address) starts with none, and a
 * fresh start (a new generation) starts empty. Without localup nothing is
 * added: wrangler keeps them in .wrangler/state, as it always did.
 *
 * On Linux and macOS it then REPLACES itself with wrangler (same pid), so
 * nothing of it stays in memory; elsewhere wrangler runs as its child.
 */
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * @param {{port: number | string, stateDir?: string, saleAddress?: string, extra?: string[]}} options
 * @returns {string[]} the arguments of `wrangler`
 */
function wranglerDevArgs({port, stateDir, saleAddress, extra = []}) {
	const args = ['dev', '--port', String(port)];
	if (stateDir) {
		if (!saleAddress || !ADDRESS.test(saleAddress)) {
			throw new Error(`"${saleAddress}" is not an address`);
		}
		args.push('--persist-to', path.join(stateDir, 'booking', saleAddress.toLowerCase()));
	}
	return [...args, ...extra];
}

module.exports = {wranglerDevArgs};

if (require.main === module) {
	const argv = process.argv.slice(2);
	if (argv[0] !== '--port' || !argv[1]) {
		console.error('usage: node wrangler-dev.cjs --port <port> [wrangler dev arguments]');
		process.exit(2);
	}
	const contracts = JSON.parse(fs.readFileSync(path.join(__dirname, 'src', 'contracts.json'), 'utf8'));
	const args = wranglerDevArgs({
		port: argv[1],
		stateDir: process.env.STATE_DIR,
		saleAddress: contracts.contracts.BleepsInitialSale?.address,
		extra: argv.slice(2),
	});
	const packageFile = require.resolve('wrangler/package.json', {paths: [__dirname]});
	const bin = path.join(path.dirname(packageFile), JSON.parse(fs.readFileSync(packageFile, 'utf8')).bin.wrangler);
	if (typeof process.execve === 'function' && process.platform !== 'win32') {
		// nothing was written to stdout, so it is handed over as it came
		process.execve(process.execPath, [process.execPath, bin, ...args], process.env);
	}
	const child = spawn(process.execPath, [bin, ...args], {stdio: 'inherit'});
	// the terminal sends SIGINT (and a closed pane SIGHUP) to the whole group,
	// wrangler included: wait for it; a SIGTERM is for this process only
	process.on('SIGINT', () => {});
	process.on('SIGHUP', () => {});
	process.on('SIGTERM', () => child.kill('SIGTERM'));
	child.on('exit', (code, signal) => {
		process.exitCode = code ?? (signal ? 1 : 0);
	});
}
