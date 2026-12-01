import type { SubjectMaturity } from '$lib/types/epistemic';
import { canDecideAlone, type Criterion, type Option, type OptionEvaluation, type Decision } from './options';
import { classifyObjectionSeverity, type Argument } from './debate';

export type MaturityBlockerCode =
	| 'MISSING_PROBLEM_STATEMENT'
	| 'MISSING_CRITERIA'
	| 'INSUFFICIENT_OPTIONS'
	| 'UNEVALUATED_OPTION'
	| 'OPEN_OBJECTION'
	| 'ADVISORY_OBJECTION'
	| 'UNRESOLVED_VIOLATION'
	| 'OPEN_BLOCKING_QUESTION'
	| 'COVERAGE_INCOMPLETE'
	| 'COMPLIANCE_CHECK_INCOMPLETE'
	| 'VERIFICATION_VERDICT_UNKNOWN'
	| 'SEALED_SUBJECT';

export interface MaturityBlocker {
	code: MaturityBlockerCode;
	message: string;
	targetId?: string;
}

export interface FrameworkCoverageStatus {
	frameworkId: string;
	name?: string;
	status: 'covered' | 'partial' | 'missing' | 'unknown';
	/** Exigences attendues du référentiel actives et validées dans la base, et nombre attendu. */
	validatedCount?: number;
	expectedCount?: number;
}

export interface MaturityComputationInput {
	subject: {
		id: string;
		name: string;
		problemStatement?: string | null;
		maturityLevel?: SubjectMaturity;
		deliberationStatus?: string | null;
		/** Justification d'une option unique : certains sujets n'ont pas d'alternative réelle. */
		singleOptionRationale?: string | null;
		/** Justification explicite du mode Fast-Track G3 (décision directe motivée sans matrice complète, #442). */
		fastTrackRationale?: string | null;
	};
	criteria: Criterion[];
	options: Option[];
	evaluations: OptionEvaluation[];
	arguments: Argument[];
	requiredFrameworks?: FrameworkCoverageStatus[];
	acceptedViolations?: Array<{ typedId: string; justification: string }>;
	decision?: Decision | null;
	/** Autorise la ré-évaluation d'un sujet déjà arbitré (L3/L4) en vue d'une révision de décision. */
	allowRevision?: boolean;
	/** Active le mode Fast-Track G3 (décision directe motivée sans option homme de paille ni matrice complète, #442). */
	fastTrack?: boolean;
	/** Justification explicite du recours au mode Fast-Track G3 (au moins 10 caractères, #442). */
	fastTrackRationale?: string | null;
	/**
	 * Classification sémantique pré-calculée côté serveur par `SemanticAnchorClassifier`
	 * (clé = `argument.id`), évitant de dépendre de sous-chaînes naïves sur le texte libre.
	 */
	semanticClassification?: Record<string, 'blocking' | 'non_blocking' | 'violation' | 'compliant'>;
}

/** Alertes « vérification réglementaire incomplète » pour les référentiels applicables non couverts. */
export function coverageWarnings(frameworks: FrameworkCoverageStatus[]): MaturityBlocker[] {
	return frameworks
		.filter((fw) => fw.status !== 'covered')
		.map((fw) => {
			const counts =
				fw.expectedCount !== undefined ? ` (${fw.validatedCount ?? 0} exigence(s) validée(s) sur ${fw.expectedCount})` : '';
			return {
				code: 'COVERAGE_INCOMPLETE' as const,
				message: `Vérification réglementaire incomplète : ${fw.name || fw.frameworkId}${counts}. L'absence d'alerte sur ce référentiel ne garantit pas la conformité.`,
				targetId: fw.frameworkId
			};
		});
}

export interface MaturityComputationResult {
	level: SubjectMaturity;
	readyForArbitration: boolean;
	/** Vrai lorsque la décision a été enregistrée par un non-Lead et attend une affirmation 4-yeux (K16). */
	awaitingReview?: boolean;
	blockers: MaturityBlocker[];
	/** Alertes non bloquantes : à afficher au moment de trancher et dans le dossier. */
	warnings: MaturityBlocker[];
}

/**
 * Calcule de manière pure la maturité d'un sujet d'architecture et son éligibilité à l'arbitrage (Gate G3).
 *
 * Règles :
 * - L0_named : sujet existant mais sans cadrage suffisant.
 * - L1_framed : problemStatement non vide et au moins 2 critères (1 suffit pour une option unique justifiée).
 * - L2_decomposed : au moins 2 options évaluées sur TOUS les critères avec justification, ou une option unique
 *                   évaluée de même, avec la justification de l'absence d'alternative (singleOptionRationale).
 * - readyForArbitration : L2 atteint + aucune objection ouverte + aucune violation non couverte par acceptedViolations
 *                         + aucune question bloquante ouverte + tous les référentiels requis sont 'covered'.
 * - L3_decided : posé UNIQUEMENT suite à l'arbitrage formel (présence d'une Decision ou niveau déjà fixé à L3+).
 */
export function computeMaturity(input: MaturityComputationInput): MaturityComputationResult {
	const currentLevel = input.subject.maturityLevel;

	// Un sujet scellé (L5_archived) ne peut jamais être ré-arbitré sans descellement explicite
	if (currentLevel === 'L5_archived') {
		return {
			level: 'L5_archived',
			readyForArbitration: false,
			awaitingReview: false,
			blockers: input.allowRevision
				? [
						{
							code: 'SEALED_SUBJECT',
							message:
								'Le sujet est scellé (L5_archived) : veuillez le desceller avant de réviser la décision.'
						}
					]
				: [],
			warnings: []
		};
	}

	// Si le sujet est déjà arbitré ou spécifié et qu'on n'est pas en mode révision, on préserve son statut.
	// Exception K16 : une décision d'un non-Lead non encore affirmée reste en L2_decomposed (awaitingReview: true).
	if (
		!input.allowRevision &&
		(input.decision ||
			currentLevel === 'L3_decided' ||
			currentLevel === 'L4_specified')
	) {
		const awaitingReview = Boolean(
			input.decision &&
				!input.decision.validatedBy &&
				!canDecideAlone(input.decision.arbiterRole)
		);
		if (awaitingReview) {
			return {
				level: 'L2_decomposed',
				readyForArbitration: false,
				awaitingReview: true,
				blockers: [],
				warnings: []
			};
		}
		return {
			level: currentLevel && ['L3_decided', 'L4_specified'].includes(currentLevel)
				? currentLevel
				: 'L3_decided',
			readyForArbitration: false,
			awaitingReview: false,
			blockers: [],
			warnings: []
		};
	}

	const blockers: MaturityBlocker[] = [];
	let l1Passed = true;
	let l2Passed = true;

	// --- 1. Validation L1 (Framed) ---
	const hasProblemStatement =
		typeof input.subject.problemStatement === 'string' &&
		input.subject.problemStatement.trim().length > 0;

	if (!hasProblemStatement) {
		l1Passed = false;
		blockers.push({
			code: 'MISSING_PROBLEM_STATEMENT',
			message: "L'énoncé du problème d'architecture (problemStatement) est absent ou vide."
		});
	}

	const effectiveFastTrackRationale =
		(input.fastTrackRationale ?? input.subject.fastTrackRationale)?.trim() || '';
	const fastTrackJustified =
		input.fastTrack !== false &&
		effectiveFastTrackRationale.length >= 10 &&
		input.options.length >= 1;

	const singleOptionJustified =
		fastTrackJustified ||
		(input.options.length === 1 &&
			typeof input.subject.singleOptionRationale === 'string' &&
			input.subject.singleOptionRationale.trim().length > 0);
	const minCriteria = fastTrackJustified ? 0 : singleOptionJustified ? 1 : 2;

	if (input.criteria.length < minCriteria) {
		l1Passed = false;
		blockers.push({
			code: 'MISSING_CRITERIA',
			message: `Au moins ${minCriteria} critère(s) d'architecture requis (${input.criteria.length} défini(s)).`
		});
	}

	// --- 2. Validation L2 (Decomposed) ---
	if (input.options.length === 0 || (input.options.length === 1 && !singleOptionJustified)) {
		l2Passed = false;
		blockers.push({
			code: 'INSUFFICIENT_OPTIONS',
			message:
				input.options.length === 0
					? "Aucune option d'architecture n'est formulée."
					: "Une seule option est formulée : ajoutez une alternative, ou justifiez pourquoi il n'y en a pas de réelle."
		});
	}

	// Vérification de l'évaluation complète de chaque option sur chaque critère (levée en mode Fast-Track G3 justifié, #442)
	if (!fastTrackJustified) {
		for (const opt of input.options) {
			for (const crit of input.criteria) {
				const evaluation = input.evaluations.find(
					(e) => e.optionId === opt.id && e.criterionId === crit.id
				);
				if (!evaluation || !evaluation.justification || evaluation.justification.trim().length === 0) {
					l2Passed = false;
					blockers.push({
						code: 'UNEVALUATED_OPTION',
						message: `L'option "${opt.title}" n'est pas évaluée avec justification sur le critère "${crit.name}".`,
						targetId: opt.id
					});
				}
			}
		}
	}

	// Détermination du palier courant
	let level: SubjectMaturity = 'L0_named';
	if (l1Passed && l2Passed) {
		level = 'L2_decomposed';
	} else if (l1Passed) {
		level = 'L1_framed';
	} else {
		level = 'L0_named';
	}

	// --- 3. Validation de l'Arbitrabilité (readyForArbitration) ---
	const advisoryObjectionWarnings: MaturityBlocker[] = [];

	// a. Objections ouvertes (bloquantes vs consultatives non bloquantes, #445)
	const openObjections = input.arguments.filter(
		(a) => a.stance === 'objection' && a.resolution === 'open'
	);
	for (const obj of openObjections) {
		const severity = classifyObjectionSeverity(obj);
		if (severity === 'advisory') {
			advisoryObjectionWarnings.push({
				code: 'ADVISORY_OBJECTION',
				message: `Objection consultative (non bloquante) [${obj.claim}] : ${obj.grounds}`,
				targetId: obj.id
			});
		} else {
			blockers.push({
				code: 'OPEN_OBJECTION',
				message: `Objection non levée [${obj.claim}] : ${obj.grounds}`,
				targetId: obj.id
			});
		}
	}

	// b. Questions bloquantes ouvertes
	const openBlockingQuestions = input.arguments.filter(
		(a) =>
			a.stance === 'question' &&
			a.resolution === 'open' &&
			isBlockingQuestionArgument(a, input.semanticClassification?.[a.id])
	);
	for (const q of openBlockingQuestions) {
		blockers.push({
			code: 'OPEN_BLOCKING_QUESTION',
			message: `Question bloquante en attente de réponse humaine : ${q.claim}`,
			targetId: q.id
		});
	}

	// c. Violations doctrinales non traitées
	const acceptedViolationIds = new Set(
		(input.acceptedViolations || [])
			.filter((v) => v.justification && v.justification.trim().length > 0)
			.map((v) => v.typedId)
	);

	const violationArguments = input.arguments.filter((a) => {
		if (a.stance !== 'verification') return false;
		if (a.resolution === 'answered' || a.resolution === 'accepted_risk' || a.resolution === 'withdrawn') {
			return false;
		}
		return isViolationVerificationArgument(a);
	});

	for (const vArg of violationArguments) {
		// Est-ce couvert par un acceptedViolation ?
		const isCovered = vArg.kbRefs.some((ref) => acceptedViolationIds.has(ref));
		if (!isCovered) {
			blockers.push({
				code: 'UNRESOLVED_VIOLATION',
				message: `Violation doctrinale non couverte par une dispense formelle : ${vArg.claim}`,
				targetId: vArg.id
			});
		}
	}

	// d. Couverture réglementaire du projet : ALERTE, pas blocage. Une base de connaissances incomplète relève de
	// sa maintenance (LLMOps), pas de l'architecte qui tranche ; le blocage réglementaire porte sur les options jugées
	// non conformes par une règle validée (écart à accepter et justifier, voir l'arbitrage).
	const warnings: MaturityBlocker[] = [
		...coverageWarnings(input.requiredFrameworks ?? []),
		...advisoryObjectionWarnings
	];

	// e. Verdicts de vérification inconnus ou non structurés : ne valent JAMAIS « conforme » ;
	// ils ressortent comme avertissement d'arbitrage (issue #384).
	const unknownVerdictArgs = input.arguments.filter(
		(a) =>
			a.stance === 'verification' &&
			a.resolution === 'open' &&
			isUnknownVerificationVerdict(a)
	);
	for (const uArg of unknownVerdictArgs) {
		warnings.push({
			code: 'VERIFICATION_VERDICT_UNKNOWN',
			message: `Verdict de vérification inconnu ou non structuré (ne vaut jamais « conforme ») : ${uArg.claim}`,
			targetId: uArg.id
		});
	}

	const readyForArbitration = level === 'L2_decomposed' && blockers.length === 0;

	return {
		level,
		readyForArbitration,
		awaitingReview: false,
		blockers,
		warnings
	};
}

const NEGATED_BLOCKING_RX =
	/\b(?:non|pas|sans(?:\s+caract[èe]re)?|aucun(?:e)?)\s+bloqu\w*\b/gi;
const POSITIVE_BLOCKING_RX =
	/\b(?:bloqu\w*|incompatibilit[ée]\s+majeure|suspend\w*|emp[êe]ch\w*\s+(?:la\s+)?validation)\b/i;

const NEGATED_VIOLATION_RX =
	/\b(?:aucun(?:e)?|sans|pas\s+de)\s+(?:violat\w*|non[- ]conform\w*)\b/gi;
const POSITIVE_VIOLATION_RX =
	/\b(?:violat\w*|non[- ]conform\w*|infraction|d[ée]rogation\s+requise)\b/i;

function isBlockingQuestionArgument(
	arg: Argument,
	semanticHint?: 'blocking' | 'non_blocking' | 'violation' | 'compliant'
): boolean {
	const structured = (arg as Argument & { blocking?: boolean }).blocking;
	if (typeof structured === 'boolean') return structured;
	if (semanticHint === 'blocking') return true;
	if (semanticHint === 'non_blocking') return false;

	const stripped = `${arg.claim} ${arg.grounds}`.replace(NEGATED_BLOCKING_RX, ' ');
	return POSITIVE_BLOCKING_RX.test(stripped);
}

/**
 * Retourne vrai uniquement si l'argument de vérification porte un verdict structuré `violates`.
 * Le blocage ne s'appuie jamais sur une heuristique regex/sémantique sur texte libre (issue #384).
 */
export function isViolationVerificationArgument(arg: Argument): boolean {
	return arg.stance === 'verification' && arg.verdict === 'violates';
}

/**
 * Retourne vrai si un argument de vérification a un verdict `unknown` ou absent.
 * Un verdict inconnu ne vaut jamais « conforme ».
 */
export function isUnknownVerificationVerdict(arg: Argument): boolean {
	return arg.stance === 'verification' && (!arg.verdict || arg.verdict === 'unknown');
}

/**
 * Indice d'affichage uniquement (jamais bloquant) pour signaler visuellement un texte
 * semblant évoquer une non-conformité même en l'absence de verdict structuré.
 */
export function isDisplayViolationHint(
	arg: Argument,
	semanticHint?: 'blocking' | 'non_blocking' | 'violation' | 'compliant'
): boolean {
	if (arg.verdict === 'violates') return true;
	if (arg.verdict === 'compliant' || arg.verdict === 'not_applicable') return false;
	if (semanticHint === 'violation') return true;
	if (semanticHint === 'compliant') return false;
	const stripped = `${arg.claim} ${arg.grounds}`.replace(NEGATED_VIOLATION_RX, ' ');
	return POSITIVE_VIOLATION_RX.test(stripped);
}
