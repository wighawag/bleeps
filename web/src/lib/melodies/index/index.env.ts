import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The melody indexer the melody index reads (`./index.ts`), gathered by
 * `src/env.ts`: a subgraph today; empty disables melody listing, and the rest
 * of the app works without it.
 *
 * STATIC, like every variable of this app. Kit 3 makes the built service
 * worker `import` `_app/env.js` once any public variable is dynamic, which a
 * worker registered as a classic script (`core/service-worker`) cannot do.
 */
export const variables = defineEnvVars({
	PUBLIC_SUBGRAPH_URL: {
		public: true,
		static: true,
		description:
			"The melody indexer's URL (`//:<port>/...` for this page's host); empty disables melody listing.",
	},
});
