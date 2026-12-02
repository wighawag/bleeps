import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The booking service the sale books through (`./booking.ts`, handed the URL by
 * the `/bleeps/` page), gathered by `src/env.ts`: where buyers advertise their
 * purchase intent so two people do not spend gas on the same Bleep. Dev-only,
 * like the sale itself: empty means no booking, and minting still works.
 *
 * STATIC, like every variable of this app. Kit 3 makes the built service
 * worker `import` `_app/env.js` once any public variable is dynamic, which a
 * worker registered as a classic script (`core/service-worker`) cannot do.
 */
export const variables = defineEnvVars({
	PUBLIC_BOOKING_SERVICE_URL: {
		public: true,
		static: true,
		description: "The booking service's URL; empty means no booking.",
	},
});
