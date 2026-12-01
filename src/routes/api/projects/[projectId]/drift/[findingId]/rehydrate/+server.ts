import type { RequestHandler } from './$types';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { DriftRehydrateSchema } from '$lib/schemas/driftApiSchemas';
import { runDriftMutationRoute } from '$lib/server/edp/driftRouteHelper';
import { rehydrateAmendedSubjectEdp } from '$lib/server/edp/driftLifecycleService';
import { getProjectDriftOverview } from '$lib/server/edp/driftOverviewService';

export const POST: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;

	return runDriftMutationRoute(
		event,
		DriftRehydrateSchema,
		async (ctx, input) => {
			const result = await rehydrateAmendedSubjectEdp({
				projectId: ctx.projectId,
				findingId: ctx.findingId,
				actor: ctx.actor,
				amendedSubjectId: input.amendedSubjectId,
				dryRun: input.dryRun
			});
			const overview = await getProjectDriftOverview(ctx.projectId, { includeResolved: true });
			return { ...result, overview };
		},
		auth
	);
};
