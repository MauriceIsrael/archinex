import { prisma } from '../prisma';
import { stripMetadataFromAcceptedViolations } from './decisionMetadataMigration';
import { type MaturityComputationResult, type MaturityBlocker } from '$lib/domain/maturityRules';
import type { MaturityTransitionsReport } from '$lib/domain/maturityCriteria';
import type { MaturityLevel } from '$lib/types/epistemic';
import { type MaturityArgumentSemanticClass } from '../similarity/maturitySemanticClassifier';
import { getProjectFrameworks } from './frameworksDb';
import { checkSubjectCompliance, getApplicableFrameworks } from '../compliance/complianceService';
import type { ActorInfo } from './projectsDb';
import { parseDecisionComplianceCheck, parseSubjectDecision } from './decisionParser';
import { computeSubjectMaturity } from './maturitySelector';
import {
	canDecideAlone,
	type Criterion,
	type Option,
	type OptionEvaluation,
	type Decision,
	type DecisionComplianceCheck
} from '$lib/domain/options';
import type { Argument } from '$lib/domain/debate';

export { parseDecisionComplianceCheck, parseSubjectDecision };

export class MaturityUnreadyError extends Error {
	statusCode = 422;
	blockers: MaturityBlocker[];

	constructor(blockers: MaturityBlocker[]) {
		const details =
			blockers.length > 0
				? blockers.map((b) => b.message).join(' | ')
				: 'Le sujet ne remplit pas encore les conditions d’arbitrage (vérifiez son cadrage et son statut de scellement).';
		super(
			blockers.length > 0
				? `Le sujet n'est pas mûr pour l'arbitrage opposable (${blockers.length} blocage(s) actif(s)) : ${details}`
				: details
		);
		this.name = 'MaturityUnreadyError';
		this.blockers = blockers;
	}
}

export class UnauthorizedArbitrationError extends Error {
	statusCode = 403;

	constructor(message: string) {
		super(message);
		this.name = 'UnauthorizedArbitrationError';
	}
}

export interface CreateDecisionInput {
	retainedOptionId: string;
	rejected: Array<{ optionId: string; reason: string }>;
	rationale: string;
	reversibility: 'reversible' | 'costly' | 'irreversible';
	complianceStatus?: 'Compliant' | 'Partially compliant' | 'Non-compliant';
	complianceRationale?: string;
	portability?: 'project_specific' | 'reusable_product_capability' | 'reusable_architecture_doctrine';
	acceptedViolations?: Array<{ typedId: string; justification: string }>;
	/** Dérogation explicite de l'arbitre permettant de trancher malgré une vérification KB incomplète (partial ou not_checked). */
	complianceCheckDerogation?: {
		acknowledged: boolean;
		reason: string;
	};
	/** Active le mode Fast-Track G3 (décision directe motivée sans option homme de paille ni matrice complète, #442). */
	fastTrack?: boolean;
	/** Justification explicite du recours au mode Fast-Track G3 (#442). */
	fastTrackRationale?: string;
}

/**
 * Règle d'autorisation Casbin / RBAC :
 * Seul un domain_expert dont domains contient subject.domain, ou le lead_architect, peut arbitrer.
 */
export function canArbitrateSubject(actor: ActorInfo, subjectDomain?: string | null): boolean {
	const normalizedRole = (actor.role || '').toLowerCase().replace(/\s+/g, '_');
	if (normalizedRole === 'lead_architect') {
		return true;
	}

	if (
		normalizedRole === 'domain_expert' ||
		normalizedRole === 'domain_architect' ||
		normalizedRole === 'infra_expert_architect' ||
		normalizedRole === 'security_architect' ||
		normalizedRole === 'network_architect' ||
		normalizedRole === 'cloud_architect' ||
		normalizedRole === 'data_architect'
	) {
		if (!subjectDomain || subjectDomain.trim() === '' || subjectDomain === 'general') {
			return true;
		}
		const userDomains = (actor.domains || []).map((d) => d.toLowerCase());
		return userDomains.includes(subjectDomain.toLowerCase());
	}

	return false;
}

/**
 * Récupère le contexte complet et évalue la maturité calculée d'un sujet via le sélecteur serveur unique (#386).
 */
export async function getSubjectArbitrationContext(
	subjectId: string,
	actor?: ActorInfo
): Promise<{
	subject: any;
	criteria: Criterion[];
	options: Option[];
	evaluations: OptionEvaluation[];
	arguments: Argument[];
	level: MaturityLevel;
	awaitingReview: boolean;
	isHubCutover: boolean;
	maturityResult: MaturityComputationResult;
	criteriaReport: MaturityTransitionsReport;
	decision: Decision | null;
	semanticClassification?: Record<string, MaturityArgumentSemanticClass>;
}> {
	const subject = await prisma.subject.findUnique({
		where: { id: subjectId },
		include: {
			criteria: true,
			options: {
				include: {
					evaluations: true
				}
			},
			arguments: true,
			questions: true,
			decision: true,
			draft: { select: { detailedSpec: true } }
		}
	});

	if (!subject) {
		throw new Error(`Sujet introuvable : ${subjectId}`);
	}

	const snapshot = await computeSubjectMaturity({
		projectId: subject.projectId,
		subjectId: subject.id,
		subject,
		actor,
		includeSemanticClassification: true,
		includeFrameworks: true,
		syncDbIfDrifted: false
	});

	return {
		subject,
		criteria: snapshot.criteria,
		options: snapshot.options,
		evaluations: snapshot.evaluations,
		arguments: snapshot.arguments,
		level: snapshot.level,
		awaitingReview: snapshot.awaitingReview,
		isHubCutover: snapshot.isHubCutover,
		maturityResult: snapshot.maturityResult,
		criteriaReport: snapshot.criteriaReport,
		decision: snapshot.decision,
		semanticClassification: snapshot.semanticClassification
	};
}

/**
 * Arbitre formellement un sujet d'architecture (Porte G3).
 */
export async function recordArbitrationDecision(
	subjectId: string,
	data: CreateDecisionInput,
	actor: ActorInfo
): Promise<Decision> {
	// Invariant II : Une décision est toujours rédigée par un humain
	if (actor.productionMode === 'llm-derived') {
		throw new Error(
			"Invariant II violé : Une décision d'arbitrage opposable doit obligatoirement être human-authored."
		);
	}

	const ctx = await getSubjectArbitrationContext(subjectId);
	const subject = ctx.subject;

	// Vérification de l'habilitation
	if (!canArbitrateSubject(actor, subject.domain)) {
		throw new UnauthorizedArbitrationError(
			`L'acteur ${actor.userId} (${actor.role}) n'a pas les droits pour arbitrer le domaine "${subject.domain}". Seul le Lead Architect ou un expert du domaine peut trancher.`
		);
	}

	// Évaluation de l'arbitrabilité via le sélecteur serveur unique avec les dispenses de violations soumises (et mode Fast-Track G3 éventuel, #442)
	const effectiveFastTrackRationale = data.fastTrack
		? (data.fastTrackRationale?.trim() || data.rationale.trim())
		: undefined;
	const projectFrameworks = (await getProjectFrameworks(subject.projectId)).frameworks;
	const readinessSnapshot = await computeSubjectMaturity({
		projectId: subject.projectId,
		subjectId: subject.id,
		subject,
		actor,
		allowRevision: true,
		fastTrack: Boolean(data.fastTrack),
		fastTrackRationale: effectiveFastTrackRationale,
		acceptedViolationsOverride: data.acceptedViolations || [],
		syncDbIfDrifted: false
	});
	const readinessWithViolations = readinessSnapshot.maturityResult;

	if (!readinessWithViolations.readyForArbitration) {
		throw new MaturityUnreadyError(readinessWithViolations.blockers);
	}

	// Vérification que l'option retenue existe avant le contrôle réglementaire
	const retained = ctx.options.find((o) => o.id === data.retainedOptionId);
	if (!retained) {
		throw new Error(`L'option retenue ${data.retainedOptionId} est inconnue sur ce sujet.`);
	}

	// Conformité réglementaire de l'option retenue (LLMOps) — ÉCHEC FERMÉ (fail-closed) :
	// - Une clause validée par l'expert déclarant l'option non conforme bloque, sauf écart accepté et justifié.
	// - Si le Hub KB est injoignable (not_checked) ou laisse des règles non évaluées (partial), la décision est
	//   refusée sauf dérogation explicite motivée de l'arbitre (« décision sans vérification KB complète »).
	let compliance: Awaited<ReturnType<typeof checkSubjectCompliance>>;
	try {
		compliance = await checkSubjectCompliance(subject.projectId, subjectId, [data.retainedOptionId]);
	} catch {
		const fallbackFrameworks = await getApplicableFrameworks(subject.projectId).catch(() => []);
		compliance = {
			frameworks: fallbackFrameworks,
			offline: true,
			violations: [],
			unassessedCount: 0,
			unassessedRuleIds: [],
			hubRevision: null,
			checkedAt: new Date().toISOString(),
			checkStatus: 'not_checked',
			coverageWarnings: []
		};
	}

	const acceptedIds = new Set((data.acceptedViolations || []).map((v) => v.typedId));
	const blockingViolations = (compliance.violations ?? []).filter((v) => v.validated && !acceptedIds.has(v.typedId));
	if (blockingViolations.length > 0) {
		throw new MaturityUnreadyError(
			blockingViolations.map((v) => ({
				code: 'UNRESOLVED_VIOLATION' as const,
				message: `Option retenue non conforme à ${v.typedId} : ${v.message} Pour trancher malgré tout, acceptez l'écart en le justifiant.`,
				targetId: v.typedId
			}))
		);
	}

	const decidedAt = new Date();
	const coverageReserves = projectFrameworks
		.filter((fw): fw is typeof fw & { status: 'partial' | 'missing' | 'unknown' } => fw.status !== 'covered')
		.map((fw) => ({
			frameworkId: fw.frameworkId,
			...(fw.name ? { name: fw.name } : {}),
			status: fw.status,
			...(fw.validatedCount !== undefined ? { validatedCount: fw.validatedCount } : {}),
			...(fw.expectedCount !== undefined ? { expectedCount: fw.expectedCount } : {}),
			hubRevision: compliance.hubRevision
		}));

	const complianceCheckRecord: DecisionComplianceCheck = {
		status: compliance.checkStatus,
		hubRevision: compliance.hubRevision,
		checkedAt: compliance.checkedAt,
		unassessedRuleIds: compliance.unassessedRuleIds,
		frameworks: compliance.frameworks,
		...(coverageReserves.length > 0 ? { coverageReserves } : {})
	};

	if (complianceCheckRecord.status === 'not_checked' || complianceCheckRecord.status === 'partial') {
		const derogation = data.complianceCheckDerogation;
		const derogationReason = derogation?.reason?.trim() || '';
		if (!derogation?.acknowledged || derogationReason.length < 5) {
			const detailMessage =
				complianceCheckRecord.status === 'not_checked'
					? 'Vérification réglementaire KB impossible (Hub LLMOps injoignable ou hors ligne). Impossible de trancher sans dérogation explicite motivée (« décision sans vérification KB complète »).'
					: `Vérification réglementaire KB incomplète (${complianceCheckRecord.unassessedRuleIds.length || compliance.unassessedCount} règle(s) non évaluée(s)${complianceCheckRecord.unassessedRuleIds.length > 0 ? ` : ${complianceCheckRecord.unassessedRuleIds.join(', ')}` : ''}). Impossible de trancher sans dérogation explicite motivée (« décision sans vérification KB complète »).`;
			throw new MaturityUnreadyError([
				{
					code: 'COMPLIANCE_CHECK_INCOMPLETE',
					message: detailMessage,
					targetId: complianceCheckRecord.status
				}
			]);
		}
		complianceCheckRecord.derogation = {
			reason: derogationReason,
			acknowledgedAt: decidedAt.toISOString(),
			acknowledgedBy: actor.userId
		};
	}

	const decisionId = `dec-${subjectId}-${Date.now()}`;
	const decidesAlone = canDecideAlone(actor.role);

	// #387 : `acceptedViolations` ne contient strictement que des violations réellement acceptées ;
	// les métadonnées (`complianceStatus`, `complianceRationale`, `portability`, `decisionMode`, `fastTrackRationale`)
	// sont persistées dans leurs colonnes dédiées sur `Decision`.
	const violationsToStore = stripMetadataFromAcceptedViolations(data.acceptedViolations || []);
	const storedComplianceStatus =
		data.complianceStatus || (violationsToStore.length > 0 ? 'Partially compliant' : 'Compliant');
	const storedComplianceRationale = data.complianceRationale?.trim() ? data.complianceRationale : null;
	const storedPortability = data.portability || 'project_specific';
	const storedDecisionMode = data.fastTrack ? 'fast_track' : 'standard';
	const storedFastTrackRationale =
		data.fastTrack && effectiveFastTrackRationale ? effectiveFastTrackRationale : null;

	const created = await prisma.$transaction(async (tx) => {
		// 1. Enregistrement de la décision
		const decisionRecord = await tx.decision.upsert({
			where: { subjectId },
			create: {
				id: decisionId,
				subjectId,
				retainedOptionId: data.retainedOptionId,
				rejected: JSON.stringify(data.rejected),
				rationale: data.rationale,
				reversibility: data.reversibility,
				arbiterId: actor.userId,
				arbiterRole: actor.role,
				decidedAt,
				acceptedViolations: JSON.stringify(violationsToStore),
				complianceStatus: storedComplianceStatus,
				complianceRationale: storedComplianceRationale,
				portability: storedPortability,
				decisionMode: storedDecisionMode,
				fastTrackRationale: storedFastTrackRationale,
				complianceCheck: JSON.stringify(complianceCheckRecord),
				kbCandidateIds: '[]',
				version: 1
			},
			update: {
				retainedOptionId: data.retainedOptionId,
				rejected: JSON.stringify(data.rejected),
				rationale: data.rationale,
				reversibility: data.reversibility,
				arbiterId: actor.userId,
				arbiterRole: actor.role,
				decidedAt,
				acceptedViolations: JSON.stringify(violationsToStore),
				complianceStatus: storedComplianceStatus,
				complianceRationale: storedComplianceRationale,
				portability: storedPortability,
				decisionMode: storedDecisionMode,
				fastTrackRationale: storedFastTrackRationale,
				complianceCheck: JSON.stringify(complianceCheckRecord),
				version: { increment: 1 }
			}
		});

		// 2. Mise à jour des statuts des options (rétrograde toute ancienne option retenue en cas de ré-arbitrage)
		await tx.option.updateMany({
			where: {
				subjectId,
				id: { not: data.retainedOptionId },
				status: 'retained'
			},
			data: { status: 'rejected', version: { increment: 1 } }
		});

		await tx.option.update({
			where: { id: data.retainedOptionId },
			data: { status: 'retained', version: { increment: 1 } }
		});

		for (const rej of data.rejected) {
			await tx.option.updateMany({
				where: { id: rej.optionId, subjectId },
				data: { status: 'rejected', version: { increment: 1 } }
			});
		}

		// 3. Maturité : le Lead Architect décide seul (L3) ; sinon la décision attend la revue d'un décideur distinct.
		await tx.subject.update({
			where: { id: subjectId },
			data: {
				...(decidesAlone
					? { maturityLevel: 'L3_decided', deliberationStatus: 'arbitrated' }
					: { maturityLevel: 'L2_decomposed', deliberationStatus: 'awaiting_review' }),
				...(data.fastTrack && effectiveFastTrackRationale && !subject.singleOptionRationale
					? { singleOptionRationale: effectiveFastTrackRationale }
					: {}),
				version: { increment: 1 }
			}
		});

		// 4. Invariant II : un humain a tranché, les énoncés dérivés deviennent llm-proposed-human-approved
		await tx.statement.updateMany({
			where: {
				subjectId,
				productionMode: 'llm-derived'
			},
			data: {
				productionMode: 'llm-proposed-human-approved',
				subjectLevel: decidesAlone ? 'L3_decided' : 'L2_decomposed',
				version: { increment: 1 }
			}
		});

		// 5. Enregistrement de l'événement de domaine
		await tx.domainEvent.create({
			data: {
				projectId: subject.projectId,
				entityType: 'subject',
				entityId: subjectId,
				type: 'ARBITRATED',
				actorId: actor.userId,
				actorRole: actor.role,
				productionMode: actor.productionMode || 'human-authored',
				payload: JSON.stringify({
					decisionId: decisionRecord.id,
					retainedOptionId: data.retainedOptionId,
					arbiter: { id: actor.userId, role: actor.role },
					reversibility: data.reversibility,
					rationale: data.rationale,
					complianceCheck: complianceCheckRecord,
					awaitingReview: !decidesAlone
				})
			}
		});

		return decisionRecord;
	});

	return {
		id: created.id,
		subjectId: created.subjectId,
		retainedOptionId: created.retainedOptionId,
		rejected: JSON.parse(created.rejected),
		rationale: created.rationale,
		reversibility: created.reversibility as any,
		complianceStatus: data.complianceStatus || 'Compliant',
		complianceRationale: data.complianceRationale,
		portability: data.portability || 'project_specific',
		decisionMode: data.fastTrack ? 'fast_track' : 'standard',
		...(effectiveFastTrackRationale ? { fastTrackRationale: effectiveFastTrackRationale } : {}),
		arbiterId: created.arbiterId,
		arbiterRole: created.arbiterRole,
		decidedAt: created.decidedAt.toISOString(),
		acceptedViolations: data.acceptedViolations || [],
		complianceCheck: complianceCheckRecord,
		kbCandidateIds: JSON.parse(created.kbCandidateIds),
		version: created.version
	};
}
