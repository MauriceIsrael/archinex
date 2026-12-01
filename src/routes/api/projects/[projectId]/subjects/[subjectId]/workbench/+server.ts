import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ensureSubjectExists } from '$lib/server/projects/projectsDb';
import { listArguments } from '$lib/server/projects/debateDb';
import {
	listCriteria,
	listEvaluations,
	listOptions,
	listTradeOffs
} from '$lib/server/projects/optionsDb';
import { parseSubjectDecision } from '$lib/server/projects/arbitrationDb';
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
 * Regroupe en une seule requête HTTP les données locales SQLite/Prisma sans bloquer sur LLMOps.
 */
export const GET: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;

	const { projectId, subjectId } = event.params;

	try {
		const subject = await ensureSubjectExists(projectId, subjectId);

		const [
			args,
			options,
			criteria,
			evaluations,
			tradeOffs,
			maturityData,
			subjectRequirements,
			subjectFindings,
			subjectEdps
		] = await Promise.all([
			listArguments(subjectId),
			listOptions(subjectId),
			listCriteria(subjectId),
			listEvaluations(subjectId),
			listTradeOffs(subjectId),
			computeSubjectMaturityReport({ event, projectId, subjectId, subject }),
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

		const entityIds = Array.from(
			new Set(
				[
					subjectId,
					subject.decision?.id,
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

		const { parsedDecision } = await parseSubjectDecision(
			projectId,
			subject.decision,
			maturityData.assertionEvent
		);

		return json({
			subject: {
				id: subject.id,
				maturityLevel: subject.maturityLevel,
				deliberationStatus: subject.deliberationStatus,
				singleOptionRationale: subject.singleOptionRationale,
				version: subject.version
			},
			arguments: args,
			options,
			criteria,
			evaluations,
			tradeOffs,
			decision: parsedDecision,
			criteriaReport: maturityData.report,
			isHubCutover: maturityData.isHubCutover,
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
