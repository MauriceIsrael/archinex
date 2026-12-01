import { prisma } from '../prisma';
import type { Decision, DecisionComplianceCheck } from '$lib/domain/options';

export function parseDecisionComplianceCheck(
	raw: string | null | undefined
): DecisionComplianceCheck | undefined {
	if (!raw) return undefined;
	try {
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object') return undefined;
		if (!['checked', 'partial', 'not_checked'].includes(parsed.status)) return undefined;
		return {
			status: parsed.status,
			hubRevision: typeof parsed.hubRevision === 'string' ? parsed.hubRevision : null,
			checkedAt: typeof parsed.checkedAt === 'string' ? parsed.checkedAt : '',
			unassessedRuleIds: Array.isArray(parsed.unassessedRuleIds)
				? parsed.unassessedRuleIds.filter((id: unknown): id is string => typeof id === 'string')
				: [],
			frameworks: Array.isArray(parsed.frameworks)
				? parsed.frameworks.filter((fw: unknown): fw is string => typeof fw === 'string')
				: [],
			...(Array.isArray(parsed.coverageReserves) && parsed.coverageReserves.length > 0
				? {
						coverageReserves: parsed.coverageReserves
							.filter(
								(r: any) =>
									r &&
									typeof r === 'object' &&
									typeof r.frameworkId === 'string' &&
									['partial', 'missing', 'unknown'].includes(r.status)
							)
							.map((r: any) => ({
								frameworkId: r.frameworkId,
								...(typeof r.name === 'string' ? { name: r.name } : {}),
								status: r.status as 'partial' | 'missing' | 'unknown',
								...(typeof r.validatedCount === 'number' ? { validatedCount: r.validatedCount } : {}),
								...(typeof r.expectedCount === 'number' ? { expectedCount: r.expectedCount } : {}),
								hubRevision: typeof r.hubRevision === 'string' ? r.hubRevision : null
							}))
					}
				: {}),
			...(parsed.derogation && typeof parsed.derogation === 'object' && typeof parsed.derogation.reason === 'string'
				? {
						derogation: {
							reason: parsed.derogation.reason,
							acknowledgedAt: typeof parsed.derogation.acknowledgedAt === 'string' ? parsed.derogation.acknowledgedAt : '',
							...(typeof parsed.derogation.acknowledgedBy === 'string'
								? { acknowledgedBy: parsed.derogation.acknowledgedBy }
								: {})
						}
					}
				: {})
		};
	} catch {
		return undefined;
	}
}

import {
	extractDecisionMetadataFromViolations,
	type DecisionComplianceStatus,
	type DecisionMode,
	type DecisionPortability
} from './decisionMetadataMigration';

export interface RawDecisionRow {
	id: string;
	subjectId: string;
	retainedOptionId: string;
	rejected: string;
	rationale: string;
	reversibility: string;
	acceptedViolations: string;
	complianceStatus?: string | null;
	complianceRationale?: string | null;
	portability?: string | null;
	decisionMode?: string | null;
	fastTrackRationale?: string | null;
	complianceCheck?: string | null;
	kbCandidateIds: string;
	arbiterId: string;
	arbiterRole: string;
	decidedAt: Date;
	version: number;
}

/**
 * Vérifie qu'un événement `DECISION_ASSERTED` correspond bien à la révision courante de la décision.
 * Évite qu'une assertion antérieure à une révision de décision ne revalide silencieusement la nouvelle version (K16).
 */
export function isAssertionEventValidForDecision(
	event: { payload?: string | null; createdAt?: Date | string | null } | null | undefined,
	decision: { version: number; decidedAt: Date | string }
): boolean {
	if (!event) return false;
	if (typeof event.payload === 'string' && event.payload.trim().length > 0) {
		try {
			const parsed = JSON.parse(event.payload);
			if (parsed && typeof parsed.decisionVersion === 'number') {
				return parsed.decisionVersion === decision.version;
			}
		} catch {
			// fallback vers la comparaison temporelle ci-dessous
		}
	}
	if (event.createdAt) {
		const evTime = new Date(event.createdAt).getTime();
		const decTime = new Date(decision.decidedAt).getTime();
		if (Number.isFinite(evTime) && Number.isFinite(decTime)) {
			return evTime >= decTime;
		}
	}
	return true;
}

/**
 * Normalise une ligne Decision Prisma en objet Decision métier (avec assertion K16 éventuelle).
 */
export async function parseSubjectDecision(
	projectId: string,
	rawDecision: RawDecisionRow | null | undefined,
	assertionEventOverride?: { actorId: string; payload?: string | null; createdAt?: Date | string | null } | null
): Promise<{
	parsedDecision: Decision | null;
	acceptedViolationsFromDecision: Array<{ typedId: string; justification: string }>;
}> {
	if (!rawDecision) {
		return { parsedDecision: null, acceptedViolationsFromDecision: [] };
	}

	const extracted = extractDecisionMetadataFromViolations(rawDecision.acceptedViolations);
	const realViolations = extracted.realViolations;
	const acceptedViolationsFromDecision = realViolations;

	const complianceStatus: DecisionComplianceStatus =
		(rawDecision.complianceStatus as DecisionComplianceStatus | undefined) &&
		!(extracted.complianceStatus && rawDecision.complianceStatus === 'Compliant' && extracted.complianceStatus !== 'Compliant')
			? (rawDecision.complianceStatus as DecisionComplianceStatus)
			: extracted.complianceStatus
				? extracted.complianceStatus
				: realViolations.length > 0
					? 'Partially compliant'
					: 'Compliant';
	const complianceRationale =
		rawDecision.complianceRationale ?? extracted.complianceRationale ?? undefined;
	const portability: DecisionPortability =
		(rawDecision.portability as DecisionPortability | undefined) &&
		!(extracted.portability && rawDecision.portability === 'project_specific' && extracted.portability !== 'project_specific')
			? (rawDecision.portability as DecisionPortability)
			: extracted.portability ?? 'project_specific';
	const decisionMode: DecisionMode =
		rawDecision.decisionMode === 'fast_track'
			? 'fast_track'
			: extracted.decisionMode ?? 'standard';
	const fastTrackRationale =
		rawDecision.fastTrackRationale ?? extracted.fastTrackRationale ?? undefined;

	let assertedEvent: { actorId: string; payload?: string | null; createdAt?: Date | string | null } | null = null;
	if (assertionEventOverride !== undefined) {
		assertedEvent =
			assertionEventOverride && isAssertionEventValidForDecision(assertionEventOverride, rawDecision)
				? assertionEventOverride
				: null;
	} else {
		const candidates = await prisma.domainEvent.findMany({
			where: {
				projectId,
				entityType: 'decision',
				entityId: rawDecision.id,
				type: 'DECISION_ASSERTED'
			},
			orderBy: { createdAt: 'desc' },
			take: 20
		});
		assertedEvent = candidates.find((ev) => isAssertionEventValidForDecision(ev, rawDecision)) ?? null;
	}

	let validatedBy: string | undefined = assertedEvent?.actorId || undefined;
	if (assertedEvent && 'payload' in assertedEvent && typeof assertedEvent.payload === 'string') {
		try {
			const payload = JSON.parse(assertedEvent.payload || '{}');
			if (typeof payload.validatedBy === 'string' && payload.validatedBy.trim().length > 0) {
				validatedBy = payload.validatedBy;
			}
		} catch {
			// keep actorId fallback
		}
	}

	const complianceCheck = parseDecisionComplianceCheck(rawDecision.complianceCheck);

	return {
		acceptedViolationsFromDecision,
		parsedDecision: {
			id: rawDecision.id,
			subjectId: rawDecision.subjectId,
			retainedOptionId: rawDecision.retainedOptionId,
			rejected: JSON.parse(rawDecision.rejected || '[]'),
			rationale: rawDecision.rationale,
			reversibility: rawDecision.reversibility as any,
			complianceStatus,
			complianceRationale,
			portability,
			decisionMode,
			...(fastTrackRationale ? { fastTrackRationale } : {}),
			arbiterId: rawDecision.arbiterId,
			arbiterRole: rawDecision.arbiterRole,
			decidedAt: rawDecision.decidedAt.toISOString(),
			acceptedViolations: realViolations,
			...(complianceCheck ? { complianceCheck } : {}),
			kbCandidateIds: JSON.parse(rawDecision.kbCandidateIds || '[]'),
			validatedBy,
			version: rawDecision.version
		}
	};
}
