import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import {
	BaseError,
	ContractFunctionExecutionError,
	ContractFunctionRevertedError,
	encodeFunctionData,
	encodeFunctionResult,
	UnsupportedProviderMethodError,
	HttpRequestError,
	InvalidParamsRpcError,
	InvalidRequestRpcError,
	MethodNotFoundRpcError,
	MethodNotSupportedRpcError,
	RpcRequestError,
	TransactionRejectedRpcError,
	type PublicClient,
} from 'viem';
import {
	createMelodyPreview,
	isSimulateUnsupported,
	previewProblem,
	PREVIEW_TOO_LONG_MESSAGE,
	renderTokenURI,
	SIMULATE_GAS,
	SimulatedRenderError,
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

const ZERO_WORD = `0x${'00'.repeat(32)}` as const;
const TOKEN_URI_ABI = [
	{
		type: 'function',
		name: 'tokenURI',
		stateMutability: 'pure',
		inputs: [
			{name: 'data1', type: 'bytes32'},
			{name: 'data2', type: 'bytes32'},
			{name: 'speed', type: 'uint8'},
			{name: 'name', type: 'string'},
		],
		outputs: [{name: '', type: 'string'}],
	},
] as const;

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

	it('explains the chain readContract really throws', () => {
		const rpc = new InvalidParamsRpcError(
			new RpcRequestError({
				body: {method: 'eth_call'},
				error: {code: -32602, message: 'Transaction ran out of gas'},
				url: 'http://127.0.0.1:8545',
			}),
		);
		const error = new ContractFunctionExecutionError(rpc, {
			abi: TOKEN_URI_ABI,
			functionName: 'tokenURI',
			args: [ZERO_WORD, ZERO_WORD, 32, 'a melody'],
		});
		expect(previewProblem(error)).toEqual(PREVIEW_TOO_LONG_MESSAGE);
	});

	it('is not fooled by a melody NAMED "out of gas"', () => {
		// viem's message lists the call's arguments, the name among them.
		const error = new ContractFunctionExecutionError(
			new HttpRequestError({
				url: 'http://127.0.0.1:8545',
				details: 'fetch failed',
			}),
			{
				abi: TOKEN_URI_ABI,
				functionName: 'tokenURI',
				args: [ZERO_WORD, ZERO_WORD, 16, 'out of gas'],
			},
		);
		expect(error.message).toMatch(/out of gas/);
		expect(previewProblem(error)).not.toEqual(PREVIEW_TOO_LONG_MESSAGE);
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
			// the dev node (EDR) does not serve the fallback
			request: vi.fn(async () => {
				throw new MethodNotSupportedRpcError(
					new Error('Method eth_simulateV1 is not supported'),
				);
			}),
		} as unknown as PublicClient;
		const deployments = {
			contracts: {
				MeloBleepsTokenURI: {
					address: '0x0000000000000000000000000000000000000001',
					abi: TOKEN_URI_ABI,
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

/**
 * F30: the demo's node (reth v2.10.0) caps eth_call at 2^24 after Amsterdam
 * (EIP-8037), so every render runs out of gas there over eth_call, but not over
 * eth_simulateV1 without validation. Decided: eth_call first, eth_simulateV1
 * only when it runs out of gas.
 */
describe('renderTokenURI', () => {
	const renderer = {
		address: '0x4457C5d14A2bB906549379F50d2F341ffEd163e2',
		abi: TOKEN_URI_ABI,
	} as const;
	const args = [ZERO_WORD, ZERO_WORD, 16, 'a melody'] as const;
	const URI = 'data:application/json,{"name":"a melody"}';

	/** What reth answers an eth_call over its 2^24 cap, as viem throws it. */
	function rethOutOfGas(): ContractFunctionExecutionError {
		return new ContractFunctionExecutionError(
			new TransactionRejectedRpcError(
				new RpcRequestError({
					body: {method: 'eth_call'},
					error: {
						code: -32003,
						message: 'out of gas: gas required exceeds: 16777216',
					},
					url: 'https://sepolia.etherplay.io',
				}),
			),
			{abi: TOKEN_URI_ABI, functionName: 'tokenURI', args: [...args]},
		);
	}

	function simulated(call: object) {
		return [{number: '0x1', calls: [call]}];
	}

	function client(params: {
		readContract: () => Promise<unknown>;
		request?: (body: {method: string; params: unknown[]}) => Promise<unknown>;
	}) {
		const readContract = vi.fn(params.readContract);
		const request = vi.fn(
			params.request ??
				(async () => {
					throw new Error('eth_simulateV1 should not be called');
				}),
		);
		return {
			publicClient: {readContract, request} as unknown as PublicClient,
			readContract,
			request,
		};
	}

	it('renders over eth_call and stops there when it succeeds', async () => {
		const {publicClient, request} = client({readContract: async () => URI});
		await expect(renderTokenURI(publicClient, renderer, args)).resolves.toBe(
			URI,
		);
		expect(request).not.toHaveBeenCalled();
	});

	it('retries an out-of-gas eth_call through eth_simulateV1 and decodes its result', async () => {
		const returnData = encodeFunctionResult({
			abi: TOKEN_URI_ABI,
			functionName: 'tokenURI',
			result: URI,
		});
		const {publicClient, request} = client({
			readContract: async () => {
				throw rethOutOfGas();
			},
			request: async () =>
				simulated({
					status: '0x1',
					returnData,
					gasUsed: '0x2547000',
					logs: [],
				}),
		});
		await expect(renderTokenURI(publicClient, renderer, args)).resolves.toBe(
			URI,
		);
		expect(request).toHaveBeenCalledTimes(1);
		const [body] = request.mock.calls[0] as unknown as [
			{method: string; params: [Record<string, unknown>, string]},
		];
		expect(body.method).toBe('eth_simulateV1');
		const [options, block] = body.params;
		expect(block).toBe('latest');
		expect(options.validation).toBe(false);
		const blocks = options.blockStateCalls as {
			calls: {to: string; data: string; gas: string}[];
		}[];
		expect(blocks).toHaveLength(1);
		expect(blocks[0].calls).toHaveLength(1);
		expect(blocks[0].calls[0].to).toBe(renderer.address);
		expect(BigInt(blocks[0].calls[0].gas)).toBe(SIMULATE_GAS);
		expect(blocks[0].calls[0].data).toBe(
			encodeFunctionData({
				abi: TOKEN_URI_ABI,
				functionName: 'tokenURI',
				args: [...args],
			}),
		);
	});

	it('reports the ORIGINAL out of gas when the node does not serve eth_simulateV1 (EDR)', async () => {
		const original = rethOutOfGas();
		const {publicClient} = client({
			readContract: async () => {
				throw original;
			},
			request: async () => {
				throw new MethodNotSupportedRpcError(
					new Error('Method eth_simulateV1 is not supported'),
				);
			},
		});
		const failure = await renderTokenURI(publicClient, renderer, args).catch(
			(error: unknown) => error,
		);
		expect(failure).toBe(original);
		expect(previewProblem(failure)).toEqual(PREVIEW_TOO_LONG_MESSAGE);
	});

	it('shows the hint when the simulation also runs out of gas', async () => {
		const {publicClient} = client({
			readContract: async () => {
				throw rethOutOfGas();
			},
			request: async () =>
				simulated({
					status: '0x0',
					returnData: '0x',
					gasUsed: '0x5f5e100',
					logs: [],
					error: {
						code: -32015,
						message: 'out of gas: gas required exceeds: 100000000',
					},
				}),
		});
		const failure = await renderTokenURI(publicClient, renderer, args).catch(
			(error: unknown) => error,
		);
		expect(failure).toBeInstanceOf(SimulatedRenderError);
		expect(previewProblem(failure)).toEqual(PREVIEW_TOO_LONG_MESSAGE);
	});

	it("reports a simulated call's own failure with its words, without the hint", async () => {
		const {publicClient} = client({
			readContract: async () => {
				throw rethOutOfGas();
			},
			request: async () =>
				simulated({
					status: '0x0',
					returnData: '0x',
					gasUsed: '0x1',
					logs: [],
					error: {code: 3, message: 'execution reverted'},
				}),
		});
		const failure = await renderTokenURI(publicClient, renderer, args).catch(
			(error: unknown) => error,
		);
		expect(failure).toBeInstanceOf(SimulatedRenderError);
		expect(previewProblem(failure)).toBe('execution reverted');
	});

	it('passes a failure of the simulation request itself through, without the hint', async () => {
		const {publicClient} = client({
			readContract: async () => {
				throw rethOutOfGas();
			},
			request: async () => {
				throw new HttpRequestError({
					url: 'https://sepolia.etherplay.io',
					details: 'fetch failed',
				});
			},
		});
		const failure = await renderTokenURI(publicClient, renderer, args).catch(
			(error: unknown) => error,
		);
		expect(failure).toBeInstanceOf(HttpRequestError);
		expect(previewProblem(failure)).not.toEqual(PREVIEW_TOO_LONG_MESSAGE);
	});

	it('does not retry a revert', async () => {
		const revert = new ContractFunctionExecutionError(
			new ContractFunctionRevertedError({
				abi: TOKEN_URI_ABI,
				functionName: 'tokenURI',
				message: 'execution reverted',
			}),
			{abi: TOKEN_URI_ABI, functionName: 'tokenURI', args: [...args]},
		);
		const {publicClient, request} = client({
			readContract: async () => {
				throw revert;
			},
		});
		await expect(renderTokenURI(publicClient, renderer, args)).rejects.toBe(
			revert,
		);
		expect(request).not.toHaveBeenCalled();
	});

	it('does not retry any other eth_call failure', async () => {
		const network = new HttpRequestError({
			url: 'https://sepolia.etherplay.io',
			details: 'fetch failed',
		});
		const {publicClient, request} = client({
			readContract: async () => {
				throw network;
			},
		});
		await expect(renderTokenURI(publicClient, renderer, args)).rejects.toBe(
			network,
		);
		expect(request).not.toHaveBeenCalled();
	});
});

describe('isSimulateUnsupported', () => {
	it("knows the clients' and gateways' ways of saying so", () => {
		expect(
			isSimulateUnsupported(
				new MethodNotSupportedRpcError(
					new Error('Method eth_simulateV1 is not supported'),
				),
			),
		).toBe(true);
		expect(
			isSimulateUnsupported(
				new MethodNotFoundRpcError(new Error('the method does not exist')),
			),
		).toBe(true);
		expect(
			isSimulateUnsupported(
				new InvalidRequestRpcError(
					new Error('Unsupported method: eth_simulateV1 on ETH_SEPOLIA'),
				),
			),
		).toBe(true);
		expect(
			isSimulateUnsupported({code: -32601, message: 'method not found'}),
		).toBe(true);
		expect(
			isSimulateUnsupported(
				new UnsupportedProviderMethodError(new Error('eth_simulateV1')),
			),
		).toBe(true);
		expect(
			isSimulateUnsupported(
				new RpcRequestError({
					body: {method: 'eth_simulateV1'},
					error: {
						code: -32000,
						message: 'gas limit exceeds block gas limit',
					},
					url: 'https://x',
				}),
			),
		).toBe(true);
	});

	it('does not take a network failure for it', () => {
		expect(
			isSimulateUnsupported(
				new HttpRequestError({url: 'https://x', details: 'fetch failed'}),
			),
		).toBe(false);
		expect(isSimulateUnsupported(new Error('timeout'))).toBe(false);
	});

	it('does not take a refusal of the call for it', () => {
		expect(
			isSimulateUnsupported(
				new TransactionRejectedRpcError(
					new RpcRequestError({
						body: {method: 'eth_simulateV1'},
						error: {
							code: -32003,
							message: 'out of gas: gas required exceeds: 100000000',
						},
						url: 'https://x',
					}),
				),
			),
		).toBe(false);
	});
});
