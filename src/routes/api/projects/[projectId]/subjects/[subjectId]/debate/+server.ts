import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getLatestDebateRun } from '$lib/server/projects/debateDb';
import { orchestrateDebate, invokeSpecificAgent } from '$lib/server/agents/debateOrchestrator';
import { StartDebateSchema } from '$lib/schemas/debateApiSchemas';
import { getActorInfo } from '$lib/server/projects/actorHelper';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { computeSubjectMaturity } from '$lib/server/projects/maturitySelector';

export const GET: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;
	const { params } = event;

	const { subjectId } = params;

	try {
		const latest = await getLatestDebateRun(subjectId);
		return json(latest || { status: 'idle' });
	} catch (err: any) {
		return json({ message: err.message }, { status: 500 });
	}
};

export const POST: RequestHandler = async (event) => {
	const { params, request } = event;
	const { projectId, subjectId } = params;
	const auth = await authorizeProjectAccess(event, projectId);
	if (auth.error) return auth.error;
	let body: any = {};

	try {
		body = await request.json().catch(() => ({}));
	} catch {
		// Pas bloquant
	}

	const actor = getActorInfo(event);

	// Invocaton ciblée à la demande d'un seul agent (@challenger, @proposer, @verifier, @synthesizer)
	if (body.agentRole && typeof body.agentRole === 'string') {
		const validRoles = ['challenger', 'proposer', 'verifier', 'synthesizer'];
		if (!validRoles.includes(body.agentRole)) {
			return json(
				{ message: `Rôle d’agent invalide. Rôles autorisés : ${validRoles.join(', ')}` },
				{ status: 400 }
			);
		}

		try {
			const agentArgs = await invokeSpecificAgent(
				subjectId,
				body.agentRole as any,
				body.prompt || '',
				actor
			);
			const message =
				agentArgs.length === 0
					? body.agentRole === 'verifier'
						? "Le vérificateur n'a produit aucun constat : vérifiez que le sujet comporte au moins une option d'architecture et une règle doctrinale applicable (#base)."
						: `L'agent @${body.agentRole} n'a produit aucune contribution sur ce sujet.`
					: undefined;
			const maturity = await computeSubjectMaturity({
				projectId,
				subjectId,
				actor,
				includeSemanticClassification: false,
				includeFrameworks: false,
				syncDbIfDrifted: false
			});
			return json(
				{
					status: 'ok',
					arguments: agentArgs,
					subjectLevel: maturity.level,
					awaitingReview: maturity.awaitingReview,
					maturityResult: maturity.maturityResult,
					...(message ? { message } : {})
				},
				{ status: 201 }
			);
		} catch (err: any) {
			return json({ message: err.message }, { status: 400 });
		}
	}

	// Débat complet borné multi-agents (Proposer + Challenger + Synthesizer)
	let maxRounds = 3;
	const parsed = StartDebateSchema.safeParse(body);
	if (parsed.success) {
		maxRounds = parsed.data.maxRounds;
	}

	try {
		const result = await orchestrateDebate(subjectId, {
			maxRounds,
			actor
		});
		const maturity = await computeSubjectMaturity({
			projectId,
			subjectId,
			actor,
			includeSemanticClassification: false,
			includeFrameworks: false,
			syncDbIfDrifted: false
		});
		return json(
			{
				...result,
				subjectLevel: maturity.level,
				awaitingReview: maturity.awaitingReview,
				maturityResult: maturity.maturityResult
			},
			{ status: 201 }
		);
	} catch (err: any) {
		return json({ message: err.message }, { status: 400 });
	}
};
