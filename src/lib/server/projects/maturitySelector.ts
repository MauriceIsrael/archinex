import { prisma } from '../prisma';
import type { MaturityComputationResult } from '$lib/domain/maturityRules';
import {
	buildUnifiedMaturitySnapshot,
	hasVerifierPassed,
	type MaturityTransitionsReport
} from '$lib/domain/maturityCriteria';
import type { Criterion, Option, OptionEvaluation, Decision } from '$lib/domain/options';
import type { Argument } from '$lib/domain/debate';
import type { MaturityLevel } from '$lib/types/epistemic';
import {
	classifyArgumentsForMaturity,
	type MaturityArgumentSemanticClass
} from '../similarity/maturitySemanticClassifier';
import { getProjectFrameworks } from './frameworksDb';
import { isProjectCutOverToHub } from './hubMigrationService';
import {
	isAssertionEventValidForDecision,
	parseSubjectDecision,
	type RawDecisionRow
} from './decisionParser';
import type { ActorInfo } from './projectsDb';

export interface SubjectWithMaturityRelations {
	id: string;
	projectId: string;
	sectionRef: string;
	name: string;
	domain?: string | null;
	problemStatement?: string | null;
	maturityLevel: string;
	deliberationStatus: string;
	singleOptionRationale?: string | null;
	updatedAt: Date;
	version: number;
	criteria: Array<{
		id: string;
		subjectId: string;
		name: string;
		description: string;
		kind: string;
		weight: number;
		kbRef: string | null;
		author: string;
		role: string;
		productionMode: string;
		version: number;
	}>;
	options: Array<{
		id: string;
		subjectId: string;
		title: string;
		summary: string;
		origin: string;
		kbRefs: string;
		status: string;
		author: string;
		role: string;
		productionMode: string;
		version: number;
		evaluations: Array<{
			optionId: string;
			criterionId: string;
			score: number;
			justification: string;
			evidenceRefs: string;
			author: string;
			role: string;
			productionMode: string;
			version: number;
		}>;
	}>;
	arguments: Array<{
		id: string;
		subjectId: string;
		optionId: string | null;
		targetArgumentId: string | null;
		stance: string;
		verdict: string | null;
		claim: string;
		grounds: string;
		kbRefs: string;
		confidence: string;
		author: string;
		authorKind: string;
		productionMode: string;
		round: number;
		resolution: string;
		resolvedBy: string | null;
		resolvedAt: Date | null;
		version: number;
		createdAt: Date;
	}>;
	questions: Array<{ id: string; status: string }>;
	decision: RawDecisionRow | null;
	draft?: { detailedSpec?: string | null } | null;
}

export interface ServerSubjectMaturitySnapshot {
	subjectId: string;
	projectId: string;
	level: MaturityLevel;
	awaitingReview: boolean;
	isHubCutover: boolean;
	maturityResult: MaturityComputationResult;
	criteriaReport: MaturityTransitionsReport;
	decision: Decision | null;
	acceptedViolationsFromDecision: Array<{ typedId: string; justification: string }>;
	criteria: Criterion[];
	options: Option[];
	evaluations: OptionEvaluation[];
	arguments: Argument[];
	semanticClassification?: Record<string, MaturityArgumentSemanticClass>;
	subjectVersion: number;
	assertionEvent: { actorId: string; payload: string } | null;
}

const VALID_LEVELS = new Set<string>([
	'L0_named',
	'L1_framed',
	'L2_decomposed',
	'L3_decided',
	'L4_specified',
	'L5_archived'
]);

function parseJsonArraySafe<T>(raw: string | null | undefined): T[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as T[]) : [];
	} catch {
		return [];
	}
}

export function mapSubjectRelations(subject: SubjectWithMaturityRelations): {
	criteria: Criterion[];
	options: Option[];
	evaluations: OptionEvaluation[];
	arguments: Argument[];
} {
	const criteria: Criterion[] = subject.criteria.map((c) => ({
		id: c.id,
		subjectId: c.subjectId,
		name: c.name,
		description: c.description,
		kind: c.kind as any,
		weight: c.weight,
		kbRef: c.kbRef || undefined,
		author: c.author,
		role: c.role || 'lead_architect',
		productionMode: c.productionMode as any,
		version: c.version
	}));

	const options: Option[] = subject.options.map((o) => ({
		id: o.id,
		subjectId: o.subjectId,
		title: o.title,
		summary: o.summary,
		origin: o.origin as any,
		kbRefs: parseJsonArraySafe<string>(o.kbRefs),
		status: o.status as any,
		author: o.author,
		role: o.role || 'lead_architect',
		productionMode: o.productionMode as any,
		version: o.version
	}));

	const evaluations: OptionEvaluation[] = [];
	for (const opt of subject.options) {
		for (const ev of opt.evaluations) {
			evaluations.push({
				optionId: ev.optionId,
				criterionId: ev.criterionId,
				score: ev.score,
				justification: ev.justification,
				evidenceRefs: parseJsonArraySafe<string>(ev.evidenceRefs),
				author: ev.author,
				role: ev.role || 'lead_architect',
				productionMode: ev.productionMode as any,
				version: ev.version
			});
		}
	}

	const args: Argument[] = subject.arguments.map((a) => ({
		id: a.id,
		subjectId: a.subjectId,
		optionId: a.optionId,
		targetArgumentId: a.targetArgumentId,
		stance: a.stance as any,
		verdict: (a.verdict as any) ?? null,
		claim: a.claim,
		grounds: a.grounds,
		kbRefs: parseJsonArraySafe<string>(a.kbRefs),
		confidence: a.confidence as any,
		author: a.author,
		authorKind: a.authorKind,
		productionMode: a.productionMode as any,
		round: a.round,
		resolution: a.resolution as any,
		resolvedBy: a.resolvedBy,
		resolvedAt: a.resolvedAt ? a.resolvedAt.toISOString() : null,
		version: a.version,
		createdAt: a.createdAt.toISOString()
	}));

	return { criteria, options, evaluations, arguments: args };
}

export async function evaluateSubjectMaturitySnapshot(params: {
	subject: SubjectWithMaturityRelations;
	project: { id: string; strategy?: string | null };
	assertionEvent?: { actorId: string; payload: string; createdAt?: Date | string | null } | null;
	frozenEvent?: { id: string } | null;
	derivedSubjects?: Array<{ id: string; maturityLevel: string }>;
	requiredFrameworks?: Awaited<ReturnType<typeof getProjectFrameworks>>['frameworks'];
	actor?: ActorInfo;
	allowRevision?: boolean;
	fastTrack?: boolean;
	fastTrackRationale?: string | null;
	acceptedViolationsOverride?: Array<{ typedId: string; justification: string }>;
	semanticClassification?: Record<string, MaturityArgumentSemanticClass>;
}): Promise<ServerSubjectMaturitySnapshot> {
	const { subject, project } = params;
	const { criteria, options, evaluations, arguments: mappedArguments } = mapSubjectRelations(subject);

	const { parsedDecision, acceptedViolationsFromDecision } = await parseSubjectDecision(
		subject.projectId,
		subject.decision,
		params.assertionEvent
	);

	const isHubCutover = isProjectCutOverToHub(project);
	const effectiveStoredLevel: MaturityLevel =
		params.frozenEvent || subject.maturityLevel === 'L5_archived'
			? 'L5_archived'
			: VALID_LEVELS.has(subject.maturityLevel)
				? (subject.maturityLevel as MaturityLevel)
				: 'L0_named';

	const diffMs = Date.now() - new Date(subject.updatedAt).getTime();
	const actualStallDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

	const effectiveFastTrackRationale =
		params.fastTrackRationale ?? parsedDecision?.fastTrackRationale ?? null;

	const specificationPresent =
		subject.deliberationStatus === 'specified' ||
		Boolean(subject.draft?.detailedSpec && subject.draft.detailedSpec.trim().length > 0);

	const snapshot = buildUnifiedMaturitySnapshot({
		maturityInput: {
			subject: {
				id: subject.id,
				name: subject.name,
				problemStatement: subject.problemStatement,
				maturityLevel: effectiveStoredLevel,
				deliberationStatus: subject.deliberationStatus,
				singleOptionRationale: subject.singleOptionRationale,
				fastTrackRationale: effectiveFastTrackRationale
			},
			criteria,
			options,
			evaluations,
			arguments: mappedArguments,
			requiredFrameworks: params.requiredFrameworks ?? [],
			acceptedViolations: params.acceptedViolationsOverride ?? acceptedViolationsFromDecision,
			decision: parsedDecision,
			allowRevision: params.allowRevision,
			fastTrack: params.fastTrack,
			fastTrackRationale: effectiveFastTrackRationale,
			semanticClassification: params.semanticClassification
		},
		criteriaInput: {
			subject: {
				id: subject.id,
				name: subject.name,
				problemStatement: subject.problemStatement || subject.name,
				sectionRef: subject.sectionRef,
				level: effectiveStoredLevel,
				is_stalled: actualStallDays >= 14 && effectiveStoredLevel < 'L3',
				stall_days: actualStallDays
			},
			criteria: criteria.map((c) => ({ id: c.id, name: c.name })),
			options: options.map((o) => ({ id: o.id, title: o.title, status: o.status })),
			arguments: mappedArguments,
			doctrineConstraintsCount: Math.max(
				mappedArguments.reduce((acc, a) => acc + (a.kbRefs?.length || 0), 0),
				subject.sectionRef ? 1 : 0
			),
			openQuestionsCount: subject.questions.filter((q) => q.status === 'open').length,
			verifierPassed: hasVerifierPassed(mappedArguments, {
				options: options.map((o) => ({ id: o.id, status: o.status })),
				retainedOptionId: parsedDecision?.retainedOptionId
			}),
			decision: parsedDecision
				? {
						retainedOptionId: parsedDecision.retainedOptionId,
						authorId: parsedDecision.arbiterId,
						authorRole: parsedDecision.arbiterRole,
						affirmedBy: parsedDecision.validatedBy,
						status: parsedDecision.validatedBy ? 'active' : 'proposed'
					}
				: null,
			derivedSubjects: (params.derivedSubjects ?? []).map((d) => ({
				id: d.id,
				level: (VALID_LEVELS.has(d.maturityLevel) ? d.maturityLevel : 'L0_named') as MaturityLevel
			})),
			specificationPresent,
			actor: params.actor
				? {
						userId: params.actor.userId,
						role: params.actor.role,
						isHuman: params.actor.productionMode !== 'llm-derived'
					}
				: undefined,
			isHubCutover
		}
	});

	return {
		subjectId: subject.id,
		projectId: subject.projectId,
		level: snapshot.level,
		awaitingReview: snapshot.awaitingReview,
		isHubCutover,
		maturityResult: snapshot.maturityResult,
		criteriaReport: snapshot.criteriaReport,
		decision: parsedDecision,
		acceptedViolationsFromDecision,
		criteria,
		options,
		evaluations,
		arguments: mappedArguments,
		semanticClassification: params.semanticClassification,
		subjectVersion: subject.version,
		assertionEvent: params.assertionEvent ?? null
	};
}

/**
 * Sélecteur serveur unique et autoritaire de maturité d'un sujet (#386).
 * Lit exclusivement les tables relationnelles Prisma et évalue via `computeMaturity`.
 */
export async function computeSubjectMaturity(params: {
	projectId?: string;
	subjectId: string;
	subject?: SubjectWithMaturityRelations;
	actor?: ActorInfo;
	allowRevision?: boolean;
	fastTrack?: boolean;
	fastTrackRationale?: string | null;
	acceptedViolationsOverride?: Array<{ typedId: string; justification: string }>;
	includeSemanticClassification?: boolean;
	includeFrameworks?: boolean;
	syncDbIfDrifted?: boolean;
}): Promise<ServerSubjectMaturitySnapshot> {
	const subject =
		params.subject ??
		(await prisma.subject.findUnique({
			where: { id: params.subjectId },
			include: {
				criteria: true,
				options: { include: { evaluations: true } },
				arguments: true,
				questions: true,
				decision: true,
				draft: { select: { detailedSpec: true } }
			}
		}));

	if (!subject || (params.projectId && subject.projectId !== params.projectId)) {
		throw new Error(`Sujet introuvable : ${params.subjectId}`);
	}

	const projectId = subject.projectId;
	const [project, assertionEvents, frozenEvent, derivedRaw, frameworksData] = await Promise.all([
		prisma.project.findUnique({
			where: { id: projectId },
			select: { id: true, strategy: true }
		}),
		subject.decision
			? prisma.domainEvent.findMany({
					where: {
						projectId,
						entityType: 'decision',
						entityId: subject.decision.id,
						type: 'DECISION_ASSERTED'
					},
					orderBy: { createdAt: 'desc' },
					take: 20,
					select: { actorId: true, payload: true, createdAt: true }
				})
			: Promise.resolve([]),
		prisma.domainEvent.findFirst({
			where: {
				projectId,
				entityType: 'section_freeze',
				entityId: subject.id,
				type: 'SECTION_FROZEN'
			},
			orderBy: { createdAt: 'desc' },
			select: { id: true }
		}),
		subject.sectionRef
			? prisma.subject.findMany({
					where: {
						projectId,
						id: { not: subject.id },
						sectionRef: { startsWith: subject.sectionRef + '.' }
					},
					include: {
						criteria: true,
						options: { include: { evaluations: true } },
						arguments: true,
						questions: true,
						decision: true,
						draft: { select: { detailedSpec: true } }
					}
				})
			: Promise.resolve([]),
		params.includeFrameworks === false
			? Promise.resolve({ frameworks: [] })
			: getProjectFrameworks(projectId)
	]);

	const assertionEvent = subject.decision
		? (assertionEvents.find((ev) => isAssertionEventValidForDecision(ev, subject.decision!)) ?? null)
		: null;

	let derivedSubjects: Array<{ id: string; maturityLevel: string }> = [];
	if (derivedRaw.length > 0) {
		const childDecisionIds = derivedRaw
			.map((d) => d.decision?.id)
			.filter((id): id is string => Boolean(id));
		const childIds = derivedRaw.map((d) => d.id);
		const [childAssertions, childFrozen] = await Promise.all([
			childDecisionIds.length > 0
				? prisma.domainEvent.findMany({
						where: {
							projectId,
							entityType: 'decision',
							entityId: { in: childDecisionIds },
							type: 'DECISION_ASSERTED'
						},
						orderBy: { createdAt: 'desc' },
						select: { entityId: true, actorId: true, payload: true, createdAt: true }
					})
				: Promise.resolve([]),
			prisma.domainEvent.findMany({
				where: {
					projectId,
					entityType: 'section_freeze',
					entityId: { in: childIds },
					type: 'SECTION_FROZEN'
				},
				orderBy: { createdAt: 'desc' },
				select: { id: true, entityId: true }
			})
		]);
		const childAssertionByDecId = new Map<string, Array<{ actorId: string; payload: string; createdAt: Date }>>();
		for (const ev of childAssertions) {
			const list = childAssertionByDecId.get(ev.entityId) ?? [];
			list.push({ actorId: ev.actorId, payload: ev.payload, createdAt: ev.createdAt });
			childAssertionByDecId.set(ev.entityId, list);
		}
		const childFrozenBySubId = new Map<string, { id: string }>();
		for (const ev of childFrozen) {
			if (!childFrozenBySubId.has(ev.entityId)) {
				childFrozenBySubId.set(ev.entityId, { id: ev.id });
			}
		}

		derivedSubjects = await Promise.all(
			derivedRaw.map(async (child) => {
				const childAssertList = child.decision ? (childAssertionByDecId.get(child.decision.id) ?? []) : [];
				const validChildAssert = child.decision
					? (childAssertList.find((ev) => isAssertionEventValidForDecision(ev, child.decision!)) ?? null)
					: null;
				const childSnap = await evaluateSubjectMaturitySnapshot({
					subject: child,
					project: project ?? { id: projectId, strategy: '{}' },
					assertionEvent: validChildAssert,
					frozenEvent: childFrozenBySubId.get(child.id) ?? null,
					derivedSubjects: []
				});
				return { id: child.id, maturityLevel: childSnap.level };
			})
		);
	}

	const semanticClassification =
		params.includeSemanticClassification === false
			? undefined
			: await classifyArgumentsForMaturity(
					subject.arguments.map((a) => ({
						id: a.id,
						subjectId: a.subjectId,
						optionId: a.optionId,
						targetArgumentId: a.targetArgumentId,
						stance: a.stance as any,
						verdict: (a.verdict as any) ?? null,
						claim: a.claim,
						grounds: a.grounds,
						kbRefs: parseJsonArraySafe<string>(a.kbRefs),
						confidence: a.confidence as any,
						author: a.author,
						authorKind: a.authorKind,
						productionMode: a.productionMode as any,
						round: a.round,
						resolution: a.resolution as any,
						resolvedBy: a.resolvedBy,
						resolvedAt: a.resolvedAt ? a.resolvedAt.toISOString() : null,
						version: a.version,
						createdAt: a.createdAt.toISOString()
					}))
				);

	const snapshot = await evaluateSubjectMaturitySnapshot({
		subject,
		project: project ?? { id: projectId, strategy: '{}' },
		assertionEvent,
		frozenEvent,
		derivedSubjects,
		requiredFrameworks: frameworksData.frameworks,
		actor: params.actor,
		allowRevision: params.allowRevision,
		fastTrack: params.fastTrack,
		fastTrackRationale: params.fastTrackRationale,
		acceptedViolationsOverride: params.acceptedViolationsOverride,
		semanticClassification
	});

	const nextDelibStatus = snapshot.awaitingReview
		? 'awaiting_review'
		: snapshot.decision && snapshot.level === 'L3_decided' && subject.deliberationStatus !== 'arbitrated'
			? 'arbitrated'
			: undefined;
	const needsLevelSync = subject.maturityLevel !== snapshot.level;
	const needsStatusSync = Boolean(nextDelibStatus && subject.deliberationStatus !== nextDelibStatus);
	if (params.syncDbIfDrifted && !params.allowRevision && (needsLevelSync || needsStatusSync)) {
		const updated = await prisma.subject
			.update({
				where: { id: subject.id },
				data: {
					maturityLevel: snapshot.level,
					...(nextDelibStatus ? { deliberationStatus: nextDelibStatus } : {}),
					version: { increment: 1 }
				},
				select: { version: true }
			})
			.catch(() => null);
		if (updated) {
			snapshot.subjectVersion = updated.version;
		}
	}

	return snapshot;
}

/**
 * Résout en batch (O(1) requêtes, zéro N+1) la maturité calculée de tous les sujets d'un ou plusieurs projets (#386).
 */
export async function resolveProjectSubjectsMaturity(
	projectIds: string[],
	preloaded?: {
		projectsById?: Map<string, { id: string; strategy?: string | null }>;
		subjects?: SubjectWithMaturityRelations[];
	}
): Promise<Map<string, ServerSubjectMaturitySnapshot>> {
	const map = new Map<string, ServerSubjectMaturitySnapshot>();
	if (projectIds.length === 0) return map;

	const [subjects, projects, assertionEvents, frozenEvents] = await Promise.all([
		preloaded?.subjects
			? Promise.resolve(preloaded.subjects)
			: prisma.subject.findMany({
					where: { projectId: { in: projectIds } },
					include: {
						criteria: true,
						options: { include: { evaluations: true } },
						arguments: true,
						questions: true,
						decision: true,
						draft: { select: { detailedSpec: true } }
					}
				}),
		preloaded?.projectsById
			? Promise.resolve(Array.from(preloaded.projectsById.values()))
			: prisma.project.findMany({
					where: { id: { in: projectIds } },
					select: { id: true, strategy: true }
				}),
		prisma.domainEvent.findMany({
			where: {
				projectId: { in: projectIds },
				entityType: 'decision',
				type: 'DECISION_ASSERTED'
			},
			orderBy: { createdAt: 'desc' },
			select: { projectId: true, entityId: true, actorId: true, payload: true, createdAt: true }
		}),
		prisma.domainEvent.findMany({
			where: {
				projectId: { in: projectIds },
				entityType: 'section_freeze',
				type: 'SECTION_FROZEN'
			},
			orderBy: { createdAt: 'desc' },
			select: { id: true, projectId: true, entityId: true }
		})
	]);

	const projectMap = preloaded?.projectsById ?? new Map(projects.map((p) => [p.id, p]));
	const assertionsByDecisionId = new Map<
		string,
		Array<{ actorId: string; payload: string; createdAt: Date }>
	>();
	for (const ev of assertionEvents) {
		const list = assertionsByDecisionId.get(ev.entityId) ?? [];
		list.push({ actorId: ev.actorId, payload: ev.payload, createdAt: ev.createdAt });
		assertionsByDecisionId.set(ev.entityId, list);
	}
	const frozenBySubjectId = new Map<string, { id: string }>();
	for (const ev of frozenEvents) {
		if (!frozenBySubjectId.has(ev.entityId)) {
			frozenBySubjectId.set(ev.entityId, { id: ev.id });
		}
	}

	const subjectsByProject = new Map<string, SubjectWithMaturityRelations[]>();
	for (const s of subjects) {
		const list = subjectsByProject.get(s.projectId) ?? [];
		list.push(s);
		subjectsByProject.set(s.projectId, list);
	}

	const validAssertionForSubject = (s: SubjectWithMaturityRelations) => {
		if (!s.decision) return null;
		const list = assertionsByDecisionId.get(s.decision.id) ?? [];
		return list.find((ev) => isAssertionEventValidForDecision(ev, s.decision!)) ?? null;
	};

	// Passe 1 : calculer la maturité intrinsèque de chaque sujet
	for (const s of subjects) {
		const snap = await evaluateSubjectMaturitySnapshot({
			subject: s,
			project: projectMap.get(s.projectId) ?? { id: s.projectId, strategy: '{}' },
			assertionEvent: validAssertionForSubject(s),
			frozenEvent: frozenBySubjectId.get(s.id) ?? null,
			derivedSubjects: []
		});
		map.set(s.id, snap);
	}

	// Passe 2 : injecter la maturité calculée des sujets dérivés (A28) pour les sujets parents
	for (const s of subjects) {
		if (!s.sectionRef) continue;
		const projSubjects = subjectsByProject.get(s.projectId) ?? [];
		const derived = projSubjects
			.filter((d) => d.id !== s.id && d.sectionRef.startsWith(s.sectionRef + '.'))
			.map((d) => ({
				id: d.id,
				maturityLevel: map.get(d.id)?.level ?? d.maturityLevel
			}));
		if (derived.length === 0) continue;

		const snap = await evaluateSubjectMaturitySnapshot({
			subject: s,
			project: projectMap.get(s.projectId) ?? { id: s.projectId, strategy: '{}' },
			assertionEvent: validAssertionForSubject(s),
			frozenEvent: frozenBySubjectId.get(s.id) ?? null,
			derivedSubjects: derived
		});
		map.set(s.id, snap);
	}

	return map;
}

/**
 * Recalcule la maturité d'un sujet via le sélecteur serveur unique et synchronise `Subject.maturityLevel` si nécessaire.
 */
export async function recomputeAndSyncSubjectMaturity(
	projectId: string,
	subjectId: string,
	actor?: ActorInfo
): Promise<ServerSubjectMaturitySnapshot> {
	return computeSubjectMaturity({
		projectId,
		subjectId,
		actor,
		includeSemanticClassification: false,
		includeFrameworks: false,
		syncDbIfDrifted: true
	});
}
