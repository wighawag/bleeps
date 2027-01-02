import {afterEach, describe, expect, it, vi} from 'vitest';
import {get} from 'svelte/store';
import {createServiceWorker} from '../../../../src/lib/core/service-worker';
import {isUpdateAvailable} from '../../../../src/lib/core/notifications/view';

function fakeRegistration(waiting: unknown = null) {
	return {
		installing: null,
		waiting,
		active: null,
		update: vi.fn(),
		addEventListener: vi.fn(),
	} as unknown as ServiceWorkerRegistration;
}

function setup(registration: ServiceWorkerRegistration) {
	vi.stubGlobal('navigator', {
		serviceWorker: {
			controller: null,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			register: vi.fn().mockResolvedValue(registration),
		},
	});
	vi.stubGlobal('location', {href: 'https://example.com/'});
	return createServiceWorker({
		resolvePath: (path) => path,
		navigateTo: vi.fn(),
	});
}

async function flushMicrotasks() {
	await Promise.resolve();
	await Promise.resolve();
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('serviceWorker.holdUpdateNotice', () => {
	it('holds the notice when called before register() resolves and shows it on release', async () => {
		const waiting = {postMessage: vi.fn()};
		const sw = setup(fakeRegistration(waiting));

		const release = sw.holdUpdateNotice();
		expect(sw.updateNoticeHeld).toBe(true);

		sw.register();
		await flushMicrotasks();

		expect(sw.updateAvailable).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		release();
		expect(sw.updateNoticeHeld).toBe(false);
		expect(sw.updateAvailable).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(true);

		sw.cleanup();
	});

	it('ref-counts overlapping holds and ignores duplicate release calls', async () => {
		const waiting = {postMessage: vi.fn()};
		const sw = setup(fakeRegistration(waiting));

		sw.register();
		await flushMicrotasks();
		expect(isUpdateAvailable(get(sw))).toBe(true);

		const releaseA = sw.holdUpdateNotice();
		const releaseB = sw.holdUpdateNotice();
		expect(isUpdateAvailable(get(sw))).toBe(false);

		// Releasing A twice must not release B's hold.
		releaseA();
		releaseA();
		expect(sw.updateNoticeHeld).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		releaseB();
		expect(sw.updateNoticeHeld).toBe(false);
		expect(isUpdateAvailable(get(sw))).toBe(true);

		sw.cleanup();
	});

	it('keeps a dismissed update dismissed across subsequent holds', async () => {
		const waiting = {postMessage: vi.fn()};
		const sw = setup(fakeRegistration(waiting));

		sw.register();
		await flushMicrotasks();
		expect(isUpdateAvailable(get(sw))).toBe(true);

		sw.skip();
		expect(sw.updateAvailable).toBe(false);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		const release = sw.holdUpdateNotice();
		release();
		expect(sw.updateAvailable).toBe(false);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		sw.cleanup();
	});

	it('holds an update that arrives asynchronously via updatefound until released', async () => {
		const regListeners: Record<string, (() => void)[]> = {};
		const installingListeners: Record<string, (() => void)[]> = {};
		const installing = {
			state: 'installing',
			postMessage: vi.fn(),
			addEventListener(type: string, fn: () => void) {
				(installingListeners[type] ||= []).push(fn);
			},
		};
		const registration = {
			installing: null as unknown,
			waiting: null,
			active: null,
			update: vi.fn(),
			addEventListener(type: string, fn: () => void) {
				(regListeners[type] ||= []).push(fn);
			},
		} as unknown as ServiceWorkerRegistration;

		vi.stubGlobal('navigator', {
			serviceWorker: {
				controller: {scriptURL: 'https://example.com/service-worker.js'},
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				register: vi.fn().mockResolvedValue(registration),
			},
		});
		vi.stubGlobal('location', {href: 'https://example.com/'});
		const sw = createServiceWorker({
			resolvePath: (path) => path,
			navigateTo: vi.fn(),
		});

		sw.register();
		await flushMicrotasks();

		const release = sw.holdUpdateNotice();

		(registration as unknown as {installing: typeof installing}).installing =
			installing;
		for (const fn of regListeners['updatefound'] || []) fn();

		installing.state = 'installed';
		for (const fn of installingListeners['statechange'] || [])
			fn.call(installing);

		expect(sw.updateAvailable).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		release();
		expect(isUpdateAvailable(get(sw))).toBe(true);

		sw.cleanup();
	});

	it('shows the notice when a pre-register hold is released before register() resolves', async () => {
		const waiting = {postMessage: vi.fn()};
		const sw = setup(fakeRegistration(waiting));

		const release = sw.holdUpdateNotice();
		release();
		expect(sw.updateNoticeHeld).toBe(false);

		sw.register();
		await flushMicrotasks();

		expect(sw.updateAvailable).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(true);

		sw.cleanup();
	});
});
