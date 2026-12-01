import { prisma } from '../prisma';
import { doctrineService } from '$lib/server/doctrine/doctrineService';
import {
	buildKbCandidates,
	anonymizeCandidates,
	formatCandidateProposedContent,
	inferCandidateAssetType,
	isDecisionMetadataViolation,
	normalizeKbDomain,
	normalizeTargetAssetId,
	type AnonymizationContext
} from '$lib/domain/capitalization';
import {
	assertHumanDriftActor,
	canDecisionFeedGateG4,
	isAuthorizedDriftActorRole,
	isAutomatedActorId,
	isLlmDerivedMode
} from '$lib/domain/edp/driftLifecycle';
import { canArbitrateSubject, UnauthorizedArbitrationError } from './arbitrationDb';
import type { ActorInfo } from './projectsDb';
import type { KbCandidate } from '$lib/types/llmops';
import type { Decision, Option } from '$lib/domain/options';

/**
 * Extrait le contexte d'anonymisation depuis les données du projet.
 */
function extractAnonymizationContext(project: any): AnonymizationContext {
	const rawTitle = String(project.title || '').trim();
	const baseTitle = rawTitle.includes('(') ? rawTitle.split('(')[0].trim() : '';
	const projectNames = [project.id, rawTitle, baseTitle, project.shortName].filter(Boolean);
	const participantNames = (project.members || []).map((m: any) => m.userId).filter(Boolean);

	let clientNames: string[] = [];
	let siteNames: string[] = [];

	try {
		const strategy = JSON.parse(project.strategy || '{}');
		if (strategy.clientName) clientNames.push(strategy.clientName);
		if (Array.isArray(strategy.sites)) siteNames.push(...strategy.sites);
	} catch {
		// Ignore JSON parse errors
	}

	return {
		projectNames,
		clientNames,
		siteNames,
		participantNames
	};
}

/**
 * Vérifie en Porte G4 que la décision (y compris révisée après amendement de dérive #378)
 * est validée par un acteur humain habilité et non liée à un EDP caduc (`stale`).
 */
async function assertSubjectDecisionEligibleForGateG4(subject: any, actor: ActorInfo): Promise<void> {
	if (isLlmDerivedMode(actor.productionMode)) {
		throw new Error(
			"Invariant II violé : La capitalisation de doctrine ne peut pas être déclenchée de façon autonome par un agent."
		);
	}

	const actorCheck = assertHumanDriftActor({
		actorId: actor.userId,
		actorRole: actor.role,
		productionMode: actor.productionMode ?? 'human-authored'
	});
	if (!actorCheck.valid) {
		if (actor.role && !isAuthorizedDriftActorRole(actor.role)) {
			throw new UnauthorizedArbitrationError(
				actorCheck.reason || `Le rôle "${actor.role}" n'est pas habilité pour la Porte G4.`
			);
		}
		throw new Error(actorCheck.reason || 'Acteur humain identifié requis pour la Porte G4.');
	}

	if (!subject.decision) {
		throw new Error(
			"Le sujet n'a pas encore fait l'objet d'un arbitrage opposable (Maturité L3_decided et décision requises pour capitaliser)."
		);
	}

	const [linkedEdp, assertionEvent] = await Promise.all([
		prisma.executableDecisionPackage.findFirst({
			where: {
				OR: [{ decisionId: subject.decision.id }, { subjectId: subject.id }]
			},
			orderBy: { revision: 'desc' },
			select: { id: true, status: true }
		}),
		prisma.domainEvent.findFirst({
			where: {
				projectId: subject.projectId,
				entityType: 'decision',
				entityId: subject.decision.id,
				type: 'DECISION_ASSERTED'
			},
			orderBy: { createdAt: 'desc' },
			select: { id: true, productionMode: true }
		})
	]);

	const arbiterLooksAutomated = isAutomatedActorId(subject.decision.arbiterId);

	const g4Check = canDecisionFeedGateG4({
		actorProductionMode: actor.productionMode ?? 'human-authored',
		decision: {
			arbiterId: subject.decision.arbiterId,
			arbiterRole: subject.decision.arbiterRole,
			productionMode: arbiterLooksAutomated ? 'llm-derived' : 'human-authored'
		},
		subjectDeliberationStatus: subject.deliberationStatus,
		linkedEdpStatus: linkedEdp?.status ?? null,
		hasHumanAssertion: Boolean(assertionEvent && !isLlmDerivedMode(assertionEvent.productionMode))
	});

	if (!g4Check.allowed) {
		throw new Error(
			g4Check.reason ||
				"Le sujet n'a pas encore fait l'objet d'un arbitrage opposable (Maturité L3_decided et décision requises pour capitaliser)."
		);
	}
}

/**
 * Prépare les candidats KB pour un sujet arbitré (Porte G4).
 * Renvoie les propositions générées et anonymisées pour révision humaine préalable.
 * Lorsqu'un architecte déclenche la préparation en Porte G4, une décision initialement
 * qualifiée `project_specific` par construction est anonymisée et généralisée en doctrine
 * réutilisable (`reusable_architecture_doctrine`) pour devenir moissonnable par LLMOps.
 */
export async function prepareSubjectKbCandidates(
	subjectId: string,
	actor: ActorInfo
): Promise<{
	candidates: KbCandidate[];
	anonymizationContext: AnonymizationContext;
	decision: Decision;
}> {
	const subject = await prisma.subject.findUnique({
		where: { id: subjectId },
		include: {
			project: {
				include: {
					members: true
				}
			},
			options: true,
			arguments: true,
			decision: true
		}
	});

	if (!subject) {
		throw new Error(`Sujet introuvable : ${subjectId}`);
	}

	await assertSubjectDecisionEligibleForGateG4(subject, actor);
	if (!subject.decision) {
		throw new Error("Le sujet n'a pas encore fait l'objet d'un arbitrage opposable.");
	}

	if (!['L3_decided', 'L4_specified', 'L5_archived'].includes(subject.maturityLevel)) {
		await prisma.subject.update({
			where: { id: subjectId },
			data: { maturityLevel: 'L3_decided', deliberationStatus: 'arbitrated' }
		});
	}

	const ctx = extractAnonymizationContext(subject.project);

	const rawViolations: Array<{ typedId: string; justification: string }> = JSON.parse(
		subject.decision.acceptedViolations || '[]'
	);
	const portabilityEntry = rawViolations.find((v) => v?.typedId?.startsWith('PORTABILITY:'));
	const dedicatedPortability = (subject.decision as { portability?: Decision['portability'] }).portability;
	const storedPortability = (
		dedicatedPortability && dedicatedPortability !== 'project_specific'
			? dedicatedPortability
			: (portabilityEntry?.typedId?.replace('PORTABILITY:', '') as Decision['portability']) || dedicatedPortability
	) as Decision['portability'];
	const realViolations = rawViolations.filter(
		(v) => v?.typedId && !isDecisionMetadataViolation(v.typedId)
	);

	// En Porte G4, l'architecte choisit explicitement d'anonymiser et de généraliser la décision
	// pour la verser au patrimoine doctrinal LLMOps.
	const effectivePortability: Decision['portability'] =
		storedPortability === 'reusable_product_capability'
			? 'reusable_product_capability'
			: 'reusable_architecture_doctrine';

	const parsedDecision: Decision = {
		id: subject.decision.id,
		subjectId: subject.decision.subjectId,
		retainedOptionId: subject.decision.retainedOptionId,
		rejected: JSON.parse(subject.decision.rejected || '[]'),
		rationale: subject.decision.rationale,
		reversibility: subject.decision.reversibility as any,
		portability: effectivePortability,
		arbiterId: subject.decision.arbiterId,
		arbiterRole: subject.decision.arbiterRole,
		decidedAt: subject.decision.decidedAt.toISOString(),
		acceptedViolations: realViolations,
		kbCandidateIds: JSON.parse(subject.decision.kbCandidateIds || '[]'),
		version: subject.decision.version
	};

	const parsedOptions: Option[] = subject.options.map((o) => ({
		id: o.id,
		subjectId: o.subjectId,
		title: o.title,
		summary: o.summary,
		origin: o.origin as any,
		kbRefs: JSON.parse(o.kbRefs || '[]'),
		status: o.status as any,
		author: o.author,
		role: o.role || 'lead_architect',
		productionMode: o.productionMode as any,
		version: o.version
	}));

	const rawCandidates = buildKbCandidates({
		decision: parsedDecision,
		subject: {
			id: subject.id,
			name: subject.name,
			domain: subject.domain,
			sectionRef: subject.sectionRef,
			problemStatement: subject.problemStatement
		},
		options: parsedOptions,
		engagement: subject.projectId,
		author: actor.userId,
		authorRole: actor.role
	});

	const anonymized = anonymizeCandidates(rawCandidates, ctx);

	return {
		candidates: anonymized,
		anonymizationContext: ctx,
		decision: parsedDecision
	};
}

/**
 * Soumet les candidats validés et éventuellement amendés par l'utilisateur vers LLMOps.
 * Invariant III : Rien n'est envoyé sans validation et action humaine.
 */
export async function submitSubjectKbCandidates(
	subjectId: string,
	candidates: KbCandidate[],
	actor: ActorInfo
): Promise<{
	submitted: Array<{ id?: string; candidate_id: string; status: string }>;
	updatedCandidateIds: string[];
}> {
	// Invariant II : Vérification que l'auteur est humain
	if (isLlmDerivedMode(actor.productionMode)) {
		throw new Error(
			"Invariant II violé : La capitalisation de doctrine ne peut pas être déclenchée de façon autonome par un agent."
		);
	}

	const subject = await prisma.subject.findUnique({
		where: { id: subjectId },
		include: {
			project: {
				include: {
					members: true
				}
			},
			decision: true
		}
	});

	if (!subject) {
		throw new Error(`Sujet introuvable : ${subjectId}`);
	}

	if (!subject.decision) {
		throw new Error(`Aucune décision enregistrée sur le sujet ${subjectId}.`);
	}

	await assertSubjectDecisionEligibleForGateG4(subject, actor);
	if (!subject.decision) {
		throw new Error("Le sujet n'a pas encore fait l'objet d'un arbitrage opposable.");
	}

	if (!canArbitrateSubject(actor, subject.domain)) {
		throw new UnauthorizedArbitrationError(
			`L'acteur ${actor.userId} (${actor.role}) n'a pas les droits pour soumettre des candidats de doctrine sur le domaine "${subject.domain}".`
		);
	}

	const ctx = extractAnonymizationContext(subject.project);
	const normalizedDomain = normalizeKbDomain(subject.domain);

	// Filtre défensif contre les marqueurs de métadonnées de délibération
	const validCandidates = candidates.filter(
		(c) => !isDecisionMetadataViolation(c.target_asset_ref) && !isDecisionMetadataViolation(c.target_asset_id)
	);

	// Ré-anonymisation de sécurité avant transmission
	const sanitizedCandidates = anonymizeCandidates(validCandidates, ctx);

	const submittedResults: Array<{ id?: string; candidate_id: string; status: string }> = [];

	for (const cand of sanitizedCandidates) {
		const targetAssetId = normalizeTargetAssetId(cand.target_asset_id || cand.target_asset_ref);
		const assetType = cand.asset_type || inferCandidateAssetType(cand.kind, targetAssetId);
		const payload: KbCandidate = {
			...cand,
			asset_type: assetType,
			target_asset_id: targetAssetId,
			domain: [normalizedDomain],
			source: {
				system: 'archinex',
				engagement: subject.projectId,
				decision_id: subject.decision.id,
				subject_id: subject.id,
				author: actor.userId,
				production_mode: 'human-authored'
			},
			evidence: [{ kind: 'engagement', ref: subject.projectId }],
			author: actor.userId,
			author_role: actor.role,
			portability: 'reusable_architecture_doctrine',
			harvestable: true,
			production_mode: 'human-authored'
		};
		payload.proposed_content = formatCandidateProposedContent(payload);

		const actorEmail = (actor as any).email || (actor.userId?.includes('@') ? actor.userId : undefined);
		const res = await doctrineService.submitKbCandidate(payload, actorEmail);
		submittedResults.push({
			id: cand.id,
			candidate_id: res.candidate_id,
			status: res.status
		});
	}

	// Persistance des identifiants dans la décision, mise à jour de la portabilité et enregistrement du DomainEvent
	const existingIds: string[] = JSON.parse(subject.decision.kbCandidateIds || '[]').filter(Boolean);
	const newIds = submittedResults.map((r) => r.candidate_id || r.id || 'pending_dispatch').filter(Boolean);
	const mergedIds = Array.from(new Set([...existingIds, ...newIds]));

	const existingViolations: Array<{ typedId: string; justification: string }> = JSON.parse(
		subject.decision.acceptedViolations || '[]'
	);
	const legacyPortability = existingViolations
		.find((v) => v?.typedId?.startsWith('PORTABILITY:'))
		?.typedId?.replace('PORTABILITY:', '') as Decision['portability'] | undefined;
	const currentPortability =
		(subject.decision as { portability?: Decision['portability'] }).portability ?? legacyPortability;
	const cleanedViolations = existingViolations.filter(
		(v) => v?.typedId && !isDecisionMetadataViolation(v.typedId)
	);
	const nextPortability: Decision['portability'] =
		currentPortability === 'reusable_product_capability'
			? 'reusable_product_capability'
			: 'reusable_architecture_doctrine';

	await prisma.$transaction(async (tx) => {
		await tx.decision.update({
			where: { subjectId },
			data: {
				kbCandidateIds: JSON.stringify(mergedIds),
				portability: nextPortability,
				acceptedViolations: JSON.stringify(cleanedViolations),
				version: { increment: 1 }
			}
		});

		await tx.domainEvent.create({
			data: {
				projectId: subject.projectId,
				entityType: 'subject',
				entityId: subjectId,
				type: 'KB_CANDIDATES_SUBMITTED',
				actorId: actor.userId,
				actorRole: actor.role,
				productionMode: 'human-authored',
				payload: JSON.stringify({
					decisionId: subject.decision?.id,
					submittedCandidatesCount: submittedResults.length,
					candidateIds: newIds
				})
			}
		});
	});

	return {
		submitted: submittedResults,
		updatedCandidateIds: mergedIds
	};
}

/**
 * Récupère le statut des candidats KB soumis pour un sujet.
 */
export async function getSubjectKbCandidatesStatus(subjectId: string, actorEmail?: string): Promise<{
	decisionId?: string;
	candidateIds: string[];
	candidates: KbCandidate[];
}> {
	const subject = await prisma.subject.findUnique({
		where: { id: subjectId },
		include: {
			decision: true
		}
	});

	if (!subject || !subject.decision) {
		return { candidateIds: [], candidates: [] };
	}

	const candidateIds: string[] = JSON.parse(subject.decision.kbCandidateIds || '[]').filter(Boolean);

	// Interroge LLMOps pour récupérer la liste des candidats de cet engagement
	const remoteCandidates = await doctrineService.listKbCandidates({
		source: 'archinex',
		engagement: subject.projectId
	}, actorEmail);

	// Filtrage des candidats associés au sujet ou dont l'id figure dans candidateIds
	const matched = remoteCandidates
		.filter(
			(c) =>
				(c.id && candidateIds.includes(c.id)) ||
				c.source?.decision_id === subject.decision?.id ||
				c.source?.subject_id === subjectId
		)
		.map((c) => ({
			...c,
			summary: c.summary || c.rationale || ''
		}));

	return {
		decisionId: subject.decision.id,
		candidateIds,
		candidates: matched
	};
}
