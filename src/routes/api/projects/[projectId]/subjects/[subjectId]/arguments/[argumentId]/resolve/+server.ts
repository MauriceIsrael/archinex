import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveArgument } from '$lib/server/projects/debateDb';
import { ResolveArgumentSchema } from '$lib/schemas/debateApiSchemas';
import { resolveProjectActor } from '$lib/server/projects/actorHelper';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { ConcurrencyConflictError } from '$lib/server/projects/projectsDb';
import { recomputeAndSyncSubjectMaturity } from '$lib/server/projects/maturitySelector';

export const PATCH: RequestHandler = async (event) => {
	const { params, request } = event;
	const { projectId, argumentId } = params;
	const auth = await authorizeProjectAccess(event, projectId);
	if (auth.error) return auth.error;
	const body = await request.json();
	const parsed = ResolveArgumentSchema.safeParse(body);

	if (!parsed.success) {
		return json({ message: 'Validation invalide', errors: parsed.error.format() }, { status: 400 });
	}

	const actor = await resolveProjectActor(event, projectId);

	try {
		const updated = await resolveArgument(
			argumentId,
			parsed.data,
			actor,
			true // Appelé par endpoint HTTP utilisateur (humain)
		);
		const maturity = await recomputeAndSyncSubjectMaturity(projectId, params.subjectId, actor);
		return json({
			...updated,
			subjectLevel: maturity.level,
			awaitingReview: maturity.awaitingReview,
			maturityResult: maturity.maturityResult
		});
	} catch (err: any) {
		if (err instanceof ConcurrencyConflictError) {
			return json(
				{
					message: 'Conflit de concurrence optimiste',
					entityType: err.entityType,
					entityId: err.entityId,
					currentVersion: err.currentVersion,
					expectedVersion: err.expectedVersion,
					currentData: err.currentData
				},
				{ status: 409 }
			);
		}
		return json({ message: err.message }, { status: 403 });
	}
};
