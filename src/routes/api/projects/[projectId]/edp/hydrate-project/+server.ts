import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { hydrateAndVerifyProject } from '$lib/server/edp/projectWideHydration';
import type { LldHydrationOverrides } from '$lib/server/edp/refinementCoverage';

export const POST: RequestHandler = async (event) => {
	const projectId = event.params.projectId;
	const auth = await authorizeProjectAccess(event, projectId);
	if (auth.error) return auth.error;

	let body: Record<string, unknown> = {};
	try {
		body = await event.request.json();
	} catch {
		body = {};
	}

	try {
		const result = await hydrateAndVerifyProject(projectId, {
			overrides: (body.overrides as LldHydrationOverrides | undefined) || undefined,
			dryRun: body.dryRun === true
		});

		return json(result, { status: 200 });
	} catch (err) {
		console.error('[edp/hydrate-project] Erreur lors de l’hydratation globale :', err);
		const message =
			err instanceof Error && err.message
				? err.message
				: 'Erreur interne lors de l’hydratation globale.';
		return json({ success: false, error: message }, { status: 500 });
	}
};
