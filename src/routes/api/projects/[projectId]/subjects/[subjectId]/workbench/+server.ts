import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ensureSubjectExists } from '$lib/server/projects/projectsDb';
import {
	listTradeOffs
} from '$lib/server/projects/optionsDb';
import { computeSubjectMaturityReport } from '$lib/server/projects/maturityCriteriaService';
import { resolveSubjectRequirements } from '$lib/server/projects/requirementsDb';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';

/**
 * Endpoint agrégé pour le chargement rapide de l'espace sujet en phase délibération.
 * Regroupe en une seule requête HTTP les données locales SQLite/Prisma sans bloquer sur LLMOps,
 * avec le sélecteur de maturité serveur unique (#386).
 */
export const GET: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;

	const { projectId, subjectId } = event.params;

	try {
		const subject = await ensureSubjectExists(projectId, subjectId);

		const [tradeOffs, maturityData, subjectRequirements] = await Promise.all([
			listTradeOffs(subjectId),
			computeSubjectMaturityReport({
				event,
				projectId,
				subjectId,
				subject,
				includeFrameworks: false,
				includeSemanticClassification: false
			}),
			resolveSubjectRequirements(projectId, subject.requirementRefs)
		]);

		const { snapshot } = maturityData;

		return json({
			subject: {
				id: subject.id,
				maturityLevel: snapshot.level,
				awaitingReview: snapshot.awaitingReview,
				deliberationStatus: snapshot.awaitingReview ? 'awaiting_review' : subject.deliberationStatus,
				singleOptionRationale: subject.singleOptionRationale,
				version: snapshot.subjectVersion
			},
			arguments: snapshot.arguments,
			options: snapshot.options,
			criteria: snapshot.criteria,
			evaluations: snapshot.evaluations,
			tradeOffs,
			decision: snapshot.decision,
			maturityResult: snapshot.maturityResult,
			criteriaReport: snapshot.criteriaReport,
			isHubCutover: snapshot.isHubCutover,
			requirements: subjectRequirements.items,
			requirementsUnresolvedRefs: subjectRequirements.unresolvedRefs,
			requirementsDossierPresent: subjectRequirements.dossierPresent
		});
	} catch (err: any) {
		console.error('[API Workbench] Erreur :', err);
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};
