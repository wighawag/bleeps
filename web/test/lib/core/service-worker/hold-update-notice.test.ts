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

	function setupWithControllerChange(options: {
		controller?: unknown;
		waiting?: unknown;
		registerPromise?: Promise<ServiceWorkerRegistration>;
	}) {
		const swListeners: Record<string, (() => void)[]> = {};
		const reload = vi.fn();
		const registration = fakeRegistration(options.waiting ?? null);

		vi.stubGlobal('navigator', {
			serviceWorker: {
				controller:
					'controller' in options
						? options.controller
						: {scriptURL: 'https://example.com/service-worker.js'},
				addEventListener(type: string, fn: () => void) {
					(swListeners[type] ||= []).push(fn);
				},
				removeEventListener: vi.fn(),
				register: vi
					.fn()
					.mockReturnValue(
						options.registerPromise ?? Promise.resolve(registration),
					),
			},
		});
		vi.stubGlobal('location', {href: 'https://example.com/', reload});
		vi.stubGlobal('window', {
			location: {href: 'https://example.com/', reload},
			addEventListener: vi.fn(),
		});

		const sw = createServiceWorker({
			resolvePath: (path) => path,
			navigateTo: vi.fn(),
		});

		function fireControllerChange() {
			for (const fn of swListeners['controllerchange'] || []) fn();
		}

		return {sw, reload, registration, fireControllerChange};
	}

	it('defers controllerchange reload while held, then reloads directly once when accepted after release', async () => {
		const {sw, reload, fireControllerChange} = setupWithControllerChange({});
		sw.register();
		await flushMicrotasks();

		const release = sw.holdUpdateNotice();

		// Another tab clicked Reload: controllerchange fires while this tab is held.
		fireControllerChange();

		expect(reload).not.toHaveBeenCalled();
		expect(sw.updateAvailable).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		// Once the hold is released, the notice appears.
		release();
		expect(isUpdateAvailable(get(sw))).toBe(true);
		expect(reload).not.toHaveBeenCalled();

		// Clicking Reload reloads directly since registration.waiting is already null,
		// and a second click does not trigger a duplicate reload.
		sw.skipWaiting();
		sw.skipWaiting();
		expect(reload).toHaveBeenCalledTimes(1);

		sw.cleanup();
	});

	it('reloads immediately on controllerchange when not held', async () => {
		const {sw, reload, fireControllerChange} = setupWithControllerChange({});
		sw.register();
		await flushMicrotasks();

		fireControllerChange();

		expect(reload).toHaveBeenCalledTimes(1);
		sw.cleanup();
	});

	it('does not reload or flag an update on first-install controllerchange even while held', async () => {
		const {sw, reload, fireControllerChange} = setupWithControllerChange({
			controller: null,
		});
		const release = sw.holdUpdateNotice();
		sw.register();
		await flushMicrotasks();

		fireControllerChange();

		expect(reload).not.toHaveBeenCalled();
		expect(sw.updateAvailable).toBe(false);
		release();
		expect(isUpdateAvailable(get(sw))).toBe(false);
		sw.cleanup();
	});

	it('preserves a deferred controllerchange that fires while register() is still pending', async () => {
		let resolveRegister!: (reg: ServiceWorkerRegistration) => void;
		const registerPromise = new Promise<ServiceWorkerRegistration>((r) => {
			resolveRegister = r;
		});
		const {sw, reload, registration, fireControllerChange} =
			setupWithControllerChange({registerPromise});

		const release = sw.holdUpdateNotice();
		sw.register();

		fireControllerChange();
		expect(reload).not.toHaveBeenCalled();

		resolveRegister(registration);
		await flushMicrotasks();

		expect(sw.updateAvailable).toBe(true);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		release();
		expect(isUpdateAvailable(get(sw))).toBe(true);
		sw.cleanup();
	});

	it('reloads when skipWaiting() is explicitly called while held, and after hard reload with waiting worker', async () => {
		const waiting = {postMessage: vi.fn()};
		const {sw, reload, fireControllerChange} = setupWithControllerChange({
			controller: null,
			waiting,
		});
		const release = sw.holdUpdateNotice();
		sw.register();
		await flushMicrotasks();

		sw.skipWaiting();
		expect(waiting.postMessage).toHaveBeenCalledWith('skipWaiting');

		fireControllerChange();
		expect(reload).toHaveBeenCalledTimes(1);

		release();
		sw.cleanup();
	});

	it('dismissing a deferred controllerchange clears it, and a later controllerchange re-surfaces or reloads', async () => {
		const {sw, reload, fireControllerChange} = setupWithControllerChange({});
		sw.register();
		await flushMicrotasks();

		const release = sw.holdUpdateNotice();
		fireControllerChange();
		release();
		expect(isUpdateAvailable(get(sw))).toBe(true);

		sw.skip();
		expect(sw.updateAvailable).toBe(false);
		expect(isUpdateAvailable(get(sw))).toBe(false);

		// A subsequent version activating while held re-surfaces on release.
		const release2 = sw.holdUpdateNotice();
		fireControllerChange();
		expect(reload).not.toHaveBeenCalled();
		expect(sw.updateAvailable).toBe(true);
		release2();
		expect(isUpdateAvailable(get(sw))).toBe(true);

		// Unheld controllerchange reloads immediately.
		fireControllerChange();
		expect(reload).toHaveBeenCalledTimes(1);
		sw.cleanup();
	});
});
