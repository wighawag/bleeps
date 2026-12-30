import {test, expect, describe} from '../fixtures/test';

/**
 * A MELODY JUST MINTED, WHILE THE INDEXER HAS NOT READ IT YET.
 *
 * The melodies' indexer looks at the chain about once a minute, so between the
 * mint and the list there is a time when the chain has a melody the index does
 * not. The page has to say so: before, the melody left the page at the moment it
 * was minted, and "Yours" said none had been.
 *
 * The mint is real, on the e2e chain. The indexer is not running there, so its
 * answers are given here: first without the melody, then with it.
 */
describe('A minted melody', () => {
	// Sends a transaction, so it takes its own burner account.
	test.use({walletAccountIndex: 3});

	test('is announced until the index lists it', async ({connectedPage}) => {
		test.setTimeout(120_000);
		const page = connectedPage;
		const name = `late ${Date.now()}`;
		let rows: Record<string, unknown>[] = [];
		await page.route('**/graphql', (route) =>
			route.fulfill({
				headers: {'access-control-allow-origin': '*'},
				json: {data: {melody: rows}},
			}),
		);
		// a client-side navigation, as `goToContractsPage` makes and for its reason: a
		// full load straight after a send can lose the operation
		const open = (path: string) =>
			expect(async () => {
				await page.evaluate((to) => {
					const a = document.createElement('a');
					a.href = new URL(to, location.origin).href;
					document.body.appendChild(a);
					a.click();
					a.remove();
				}, path);
				await page.waitForURL(`**${path}`, {timeout: 3_000});
			}).toPass({timeout: 15_000});

		await open('/editor/');
		await page.locator('input[maxlength="32"]').fill(name);
		await page.getByRole('button', {name: 'Mint', exact: true}).click();
		await page
			.getByRole('dialog')
			.getByRole('button', {name: 'Mint', exact: true})
			.click();

		// recorded once broadcast, so not left before (as in pending-operation.e2e.ts)
		await expect(
			page.locator('[data-testid="pending-operations"]'),
		).toBeVisible({timeout: 30_000});

		await open('/me/');
		const announced = page.getByText(`${name} is minted.`);
		await expect(announced).toBeVisible({timeout: 45_000});
		await expect(
			page.getByText('You have not minted a melody yet.'),
		).toHaveCount(0);

		const word = `0x${'0'.repeat(64)}`;
		rows = [
			{
				id: '1',
				name,
				owner: '0x0000000000000000000000000000000000000001',
				creator: '0x0000000000000000000000000000000000000001',
				data1: word,
				data2: word,
				speed: 16,
				reserveTimestamp: 1_700_000_000,
				revealTimestamp: 1_700_000_000,
				mintTimestamp: 1_700_000_000,
			},
		];
		await expect(page.getByRole('button', {name: `Play ${name}`})).toBeVisible({
			timeout: 20_000,
		});
		await expect(announced).toHaveCount(0);
	});
});
