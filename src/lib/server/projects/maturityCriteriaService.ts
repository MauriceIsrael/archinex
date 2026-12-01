import type { RequestEvent } from '@sveltejs/kit';
import { getActorFromEvent } from '$lib/server/projects/actorHelper';
import { ensureSubjectExists } from '$lib/server/projects/projectsDb';
import { computeSubjectMaturity } from '$lib/server/projects/maturitySelector';

type EnsureSubjectResult = Awaited<ReturnType<typeof ensureSubjectExists>>;

/**
 * Calcule le rapport de critères de maturité (L0–L5) pour un sujet via le sélecteur serveur unique (#386),
 * garantissant l'alignement strict entre `computeMaturity` et `computeMaturityCriteria`.
 */
export async function computeSubjectMaturityReport(params: {
	event: RequestEvent;
	projectId: string;
	subjectId: string;
	subject?: EnsureSubjectResult;
	mappedArguments?: unknown[];
	includeSemanticClassification?: boolean;
	includeFrameworks?: boolean;
}) {
	const { event, projectId, subjectId } = params;
	if (!params.subject) {
		await ensureSubjectExists(projectId, subjectId);
	}
	const actor = getActorFromEvent(event);

	const snapshot = await computeSubjectMaturity({
		projectId,
		subjectId,
		actor,
		includeSemanticClassification: params.includeSemanticClassification ?? true,
		includeFrameworks: params.includeFrameworks ?? true,
		syncDbIfDrifted: false
	});

	return {
		report: snapshot.criteriaReport,
		maturityResult: snapshot.maturityResult,
		level: snapshot.level,
		awaitingReview: snapshot.awaitingReview,
		isHubCutover: snapshot.isHubCutover,
		assertionEvent: snapshot.assertionEvent,
		snapshot
	};
}
