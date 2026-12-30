import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The melody indexer the melody index reads (`./index.ts`), gathered by
 * `src/env.ts`: our own (etherfold), or else the subgraph it replaces. Both
 * empty disables melody listing, and the rest of the app works without it.
 *
 * STATIC, like every variable of this app. Kit 3 makes the built service
 * worker `import` `_app/env.js` once any public variable is dynamic, which a
 * worker registered as a classic script (`core/service-worker`) cannot do.
 */
export const variables = defineEnvVars({
	PUBLIC_MELODY_INDEXER_URL: {
		public: true,
		static: true,
		description:
			"The GraphQL URL of the melodies' etherfold indexer (`//:<port>/graphql` for this page's host); empty falls back to PUBLIC_SUBGRAPH_URL.",
	},
	PUBLIC_SUBGRAPH_URL: {
		public: true,
		static: true,
		description:
			"The melodies' subgraph (`//:<port>/...` for this page's host), used when PUBLIC_MELODY_INDEXER_URL is empty; both empty disables melody listing.",
	},
});
