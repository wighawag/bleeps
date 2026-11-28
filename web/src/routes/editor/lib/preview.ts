import {readable, type Readable} from 'svelte/store';
import {BaseError, type PublicClient} from 'viem';
import type {TypedDeployments} from '$lib/core/connection/types';
import {encodeMelodyToChainData, type MelodyInfo} from '$lib/melodies/melody';
import {parseTokenURI} from '$lib/bleeps/metadata';
import {melodyRenderer} from '$lib/melodies/deployment';

/**
 * What the melody sounds like, according to the chain.
 *
 * There is no synthesiser in this app. `MeloBleepsTokenURI.tokenURI` renders the
 * WAV in Solidity and we play the result, so what the editor previews is exactly
 * what a minted token will render (asserted in the contracts suite by
 * `the preview the editor renders is what gets minted`).
 *
 * That render costs about 34M gas. It is a pure function so this is only ever an
 * `eth_call`, never a transaction, and `eth_call` is bound by the node's own gas
 * allowance rather than EIP-7825's 16,777,216 per-transaction cap. geth's default
 * is 50M, so it fits at speed 16, but not at every speed: the cost grows with
 * the speed (the length of the audio) and with the notes, and a long melody
 * reaches or passes 50M (Old MacDonald at speed 24 is estimated at 49.3M and
 * fails on the dev node's 50M; the worst notes at speed 32 need about 92M). Such a render fails on any node with geth's default,
 * the dev node included on purpose, and says so through `previewProblem`. See
 * docs/adr/0002-melobleeps-tokenuri-gas.md. It is also why previews are
 * debounced rather than fired on every pointer move.
 */
export type PreviewState =
	| {step: 'Idle'}
	| {step: 'Rendering'}
	| {step: 'Rendered'; name: string; animationUrl: string; image: string}
	| {step: 'Failed'; message: string};

const DEBOUNCE_MS = 400;

/**
 * The editor's message when the node refuses the render for its gas.
 *
 * A node reports an eth_call over its gas allowance as running out of gas
 * (EDR: "Transaction ran out of gas"; geth: "out of gas", or "gas required
 * exceeds allowance"). Shown raw, that reads like a broken app; the composer's
 * way out is a lower speed, which shortens the audio and so the render.
 */
export const PREVIEW_TOO_LONG_MESSAGE =
	'Too long to render on this node: at this speed the on-chain render needs more gas than the node allows for a read. Lower the speed (16 or under fits a standard node).';

const OUT_OF_GAS = /out of gas|gas required exceeds allowance/i;

/** What to show for a failed render. */
export function previewProblem(error: unknown): string {
	// The node's words sit at the bottom of viem's chain of causes (the RPC
	// error's `details`), under a generic "Missing or invalid parameters". Only
	// a viem error's `shortMessage` and `details` are read, never its `message`:
	// that one lists the call's arguments, the melody's NAME among them, and a
	// melody called "out of gas" must not turn a network error into this.
	const saysOutOfGas = (value: unknown) => {
		const texts =
			value instanceof BaseError
				? [value.shortMessage, value.details]
				: value instanceof Error
					? [value.message]
					: [];
		return texts.some((text) => OUT_OF_GAS.test(text ?? ''));
	};
	const outOfGas =
		error instanceof BaseError
			? error.walk(saysOutOfGas) !== null
			: saysOutOfGas(error);
	if (outOfGas) {
		return PREVIEW_TOO_LONG_MESSAGE;
	}
	return error instanceof Error ? error.message : 'could not render';
}

export function createMelodyPreview(params: {
	melody: Readable<MelodyInfo>;
	publicClient: PublicClient;
	deployments: TypedDeployments;
}): Readable<PreviewState> {
	const {melody, publicClient, deployments} = params;
	const renderer = melodyRenderer(deployments);

	if (!renderer) {
		// The editor is not built where MeloBleeps is not deployed, so this is a
		// belt for the braces: nothing renders rather than something throws.
		return readable<PreviewState>({
			step: 'Failed',
			message: 'Melodies are not on this chain.',
		});
	}

	return readable<PreviewState>({step: 'Idle'}, (set) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		// Bumped on every request so a slow render that lands after a newer one
		// cannot overwrite it.
		let generation = 0;

		const unsubscribe = melody.subscribe((current) => {
			if (timer) {
				clearTimeout(timer);
			}
			timer = setTimeout(async () => {
				const mine = ++generation;
				set({step: 'Rendering'});

				const {data1, data2} = encodeMelodyToChainData(current);
				try {
					const tokenURI = await publicClient.readContract({
						...renderer,
						functionName: 'tokenURI',
						args: [data1, data2, current.speed, current.name],
					});
					if (mine !== generation) {
						return;
					}
					const metadata = parseTokenURI(tokenURI as string);
					set({
						step: 'Rendered',
						name: metadata.name,
						animationUrl: metadata.animation_url,
						image: metadata.image,
					});
				} catch (error) {
					if (mine !== generation) {
						return;
					}
					set({step: 'Failed', message: previewProblem(error)});
				}
			}, DEBOUNCE_MS);
		});

		return () => {
			if (timer) {
				clearTimeout(timer);
			}
			// stop any in-flight render from being applied after teardown
			generation++;
			unsubscribe();
		};
	});
}
