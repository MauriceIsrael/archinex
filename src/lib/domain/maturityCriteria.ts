import type { MaturityLevel } from '$lib/types/epistemic';
import { classifyObjectionSeverity, type Argument } from './debate';
import { canDecideAlone, type OptionEvaluation } from './options';
import {
	computeMaturity,
	isViolationVerificationArgument,
	isUnknownVerificationVerdict,
	type MaturityComputationInput,
	type MaturityComputationResult
} from './maturityRules';

export interface MaturityCriterion {
	id: string;
	label: string;
	description: string;
	satisfied: boolean;
	actionLabel: string;
	actionType:
		| 'edit_problem'
		| 'edit_scope'
		| 'add_doctrine_ref'
		| 'add_option'
		| 'define_criteria'
		| 'resolve_question'
		| 'resolve_objection'
		| 'run_verifier'
		| 'hub_affirmation'
		| 'derive_subjects'
		| 'write_spec'
		| 'lead_gate';
	actionTarget?: string;
	unblockRole?: string;
}

export interface TransitionCheck {
	targetLevel: MaturityLevel;
	allowed: boolean;
	locked: boolean;
	lockRole?: string;
	criteria: MaturityCriterion[];
	missingReasons: string[];
	unblockHint?: string;
}

export interface ConvergenceStats {
	supportsCount: number;
	resolvedObjectionsCount: number;
	openObjectionsCount: number;
	ratioPercent: number;
}

export interface MaturityCriteriaInput {
	subject: {
		id: string;
		name: string;
		problemStatement?: string | null;
		scope?: string | null;
		sectionRef?: string | null;
		level: MaturityLevel;
		hubLevel?: MaturityLevel | null;
		is_stalled?: boolean;
		stall_days?: number;
	};
	criteria?: Array<{ id: string; name: string }>;
	options?: Array<{ id: string; title: string; status?: string }>;
	arguments?: Argument[];
	doctrineConstraintsCount?: number;
	openQuestionsCount?: number;
	verifierPassed?: boolean;
	decision?: {
		retainedOptionId?: string;
		authorId?: string;
		/** Rôle de l'auteur : la décision du Lead Architect est effective sans revue. */
		authorRole?: string;
		affirmedBy?: string;
		status?: string;
	} | null;
	derivedSubjects?: Array<{ id: string; level: MaturityLevel }>;
	specificationPresent?: boolean;
	actor?: {
		userId?: string;
		role: string;
		isHuman: boolean;
	};
	isHubCutover?: boolean;
	/** Résultat autoritaire de `computeMaturity` lorsqu'il est déjà calculé (#386). */
	computedMaturity?: MaturityComputationResult;
	singleOptionRationale?: string | null;
	fastTrackRationale?: string | null;
	evaluations?: OptionEvaluation[];
}

export interface MaturityTransitionsReport {
	currentLevel: MaturityLevel;
	displayedLevel: MaturityLevel;
	sourceOfRecord: 'local' | 'hub';
	hubLevel: MaturityLevel | null;
	isStalled: boolean;
	stallDays: number;
	convergence: ConvergenceStats;
	transitions: Record<MaturityLevel, TransitionCheck>;
	nextTransition: TransitionCheck | null;
	suggestDecomposition: boolean;
	relanceMessage?: string;
}

const MATURITY_STEPS: MaturityLevel[] = [
	'L0_named',
	'L1_framed',
	'L2_decomposed',
	'L3_decided',
	'L4_specified',
	'L5_archived'
];

/**
 * Calcule les statistiques de convergence entre soutiens, objections résolues et objections ouvertes.
 */
export function calculateConvergence(args: Argument[] = []): ConvergenceStats {
	const supportsCount = args.filter((a) => a.stance === 'support').length;
	const resolvedObjectionsCount = args.filter(
		(a) => a.stance === 'objection' && a.resolution !== 'open'
	).length;
	const openObjectionsCount = args.filter(
		(a) => a.stance === 'objection' && a.resolution === 'open'
	).length;

	const positive = supportsCount + resolvedObjectionsCount;
	const denominator = positive + openObjectionsCount;
	const ratioPercent = denominator === 0 ? 100 : Math.round((positive / denominator) * 100);

	return {
		supportsCount,
		resolvedObjectionsCount,
		openObjectionsCount,
		ratioPercent
	};
}

export interface VerifierPassContext {
	options?: Array<{ id: string; status?: string }>;
	retainedOptionId?: string | null;
}

/**
 * Détermine si le vérificateur d'architecture est passé pour un sujet :
 * - au moins un constat `verification` actif (non retiré) existe dans le fil ;
 * - aucune violation ouverte de niveau sujet (sans optionId) ;
 * - si une option est retenue, celle-ci n'a pas de violation ouverte non résolue ;
 * - avant arbitrage (L2), au moins une option candidate (non rejetée) vérifiée est conforme
 *   (une non-conformité sur une option concurrente écartée ne bloque pas le passage du vérificateur).
 */
export function hasVerifierPassed(
	args: Argument[] = [],
	context?: VerifierPassContext
): boolean {
	const activeVerifications = args.filter(
		(a) => a.stance === 'verification' && a.resolution !== 'withdrawn'
	);
	if (activeVerifications.length === 0) return false;

	const isUnresolvedOrUnknown = (a: Argument) =>
		a.resolution === 'open' && (isViolationVerificationArgument(a) || isUnknownVerificationVerdict(a));

	const hasOpenSubjectViolation = activeVerifications.some(
		(a) => !a.optionId && isUnresolvedOrUnknown(a)
	);
	if (hasOpenSubjectViolation) return false;

	const byOption = new Map<string, Argument[]>();
	for (const a of activeVerifications) {
		if (!a.optionId) continue;
		const list = byOption.get(a.optionId) ?? [];
		list.push(a);
		byOption.set(a.optionId, list);
	}

	if (byOption.size === 0) return true;

	const optionHasOpenViolation = (optArgs: Argument[]) =>
		optArgs.some((a) => isUnresolvedOrUnknown(a));

	if (context?.retainedOptionId) {
		const retainedArgs = byOption.get(context.retainedOptionId);
		return retainedArgs ? !optionHasOpenViolation(retainedArgs) : true;
	}

	const rejectedIds = new Set(
		(context?.options ?? []).filter((o) => o.status === 'rejected').map((o) => o.id)
	);
	const candidateEntries = Array.from(byOption.entries()).filter(([id]) => !rejectedIds.has(id));
	if (candidateEntries.length === 0) return false;

	return candidateEntries.some(([, optArgs]) => !optionHasOpenViolation(optArgs));
}

/**
 * Calcule de façon pure l'ensemble des critères de passage L0 -> L5.
 *
 * Respecte les exigences A26 :
 * - L0->L1 : problème formulé, périmètre, au moins 1 contrainte #base rattachée ;
 * - L1->L2 : au moins 2 options, critères de choix définis, aucune question de cadrage ouverte ;
 * - L2->L3 : aucune objection ouverte, vérificateur passé, décision affirmée dans le Hub par un decider distinct de son auteur (K16) ;
 * - L3->L4 : sujets dérivés traités jusqu'à L1 au moins (A28), spécification rédigée, Lead Architect ;
 * - Projet basculé (SoR: hub) : la maturité affichée est celle du Hub, même si les critères locaux sont tous verts.
 */
export function computeMaturityCriteria(input: MaturityCriteriaInput): MaturityTransitionsReport {
	const currentLevel = input.computedMaturity?.level ?? input.subject.level;
	const isHubCutover = Boolean(input.isHubCutover);
	const hubLevel = input.subject.hubLevel ?? null;

	// Si projet basculé, la maturité affichée est strictement celle du Hub
	const displayedLevel = isHubCutover && hubLevel ? hubLevel : currentLevel;
	const sourceOfRecord: 'local' | 'hub' = isHubCutover ? 'hub' : 'local';

	const args = input.arguments || [];
	const convergence = calculateConvergence(args);

	// Éléments d'évaluation
	const hasProblem = Boolean(
		input.subject.problemStatement && input.subject.problemStatement.trim().length > 0
	);
	const hasScope = Boolean(
		(input.subject.scope && input.subject.scope.trim().length > 0) ||
			(input.subject.sectionRef && input.subject.sectionRef.trim().length > 0)
	);
	const argsKbRefsCount = args.reduce((acc, a) => acc + (a.kbRefs?.length || 0), 0);
	const hasDoctrine = (input.doctrineConstraintsCount ?? 0) > 0 || argsKbRefsCount > 0;

	const optionsCount = input.options?.length ?? 0;
	const criteriaCount = input.criteria?.length ?? 0;
	const openQuestionsArgs = args.filter((a) => a.stance === 'question' && a.resolution === 'open');
	const openQuestions = (input.openQuestionsCount ?? 0) + openQuestionsArgs.length;

	const openObjections = args.filter((a) => a.stance === 'objection' && a.resolution === 'open');
	const blockingOpenObjections = openObjections.filter(
		(o) => classifyObjectionSeverity(o) !== 'advisory'
	);
	const fastTrackJustified = Boolean(
		input.fastTrackRationale && input.fastTrackRationale.trim().length >= 10 && optionsCount >= 1
	);
	const singleOptionJustified =
		fastTrackJustified ||
		(optionsCount === 1 &&
			typeof input.singleOptionRationale === 'string' &&
			input.singleOptionRationale.trim().length > 0);
	const verifierPassed =
		input.verifierPassed === true ||
		hasVerifierPassed(args, {
			options: input.options,
			retainedOptionId: input.decision?.retainedOptionId
		});

	// Décision affirmée dans le Hub par un décideur distinct de son auteur (K16)
	const dec = input.decision;
	const isAuthor = Boolean(
		input.actor?.userId && dec?.authorId && input.actor.userId === dec.authorId
	);
	const isDeciderRole =
		input.actor?.role === 'decider' ||
		input.actor?.role === 'domain_expert' ||
		input.actor?.role === 'lead_architect';

	const affirmedByDistinct = Boolean(
		dec &&
			dec.affirmedBy &&
			dec.authorId &&
			dec.affirmedBy !== dec.authorId &&
			(dec.status === 'active' || dec.status === 'asserted')
	);
	const leadDecided = !isHubCutover && Boolean(dec && canDecideAlone(dec.authorRole));
	const hubAffirmed = isHubCutover
		? hubLevel === 'L3_decided' || hubLevel === 'L4_specified' || affirmedByDistinct
		: leadDecided || affirmedByDistinct || Boolean(dec && dec.affirmedBy && dec.affirmedBy !== dec.authorId);

	// Sujets dérivés jusqu'à L1 au moins (A28)
	const derived = input.derivedSubjects || [];
	const derivedAllL1OrMore =
		derived.length === 0 ||
		derived.every((d) => d.level !== 'L0_named');

	const hasSpec = input.specificationPresent === true;
	const alreadyHomologatedL4 =
		input.subject.level === 'L4_specified' || input.subject.level === 'L5_archived';
	const isLeadRole =
		input.actor?.isHuman === true &&
		(input.actor?.role === 'lead_architect' ||
			input.actor?.role === 'Lead Architect');
	const isLead = alreadyHomologatedL4 || isLeadRole;

	// 1. Transition L0 -> L1
	const l0Criteria: MaturityCriterion[] = [
		{
			id: 'problem_formulated',
			label: 'Problème d’architecture formulé',
			description: 'Un énoncé clair du problème doit être renseigné dans le sujet.',
			satisfied: hasProblem,
			actionLabel: 'Formuler le problème',
			actionType: 'edit_problem',
			unblockRole: 'Architecte'
		},
		{
			id: 'scope_defined',
			label: 'Périmètre délimité',
			description: 'Le périmètre technique ou la section de rattachement doit être précisé.',
			satisfied: hasScope,
			actionLabel: 'Définir le périmètre',
			actionType: 'edit_scope',
			unblockRole: 'Architecte'
		},
		{
			id: 'doctrine_attached',
			label: 'Au moins une contrainte de la base rattachée',
			description: 'Le sujet doit être contextualisé par au moins une règle ou contrainte (#base).',
			satisfied: hasDoctrine,
			actionLabel: 'Rattacher une contrainte #base',
			actionType: 'add_doctrine_ref',
			unblockRole: 'Architecte'
		}
	];

	// 2. Transition L1 -> L2
	const l1Criteria: MaturityCriterion[] = [
		{
			id: 'options_plurality',
			label: 'Au moins 2 options d’architecture',
			description: 'La décomposition requiert au moins 2 options concurrentes.',
			satisfied: optionsCount >= 2 || singleOptionJustified,
			actionLabel: 'Créer une seconde option',
			actionType: 'add_option',
			unblockRole: 'Architecte'
		},
		{
			id: 'selection_criteria',
			label: 'Critères de choix définis',
			description: 'Des critères d’évaluation comparatifs doivent être posés.',
			satisfied: fastTrackJustified || criteriaCount >= (singleOptionJustified ? 1 : 2),
			actionLabel: 'Définir les critères',
			actionType: 'define_criteria',
			unblockRole: 'Architecte'
		},
		{
			id: 'no_open_questions',
			label: 'Aucune question de cadrage ouverte',
			description: 'Toutes les interrogations soulevées doivent être résolues.',
			satisfied: openQuestions === 0,
			actionLabel: 'Résoudre les questions ouvertes',
			actionType: 'resolve_question',
			actionTarget: openQuestionsArgs[0]?.id,
			unblockRole: 'Contributeur'
		}
	];

	// 3. Transition L2 -> L3 (🔒 Verrou : Décideur distinct K16)
	let hubAffirmationMissingReason = '';
	if (isHubCutover && !hubAffirmed) {
		hubAffirmationMissingReason =
			'Projet basculé vers le Hub : L3 requiert une affirmation formelle dans le Hub par un décideur distinct de son auteur.';
	} else if (!hubAffirmed) {
		hubAffirmationMissingReason =
			'La décision doit être affirmée par un décideur qualifié distinct de son auteur (K16).';
	}
	if (isAuthor) {
		hubAffirmationMissingReason += ' Vous êtes l’auteur de la décision, vous ne pouvez pas vous auto-valider.';
	}

	const l2Criteria: MaturityCriterion[] = [
		{
			id: 'no_open_objections',
			label: 'Aucune objection ouverte (ou risque accepté)',
			description: 'Toutes les objections doivent être levées, retirées ou acceptées en risque.',
			satisfied: blockingOpenObjections.length === 0,
			actionLabel: 'Traiter les objections',
			actionType: 'resolve_objection',
			actionTarget: blockingOpenObjections[0]?.id,
			unblockRole: 'Lead Architect / Expert'
		},
		{
			id: 'verifier_passed',
			label: 'Vérificateur d’architecture passé',
			description: 'L’agent vérificateur confronte les options à la doctrine (#base) et signale les non-conformités.',
			satisfied: verifierPassed,
			actionLabel: 'Lancer le vérificateur',
			actionType: 'run_verifier',
			unblockRole: 'Agent Vérificateur'
		},
		{
			id: 'hub_decision_affirmed',
			label: 'Décision tranchée par le Lead Architect, ou affirmée par un décideur distinct',
			description:
				'Le Lead Architect décide seul. La décision d’un autre architecte est en revue : un décideur distinct de son auteur l’affirme sur la carte de décision.',
			satisfied: hubAffirmed,
			actionLabel: 'Voir la décision à valider',
			actionType: 'hub_affirmation',
			unblockRole: 'Décideur distinct (K16)'
		}
	];

	// 4. Transition L3 -> L4 (🔒 Verrou : Lead Architect)
	const l3Criteria: MaturityCriterion[] = [
		{
			id: 'derived_subjects_l1',
			label: 'Sujets dérivés traités jusqu’à L1 au moins (A28)',
			description: 'Tous les sous-sujets enfants doivent être au minimum cadrés (L1+).',
			satisfied: derivedAllL1OrMore,
			actionLabel: 'Cadrer les sous-sujets',
			actionType: 'derive_subjects',
			unblockRole: 'Architecte'
		},
		{
			id: 'specification_drafted',
			label: 'Spécification technique rédigée',
			description: 'La formalisation DLD ou la spécification détaillée doit être rédigée.',
			satisfied: hasSpec,
			actionLabel: 'Rédiger la spécification',
			actionType: 'write_spec',
			unblockRole: 'Architecte'
		},
		{
			id: 'lead_architect_approval',
			label: 'Validation par le Lead Architect',
			description: alreadyHomologatedL4
				? 'Jalon d’ingénierie formellement homologué par le Lead Architect.'
				: isLeadRole
					? 'Votre profil (Lead Architect) vous habilite à homologuer ce sujet au niveau L4.'
					: `Homologation réservée au Lead Architect. Votre profil actuel (${input.actor?.role || 'contributeur'}) n\'a pas cette habilitation.`,
			satisfied: isLead,
			actionLabel: 'Homologation Lead Architect',
			actionType: 'lead_gate',
			unblockRole: 'Lead Architect'
		}
	];

	// 5. Transition L4 -> L5
	const l4Criteria: MaturityCriterion[] = [
		{
			id: 'archiving_signoff',
			label: 'Clôture et archivage de la décision',
			description: 'Archivage opposable scellé par le Lead Architect.',
			satisfied: isLead,
			actionLabel: 'Archiver la décision',
			actionType: 'lead_gate',
			unblockRole: 'Lead Architect'
		}
	];

	function buildTransition(
		targetLevel: MaturityLevel,
		criteria: MaturityCriterion[],
		locked: boolean,
		lockRole?: string
	): TransitionCheck {
		const unsatisfied = criteria.filter((c) => !c.satisfied);
		const allowed = unsatisfied.length === 0;
		const missingReasons = unsatisfied.map((c) => c.label);
		let unblockHint: string | undefined = undefined;

		if (!allowed) {
			const roles = Array.from(new Set(unsatisfied.map((c) => c.unblockRole).filter(Boolean)));
			unblockHint = `Déblocage par : ${roles.join(', ') || 'équipe d’architecture'}`;
		}

		return {
			targetLevel,
			allowed,
			locked,
			lockRole,
			criteria,
			missingReasons,
			unblockHint
		};
	}

	const transitions: Record<MaturityLevel, TransitionCheck> = {
		L0_named: {
			targetLevel: 'L0_named',
			allowed: true,
			locked: false,
			criteria: [],
			missingReasons: []
		},
		L1_framed: buildTransition('L1_framed', l0Criteria, false),
		L2_decomposed: buildTransition('L2_decomposed', l1Criteria, false),
		L3_decided: buildTransition('L3_decided', l2Criteria, true, 'Décideur distinct (K16)'),
		L4_specified: buildTransition('L4_specified', l3Criteria, true, 'Lead Architect'),
		L5_archived: buildTransition('L5_archived', l4Criteria, true, 'Lead Architect')
	};

	// Prochaine transition théorique
	const currentIndex = MATURITY_STEPS.indexOf(displayedLevel);
	const nextLevel = currentIndex < MATURITY_STEPS.length - 1 ? MATURITY_STEPS[currentIndex + 1] : null;
	const nextTransition = nextLevel ? transitions[nextLevel] : null;

	const isStalled = Boolean(input.subject.is_stalled);
	const stallDays = input.subject.stall_days ?? (isStalled ? 14 : 0);
	const suggestDecomposition = isStalled && (displayedLevel === 'L1_framed' || displayedLevel === 'L2_decomposed');
	const relanceMessage = suggestDecomposition
		? `Ce sujet stagne depuis ${stallDays} jours sans convergence. Il est recommandé de découper le sujet en 2 sous-sujets plus restreints pour débloquer les arbitrages.`
		: undefined;

	return {
		currentLevel,
		displayedLevel,
		sourceOfRecord,
		hubLevel,
		isStalled,
		stallDays,
		convergence,
		transitions,
		nextTransition,
		suggestDecomposition,
		relanceMessage
	};
}


export interface MilestoneContextualAction {
	id: string;
	label: string;
	description: string;
	kind: 'human' | 'agent' | 'workspace';
	agentRole?: 'challenger' | 'proposer' | 'verifier' | 'synthesizer';
	targetTab?: 'thread' | 'matrix' | 'kb' | 'cascade';
	criterionActionType?: MaturityCriterion['actionType'];
}

/**
 * Retourne les actions d'assistance (humaines, agents IA et navigation d'atelier)
 * contextualisées au jalon de maturité sélectionné dans la timeline horizontale.
 */
export function getMilestoneContextualActions(level: MaturityLevel): MilestoneContextualAction[] {
	switch (level) {
		case 'L0_named':
			return [
				{
					id: 'l0_edit_problem',
					label: '✏️ Formuler le problème',
					description: 'Renseigner la question centrale d’architecture du sujet',
					kind: 'human',
					targetTab: 'thread',
					criterionActionType: 'edit_problem'
				},
				{
					id: 'l0_open_kb',
					label: '📚 Explorer Doctrines & RFP',
					description: 'Consulter les clauses clientes et les règles doctrinales applicables',
					kind: 'workspace',
					targetTab: 'kb'
				}
			];
		case 'L1_framed':
			return [
				{
					id: 'l1_edit_problem',
					label: '✏️ Reformuler la question',
					description: 'Affiner l’énoncé du problème et l’hypothèse de cadrage',
					kind: 'human',
					targetTab: 'thread',
					criterionActionType: 'edit_problem'
				},
				{
					id: 'l1_attach_doctrine',
					label: '📌 Rattacher règle #base',
					description: 'Lier une contrainte doctrinale ou exigence au sujet',
					kind: 'human',
					targetTab: 'thread',
					criterionActionType: 'add_doctrine_ref'
				},
				{
					id: 'l1_open_kb',
					label: '📚 Voir Doctrines & Brouillon',
					description: 'Ouvrir le référentiel doctrinal et la synthèse télégraphique',
					kind: 'workspace',
					targetTab: 'kb'
				}
			];
		case 'L2_decomposed':
			return [
				{
					id: 'l2_proposer',
					label: '💡 Suggérer 2 options (@proposer)',
					description: 'Demander à l’agent @proposer de formuler des alternatives contrastées',
					kind: 'agent',
					agentRole: 'proposer',
					criterionActionType: 'add_option'
				},
				{
					id: 'l2_define_criteria',
					label: '⚖️ Définir Options & Critères',
					description: 'Ouvrir la matrice multicritères pour structurer les alternatives',
					kind: 'workspace',
					targetTab: 'matrix',
					criterionActionType: 'define_criteria'
				},
				{
					id: 'l2_split_subject',
					label: '✂️ Scinder en 2 sous-sujets',
					description: 'Découper ce sujet en sous-problèmes indépendants',
					kind: 'human',
					criterionActionType: 'derive_subjects'
				}
			];
		case 'L3_decided':
			return [
				{
					id: 'l3_verifier',
					label: '🛡️ Vérifier conformité (@verifier)',
					description: 'Confronter les options proposées aux règles doctrinales (#base)',
					kind: 'agent',
					agentRole: 'verifier',
					criterionActionType: 'run_verifier'
				},
				{
					id: 'l3_challenger',
					label: '⚔️ Challenger (@challenger)',
					description: 'Tester la robustesse des options et soulever les objections',
					kind: 'agent',
					agentRole: 'challenger'
				},
				{
					id: 'l3_synthesizer',
					label: '⚖️ Synthétiser (@synthesizer)',
					description: 'Dégager une synthèse contradictoire pour préparer l’arbitrage',
					kind: 'agent',
					agentRole: 'synthesizer'
				},
				{
					id: 'l3_arbitrate_matrix',
					label: '🔨 Évaluer & Trancher (Matrice L3)',
					description: 'Noter les options et acter la décision formelle dans la matrice',
					kind: 'workspace',
					targetTab: 'matrix',
					criterionActionType: 'hub_affirmation'
				},
				{
					id: 'l3_prepare_kb',
					label: '📦 Capitaliser',
					description: 'Préparer les candidats de capitalisation doctrinale vers le Knowledge Hub',
					kind: 'workspace',
					targetTab: 'matrix'
				}
			];
		case 'L4_specified':
			return [
				{
					id: 'l4_prepare_kb',
					label: '📦 Préparer la capitalisation',
					description: 'Capitaliser la décision vers le Knowledge Hub',
					kind: 'workspace',
					targetTab: 'matrix'
				},
				{
					id: 'l4_affirm_k16',
					label: '✍️ Co-signer la décision & Faits',
					description: 'Co-signer la décision et extraire les faits d’architecture',
					kind: 'workspace',
					targetTab: 'matrix',
					criterionActionType: 'hub_affirmation'
				},
				{
					id: 'l4_cascade',
					label: '🌿 Instruire la cascade & sous-sujets',
					description: 'Gérer les questions en cascade et les sous-sujets dérivés',
					kind: 'workspace',
					targetTab: 'cascade',
					criterionActionType: 'derive_subjects'
				},
				{
					id: 'l4_spec',
					label: '📋 Spécification télégraphique',
					description: 'Consulter ou compléter le brouillon de spécification',
					kind: 'workspace',
					targetTab: 'kb',
					criterionActionType: 'write_spec'
				}
			];
		case 'L5_archived':
			return [
				{
					id: 'l5_archive',
					label: '🔒 Homologuer & Archiver (L5)',
					description: 'Sceller la décision pour publication et capitalisation',
					kind: 'human',
					criterionActionType: 'lead_gate'
				}
			];
	}
}

export interface UnifiedMaturitySnapshotInput {
	maturityInput: MaturityComputationInput;
	criteriaInput: Omit<
		MaturityCriteriaInput,
		'computedMaturity' | 'singleOptionRationale' | 'fastTrackRationale' | 'evaluations'
	>;
}

export interface UnifiedMaturitySnapshot {
	level: MaturityLevel;
	awaitingReview: boolean;
	maturityResult: MaturityComputationResult;
	criteriaReport: MaturityTransitionsReport;
}

/**
 * Calcule un instantané unifié à partir de `computeMaturity` (seule source de vérité de niveau)
 * et alimente `computeMaturityCriteria` avec le même `effectiveLevel`.
 */
export function buildUnifiedMaturitySnapshot(
	input: UnifiedMaturitySnapshotInput
): UnifiedMaturitySnapshot {
	const maturityResult = computeMaturity(input.maturityInput);
	const criteriaReport = computeMaturityCriteria({
		...input.criteriaInput,
		subject: {
			...input.criteriaInput.subject,
			level: maturityResult.level,
			hubLevel: input.criteriaInput.isHubCutover
				? (input.criteriaInput.subject.hubLevel ?? maturityResult.level)
				: maturityResult.level
		},
		computedMaturity: maturityResult,
		singleOptionRationale: input.maturityInput.subject.singleOptionRationale,
		fastTrackRationale:
			input.maturityInput.fastTrackRationale ?? input.maturityInput.subject.fastTrackRationale,
		evaluations: input.maturityInput.evaluations
	});
	const effectiveLevel = criteriaReport.displayedLevel;
	const alignedMaturityResult =
		maturityResult.level === effectiveLevel
			? maturityResult
			: { ...maturityResult, level: effectiveLevel };
	return {
		level: effectiveLevel,
		awaitingReview: Boolean(maturityResult.awaitingReview),
		maturityResult: alignedMaturityResult,
		criteriaReport
	};
}
