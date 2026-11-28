import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import {BaseError, InvalidParamsRpcError, type PublicClient} from 'viem';
import {
	createMelodyPreview,
	previewProblem,
	PREVIEW_TOO_LONG_MESSAGE,
	type PreviewState,
} from '../../../src/routes/editor/lib/preview';
import {defaultMelody} from '../../../src/lib/melodies/melody';
import type {TypedDeployments} from '../../../src/lib/core/connection/types';

/**
 * F25: a render over the node's eth_call gas allowance reached the composer as
 * viem's "Missing or invalid parameters ... Transaction ran out of gas". The
 * error is built here in the shape viem gives it, the node's words at the bottom
 * of the chain of causes, under a generic headline.
 */
function viemOutOfGas(nodeSays: string): BaseError {
	const rpc = new InvalidParamsRpcError(new Error(nodeSays));
	return new BaseError('The contract function "tokenURI" could not be read.', {
		cause: rpc,
	});
}

describe('previewProblem', () => {
	it('explains an out-of-gas render from the dev node (EDR)', () => {
		expect(previewProblem(viemOutOfGas('Transaction ran out of gas'))).toEqual(
			PREVIEW_TOO_LONG_MESSAGE,
		);
	});

	it("explains geth's words for the same refusal", () => {
		expect(previewProblem(viemOutOfGas('out of gas'))).toEqual(
			PREVIEW_TOO_LONG_MESSAGE,
		);
		expect(
			previewProblem(viemOutOfGas('gas required exceeds allowance (50000000)')),
		).toEqual(PREVIEW_TOO_LONG_MESSAGE);
	});

	it('explains a plain error saying so', () => {
		expect(previewProblem(new Error('execution: out of gas'))).toEqual(
			PREVIEW_TOO_LONG_MESSAGE,
		);
	});

	it('tells the composer what to do', () => {
		expect(PREVIEW_TOO_LONG_MESSAGE).toMatch(/lower the speed/i);
	});

	it('passes any other failure through', () => {
		expect(previewProblem(new Error('fetch failed'))).toEqual('fetch failed');
		expect(previewProblem('nope')).toEqual('could not render');
	});
});

describe('createMelodyPreview', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('fails with the explanation when the node refuses the render for its gas', async () => {
		const publicClient = {
			readContract: vi.fn(async () => {
				throw viemOutOfGas('Transaction ran out of gas');
			}),
		} as unknown as PublicClient;
		const deployments = {
			contracts: {
				MeloBleepsTokenURI: {
					address: '0x0000000000000000000000000000000000000001',
					abi: [],
				},
			},
		} as unknown as TypedDeployments;

		const preview = createMelodyPreview({
			melody: writable(defaultMelody()),
			publicClient,
			deployments,
		});
		const states: PreviewState[] = [];
		const unsubscribe = preview.subscribe((state) => states.push(state));
		await vi.runAllTimersAsync();

		expect(get(preview)).toEqual({
			step: 'Failed',
			message: PREVIEW_TOO_LONG_MESSAGE,
		});
		expect(states.map((state) => state.step)).toEqual([
			'Idle',
			'Rendering',
			'Failed',
		]);
		unsubscribe();
	});
});
