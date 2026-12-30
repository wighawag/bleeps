// Builds what `etherfold run` needs to index a deployment's melodies, into
// melody-indexer/.generated/<deployment>/:
//
// - processor.bundle.js: the processor, one self-contained file;
// - source.json: what to index, read from contracts/deployments/<deployment>/.
//
//   pnpm melody-indexer:build demo      (from the root or from web/)
//
// An etherplay box serves an app from these two files (etherplay-boxes'
// scripts/import-app.sh); ./serve.mjs runs them for the dev stack.
import {build} from 'esbuild';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {melodySource} from './source.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/** @param {string} deployment */
export function deploymentFolder(deployment) {
	return path.join(here, '../../contracts/deployments', deployment);
}

/** The deployment's MeloBleeps and chain, or undefined while either is missing. */
/** @param {string} deployment */
export function readDeployment(deployment) {
	const folder = deploymentFolder(deployment);
	const contractFile = path.join(folder, 'MeloBleeps.json');
	const chainFile = path.join(folder, '.chain');
	if (!existsSync(contractFile) || !existsSync(chainFile)) return undefined;
	return {
		contract: JSON.parse(readFileSync(contractFile, 'utf8')),
		chain: JSON.parse(readFileSync(chainFile, 'utf8')),
	};
}

/**
 * @param {string} deployment
 * @param {string} [out]
 * @returns {Promise<{bundle: string, sourceFile: string, source: string}>}
 */
export async function buildMelodyIndexer(
	deployment,
	out = path.join(here, '.generated', deployment),
) {
	const deployed = readDeployment(deployment);
	if (!deployed) {
		throw new Error(
			`${deploymentFolder(deployment)} has no MeloBleeps.json and .chain: nothing to index`,
		);
	}
	mkdirSync(out, {recursive: true});
	const bundle = path.join(out, 'processor.bundle.js');
	await build({
		entryPoints: [
			path.join(here, '../src/lib/melodies/indexer/processor.bundle.ts'),
		],
		bundle: true,
		format: 'esm',
		platform: 'browser',
		// required, for the identity: unminified, esbuild writes the building
		// machine's paths into the file (etherfold's cli README)
		minify: true,
		logLevel: 'warning',
		outfile: bundle,
	});
	// the query, because a module is imported once per URL and the dev server builds
	// again in one process
	const {createProcessor} = await import(
		`${pathToFileURL(bundle).href}?built=${Date.now()}`
	);
	const source = JSON.stringify(
		melodySource(deployed, createProcessor()),
		null,
		2,
	);
	const sourceFile = path.join(out, 'source.json');
	writeFileSync(sourceFile, source + '\n');
	return {bundle, sourceFile, source};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const deployment = process.argv[2];
	if (!deployment) {
		console.error('usage: node melody-indexer/build.mjs <deployment>');
		process.exit(1);
	}
	const {sourceFile, source} = await buildMelodyIndexer(deployment);
	const {chainId, contracts} = JSON.parse(source);
	console.log(
		`${path.dirname(sourceFile)}: MeloBleeps ${contracts[0].address} on chain ${chainId}`,
	);
}
