import { json, type RequestEvent } from '@sveltejs/kit';
import type { ZodType } from 'zod';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { resolveProjectActor } from '$lib/server/projects/actorHelper';
import { isLlmDerivedMode } from '../../domain/edp/driftLifecycle.js';
import { InvariantViolationError, UnauthorizedRoleError } from './edpRepository.js';
import { DriftNotFoundError, type DriftLifecycleActor } from './driftLifecycleService.js';

export interface DriftRouteContext {
	projectId: string;
	findingId: string;
	actor: DriftLifecycleActor;
}

export async function runDriftMutationRoute<TInput>(
	event: RequestEvent,
	schema: ZodType<TInput>,
	handler: (ctx: DriftRouteContext, input: TInput) => Promise<Record<string, unknown>>,
	preAuth?: Awaited<ReturnType<typeof authorizeProjectAccess>>
): Promise<Response> {
	const projectId = event.params.projectId ?? '';
	const findingId = event.params.findingId ?? '';

	const auth = preAuth ?? (await authorizeProjectAccess(event, projectId));
	if (auth.error) return auth.error;

	const actorInfo = await resolveProjectActor(event, projectId);
	if (isLlmDerivedMode(actorInfo.productionMode)) {
		return json(
			{
				status: 'error',
				error:
					'Invariant #378 violé : toute résolution ou réhydratation de dérive d’origine `llm-derived` est strictement interdite.'
			},
			{ status: 422 }
		);
	}

	let rawBody: unknown;
	try {
		rawBody = await event.request.json();
	} catch {
		return json({ status: 'error', error: 'Corps JSON invalide.' }, { status: 400 });
	}

	const parsed = schema.safeParse(rawBody);
	if (!parsed.success) {
		return json(
			{
				status: 'error',
				error: parsed.error.issues[0]?.message || 'Charge utile invalide.',
				issues: parsed.error.issues
			},
			{ status: 400 }
		);
	}

	const ctx: DriftRouteContext = {
		projectId,
		findingId,
		actor: {
			userId: actorInfo.userId,
			role: actorInfo.role,
			productionMode: actorInfo.productionMode,
			domains: actorInfo.domains,
			userName: actorInfo.userName
		}
	};

	try {
		const payload = await handler(ctx, parsed.data);
		return json({ status: 'ok', ...payload });
	} catch (err: any) {
		if (err instanceof DriftNotFoundError) {
			return json({ status: 'error', error: err.message }, { status: 404 });
		}
		if (err instanceof UnauthorizedRoleError) {
			return json({ status: 'error', error: err.message }, { status: 403 });
		}
		if (err instanceof InvariantViolationError) {
			return json({ status: 'error', error: err.message }, { status: 422 });
		}
		return json(
			{ status: 'error', error: err?.message || 'Erreur lors du traitement de la dérive.' },
			{ status: 500 }
		);
	}
}
