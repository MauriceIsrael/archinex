import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ensureSubjectExists } from '$lib/server/projects/projectsDb';
import {
	listTradeOffs
} from '$lib/server/projects/optionsDb';
import { computeSubjectMaturityReport } from '$lib/server/projects/maturityCriteriaService';
import { resolveSubjectRequirements } from '$lib/server/projects/requirementsDb';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { prisma } from '$lib/server/prisma';
import { hydrateDriftFindingLifecycleRow } from '$lib/server/edp/driftLifecycleService';

const DRIFT_EVENT_TYPES = [
	'DRIFT_DETECTED',
	'EDP_MARKED_STALE',
	'DRIFT_WAIVER_EXPIRED',
	'DRIFT_REMEDIATED',
	'DRIFT_WAIVED',
	'DRIFT_AMENDMENT_INITIATED',
	'DRIFT_AMENDED_CLOSED',
	'EDP_REHYDRATED_FROM_AMENDMENT',
	'DECISION_SUPERSEDED'
];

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

		const [tradeOffs, maturityData, subjectRequirements, subjectFindings, subjectEdps] = await Promise.all([
			listTradeOffs(subjectId),
			computeSubjectMaturityReport({
				event,
				projectId,
				subjectId,
				subject,
				includeFrameworks: false,
				includeSemanticClassification: false
			}),
			resolveSubjectRequirements(projectId, subject.requirementRefs),
			prisma.driftFinding.findMany({
				where: {
					projectId,
					OR: [{ subjectId }, { amendedSubjectId: subjectId }]
				},
				orderBy: { lastSeenAt: 'desc' }
			}),
			prisma.executableDecisionPackage.findMany({
				where: {
					subjectId,
					status: { not: 'retracted' }
				},
				orderBy: { revision: 'desc' },
				select: {
					id: true,
					decisionId: true,
					revision: true,
					status: true,
					staleReason: true,
					updatedAt: true
				}
			})
		]);

		const { snapshot } = maturityData;

		const entityIds = Array.from(
			new Set(
				[
					subjectId,
					snapshot.decision?.id,
					...subjectEdps.map((e) => e.id),
					...subjectFindings.map((f) => f.id)
				].filter((v): v is string => Boolean(v))
			)
		);

		const driftEventRows =
			entityIds.length > 0
				? await prisma.domainEvent.findMany({
						where: {
							projectId,
							entityId: { in: entityIds },
							type: { in: DRIFT_EVENT_TYPES }
						},
						orderBy: { createdAt: 'desc' },
						take: 20
					})
				: [];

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
			requirementsDossierPresent: subjectRequirements.dossierPresent,
			driftAlerts: {
				findings: subjectFindings.map(hydrateDriftFindingLifecycleRow),
				staleEdps: subjectEdps
					.filter((e) => e.status === 'stale')
					.map((e) => ({
						id: e.id,
						decisionId: e.decisionId,
						revision: e.revision,
						status: e.status,
						staleReason: e.staleReason ?? null,
						updatedAt: e.updatedAt instanceof Date ? e.updatedAt.toISOString() : String(e.updatedAt)
					}))
			},
			driftEvents: driftEventRows.map((ev) => ({
				id: ev.id,
				type: ev.type,
				entityType: ev.entityType,
				entityId: ev.entityId,
				actorId: ev.actorId,
				actorRole: ev.actorRole,
				createdAt: ev.createdAt instanceof Date ? ev.createdAt.toISOString() : String(ev.createdAt),
				payload: (() => {
					try {
						return JSON.parse(ev.payload || '{}');
					} catch {
						return {};
					}
				})()
			}))
		});
	} catch (err: any) {
		console.error('[API Workbench] Erreur :', err);
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};
