import {test, expect, describe} from '../fixtures/test';

/**
 * THE EDITOR'S PREVIEW, AGAINST THE DEV NODE'S GAS ALLOWANCE.
 *
 * The preview renders the melody on chain (`MeloBleepsTokenURI.tokenURI` over
 * eth_call), and that costs gas in proportion to the speed: 33.1M for the
 * default tune at speed 16, 65.6M at speed 32. The e2e chain is the `local`
 * network, whose `transactionGasCap` of 50M models geth's default eth_call
 * allowance (docs/adr/0002-melobleeps-tokenuri-gas.md), so this suite holds
 * both sides of F25: the editor opens on a tune that renders on a standard
 * node, and a render the node refuses for its gas says what to do about it
 * rather than "Transaction ran out of gas".
 *
 * Renders take seconds on the dev node (it is single-threaded, and this is a
 * lot of EVM work), hence the generous timeouts.
 */
const RENDER_TIMEOUT = 90_000;

describe('Editor preview', () => {
	test('the default melody renders on chain', async ({page}) => {
		test.setTimeout(RENDER_TIMEOUT + 30_000);
		await page.goto('/editor');

		await expect(page.locator('audio')).toBeVisible({timeout: RENDER_TIMEOUT});
		await expect(page.getByText(/ran out of gas/i)).toHaveCount(0);
	});

	test('a render over the node gas allowance asks for a lower speed', async ({
		page,
	}) => {
		test.setTimeout(2 * RENDER_TIMEOUT + 30_000);
		await page.goto('/editor');
		// Let the default render settle first, so the failure below is the one
		// this test asked for.
		await expect(page.locator('audio')).toBeVisible({timeout: RENDER_TIMEOUT});

		await page.getByLabel('Speed').selectOption('32');

		await expect(
			page.getByText(/too long to render on this node/i),
		).toBeVisible({timeout: RENDER_TIMEOUT});
		await expect(page.getByText(/lower the speed/i)).toBeVisible();
	});
});
