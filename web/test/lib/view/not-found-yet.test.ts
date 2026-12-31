import {describe, it, expect} from 'vitest';
import {get, writable} from 'svelte/store';
import type {FieldReadable} from 'synqable';
import type {Schema} from '#lib/account/AccountData.js';
import type {OnchainStateStore} from '#lib/onchain/state.js';
import {createViewState} from '#lib/view/index.js';

/**
 * A Bleep just bought stays in the view while the node asked has not heard of
 * the purchase yet, and leaves it once it has been missing for too long
 * (`#lib/account/not-found-yet`).
 */

const NOBODY = `0x${'00'.repeat(20)}`;
const BUYER = `0x${'b0'.repeat(20)}`;

function mintSent(msAgo: number) {
	const view = createViewState({
		onchainState: {
			...writable({
				step: 'Loaded',
				owners: [NOBODY, NOBODY],
				treasury: 0n,
			}),
			status: writable({loading: false}),
		} as unknown as OnchainStateStore,
		operations: writable({
			'1': {
				metadata: {
					type: 'functionCall',
					functionName: 'mint',
					args: [1, BUYER],
				},
				attempts: [{nonce: 1, broadcastTimestampMs: Date.now() - msAgo}],
				state: {inclusion: 'NotFound'},
			},
		}) as unknown as FieldReadable<Schema, 'operations'>,
		saleDeployed: true,
		notFoundYetMs: 60_000,
	});
	const value = get(view);
	if (value.step !== 'Loaded') throw new Error('expected Loaded');
	return value.bleeps;
}

describe('a purchase the node has not heard of', () => {
	it('is still on its way at first', () => {
		expect(mintSent(5_000)).toMatchObject({
			minted: 1,
			pendingBleeps: [{operationID: '1', id: 1}],
		});
	});

	it('is not after a while', () => {
		expect(mintSent(90_000)).toMatchObject({minted: 0, pendingBleeps: []});
	});
});
