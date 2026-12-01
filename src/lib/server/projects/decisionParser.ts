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

export interface RawDecisionRow {
	id: string;
	subjectId: string;
	retainedOptionId: string;
	rejected: string;
	rationale: string;
	reversibility: string;
	acceptedViolations: string;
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

	const acceptedViolationsFromDecision: Array<{ typedId: string; justification: string }> = JSON.parse(
		rawDecision.acceptedViolations || '[]'
	);
	const complianceEntry = acceptedViolationsFromDecision.find((v) =>
		v.typedId.startsWith('COMPLIANCE_STATUS:')
	);
	const portabilityEntry = acceptedViolationsFromDecision.find((v) =>
		v.typedId.startsWith('PORTABILITY:')
	);
	const decisionModeEntry = acceptedViolationsFromDecision.find((v) =>
		v.typedId.startsWith('DECISION_MODE:')
	);
	const realViolations = acceptedViolationsFromDecision.filter(
		(v) =>
			!v.typedId.startsWith('COMPLIANCE_STATUS:') &&
			!v.typedId.startsWith('PORTABILITY:') &&
			!v.typedId.startsWith('DECISION_MODE:')
	);
	const complianceStatus: 'Compliant' | 'Partially compliant' | 'Non-compliant' = complianceEntry
		? (complianceEntry.typedId.replace('COMPLIANCE_STATUS:', '') as any)
		: realViolations.length > 0
			? 'Partially compliant'
			: 'Compliant';
	const complianceRationale = complianceEntry?.justification || undefined;
	const portability: 'project_specific' | 'reusable_product_capability' | 'reusable_architecture_doctrine' =
		portabilityEntry
			? (portabilityEntry.typedId.replace('PORTABILITY:', '') as any)
			: 'project_specific';
	const decisionMode: 'standard' | 'fast_track' =
		decisionModeEntry?.typedId === 'DECISION_MODE:fast_track' ? 'fast_track' : 'standard';
	const fastTrackRationale = decisionModeEntry?.justification || undefined;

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
