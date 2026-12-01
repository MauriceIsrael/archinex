import type { RequestHandler } from './$types';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { DriftResolveSchema, type DriftResolvePayload } from '$lib/schemas/driftApiSchemas';
import { runDriftMutationRoute, type DriftRouteContext } from '$lib/server/edp/driftRouteHelper';
import {
	amendDriftFinding,
	remediateDriftFinding,
	waiveDriftFinding
} from '$lib/server/edp/driftLifecycleService';
import { getProjectDriftOverview } from '$lib/server/edp/driftOverviewService';

type ResolutionAction = DriftResolvePayload['resolution'];

const RESOLUTION_HANDLERS: Record<
	ResolutionAction,
	(ctx: DriftRouteContext, input: any) => Promise<Record<string, unknown>>
> = {
	remediated: async (ctx, input) => {
		const res = await remediateDriftFinding({
			projectId: ctx.projectId,
			findingId: ctx.findingId,
			actor: ctx.actor,
			reason: input.reason
		});
		const overview = await getProjectDriftOverview(ctx.projectId, { includeResolved: true });
		return { ...res, overview };
	},
	amended: async (ctx, input) => {
		const res = await amendDriftFinding({
			projectId: ctx.projectId,
			findingId: ctx.findingId,
			actor: ctx.actor,
			reason: input.reason,
			slotId: input.slotId,
			subjectTitle: input.subjectTitle
		});
		const overview = await getProjectDriftOverview(ctx.projectId, { includeResolved: true });
		return { ...res, overview };
	},
	waived: async (ctx, input) => {
		const res = await waiveDriftFinding({
			projectId: ctx.projectId,
			findingId: ctx.findingId,
			actor: ctx.actor,
			reason: input.reason,
			expiresAt: input.expiresAt
		});
		const overview = await getProjectDriftOverview(ctx.projectId, { includeResolved: true });
		return { ...res, overview };
	}
};

export const POST: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;

	return runDriftMutationRoute(
		event,
		DriftResolveSchema,
		async (ctx, input) => {
			const handler = RESOLUTION_HANDLERS[input.resolution];
			return handler(ctx, input);
		},
		auth
	);
};
