import {readable, type Readable} from 'svelte/store';
import {
	BaseError,
	decodeFunctionResult,
	encodeFunctionData,
	numberToHex,
	type Hex,
	type PublicClient,
} from 'viem';
import type {TypedDeployments} from '#lib/core/connection/types.js';
import {
	encodeMelodyToChainData,
	type MelodyInfo,
} from '#lib/melodies/melody.js';
import {parseTokenURI} from '#lib/bleeps/metadata.js';
import {melodyRenderer} from '#lib/melodies/deployment.js';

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
 *
 * Some nodes cap `eth_call` far lower: after Amsterdam (EIP-8037) clients that
 * had not caught up bound eth_call's execution gas to 2^24 whatever the caller
 * asks (reth before #28583, which the demo's node runs), and then not even
 * speed 8 renders. Those nodes do not cap `eth_simulateV1` without validation,
 * so a render that runs out of gas over `eth_call` is tried once more there
 * (`renderTokenURI`). See F30 in the ADR.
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

const OUT_OF_GAS = /out of gas|gas required exceeds/i;

/**
 * Whether anything in `error`'s chain says `pattern`.
 *
 * The node's words sit at the bottom of viem's chain of causes (the RPC
 * error's `details`), under a generic "Missing or invalid parameters". Only a
 * viem error's `shortMessage` and `details` are read, never its `message`: that
 * one lists the call's arguments, the melody's NAME among them, and a melody
 * called "out of gas" must not turn a network error into a gas problem.
 */
function chainSays(error: unknown, pattern: RegExp): boolean {
	const says = (value: unknown) => {
		const texts =
			value instanceof BaseError
				? [value.shortMessage, value.details]
				: value instanceof Error
					? [value.message]
					: [];
		return texts.some((text) => pattern.test(text ?? ''));
	};
	return error instanceof BaseError ? error.walk(says) !== null : says(error);
}

/** Whether the node refused the render for its gas. */
export function isOutOfGas(error: unknown): boolean {
	return chainSays(error, OUT_OF_GAS);
}

/** What to show for a failed render. */
export function previewProblem(error: unknown): string {
	if (isOutOfGas(error)) {
		return PREVIEW_TOO_LONG_MESSAGE;
	}
	return error instanceof Error ? error.message : 'could not render';
}

/**
 * The gas `eth_simulateV1` is given for a render. The costliest melody the
 * editor can make needs about 92M at speed 32 (ADR 0002); measured on the
 * demo's node, the starter tune at 32 used 77.6M of it.
 */
export const SIMULATE_GAS = 100_000_000n;

/**
 * Codes a node or a wallet answers with for a method it does not serve:
 * -32601 method not found (the standard), -32004 method not supported (EDR,
 * EIP-1474), -32600 invalid request (some gateways, "Unsupported method"), 4200
 * unsupported method (EIP-1193, a wallet's provider).
 */
const UNSUPPORTED_CODES = new Set([-32601, -32004, -32600, 4200]);
/**
 * The same said in words. "gas limit" covers a node that refuses the
 * simulation's allowance itself (over its block gas limit): the fallback is not
 * available there either, so the eth_call's own refusal stands.
 */
const UNSUPPORTED =
	/not supported|unsupported|does not support|method not found|does not exist|not whitelisted|gas limit/i;

/** Whether the node said it does not serve `eth_simulateV1`. */
export function isSimulateUnsupported(error: unknown): boolean {
	const hasCode = (value: unknown) =>
		typeof value === 'object' &&
		value !== null &&
		UNSUPPORTED_CODES.has((value as {code?: unknown}).code as number);
	const coded =
		error instanceof BaseError ? error.walk(hasCode) !== null : hasCode(error);
	return coded || chainSays(error, UNSUPPORTED);
}

/** The render failed inside `eth_simulateV1` (the call's status was 0x0). */
export class SimulatedRenderError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SimulatedRenderError';
	}
}

type SimulatedCall = {
	status: Hex;
	returnData: Hex;
	error?: {code?: number; message?: string; data?: Hex};
};

/**
 * `MeloBleepsTokenURI.tokenURI`, rendered on chain.
 *
 * `eth_call` first: the dev node and any up-to-date node serve it. ONLY when it
 * runs out of gas is the same call tried once through `eth_simulateV1` (one
 * block, one call, validation off, `SIMULATE_GAS`), which nodes that cap
 * eth_call at 2^24 (EIP-8037, F30) do not cap. A revert or any other failure of
 * the eth_call is the answer and is not retried. If the node does not serve
 * `eth_simulateV1` (the dev node, EDR, does not), the ORIGINAL out-of-gas error
 * is what fails, so the composer still reads "lower the speed". A call the
 * simulation runs and fails throws `SimulatedRenderError` with the node's
 * words, which `previewProblem` reads like any other.
 */
export async function renderTokenURI(
	publicClient: PublicClient,
	renderer: {address: `0x${string}`; abi: unknown},
	args: readonly [Hex, Hex, number, string],
): Promise<string> {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const abi = renderer.abi as any;
	try {
		return (await publicClient.readContract({
			address: renderer.address,
			abi,
			functionName: 'tokenURI',
			args,
		})) as string;
	} catch (callError) {
		if (!isOutOfGas(callError)) {
			throw callError;
		}
		const data = encodeFunctionData({abi, functionName: 'tokenURI', args});
		let blocks: {calls: SimulatedCall[]}[];
		try {
			blocks = (await publicClient.request({
				method: 'eth_simulateV1',
				params: [
					{
						blockStateCalls: [
							{
								calls: [
									{
										to: renderer.address,
										data,
										gas: numberToHex(SIMULATE_GAS),
									},
								],
							},
						],
						validation: false,
					},
					'latest',
				],
			})) as unknown as {calls: SimulatedCall[]}[];
		} catch (simulateError) {
			if (isSimulateUnsupported(simulateError)) {
				throw callError;
			}
			throw simulateError;
		}
		const call = blocks?.[0]?.calls?.[0];
		if (!call) {
			throw new SimulatedRenderError('The node returned no result.');
		}
		if (call.status !== '0x1') {
			throw new SimulatedRenderError(
				call.error?.message ?? 'The render reverted.',
			);
		}
		return decodeFunctionResult({
			abi,
			functionName: 'tokenURI',
			data: call.returnData,
		}) as string;
	}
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
					const tokenURI = await renderTokenURI(publicClient, renderer, [
						data1,
						data2,
						current.speed,
						current.name,
					]);
					if (mine !== generation) {
						return;
					}
					const metadata = parseTokenURI(tokenURI);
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
