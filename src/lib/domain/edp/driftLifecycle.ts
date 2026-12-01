/**
 * Règles pures du cycle de vie de la dérive (Issue #378) :
 *  - seuil de caducité (`stale`) des paquets EDP ;
 *  - validation stricte d'acteur humain (interdiction formelle de `llm-derived`) ;
 *  - validation des 3 résolutions tracées (*Remédier*, *Amender*, *Déroger*) ;
 *  - préservation / réouverture automatique des dérogations expirées ;
 *  - garde de capitalisation en Porte G4 sur validation humaine.
 *
 * Aucun I/O dans ce module (couverture unitaire >= 90/75/95/90).
 */

import type { DriftKind, DriftObjectRef, DriftSeverity, DriftState } from '../../server/edp/driftTypes.js';

export type DriftResolutionAction = 'remediated' | 'amended' | 'waived';

export const DRIFT_STALE_SEVERITY_THRESHOLD: DriftSeverity = 'high';

const SEVERITY_RANK: Record<DriftSeverity, number> = {
	low: 1,
	medium: 2,
	high: 3,
	critical: 4
};

const AUTHORIZED_DRIFT_ROLES = new Set([
	'lead_architect',
	'domain_expert',
	'domain_expert_architect',
	'enterprise_architect',
	'solution_architect',
	'security_architect',
	'infra_expert_architect',
	'network_architect',
	'cloud_architect',
	'data_architect',
	'domain_architect',
	'decider',
	'admin'
]);

const FORBIDDEN_ACTOR_PREFIXES = ['agent:', 'llm:', 'llm-', 'llm_', 'ai:', 'bot:'];

export interface DriftActorInput {
	actorId?: string | null;
	actorRole?: string | null;
	productionMode?: string | null;
}

export interface ValidationResult {
	valid: boolean;
	reason?: string;
}

export interface DriftResolutionValidationResult extends ValidationResult {
	parsedExpiresAt?: Date;
}

/**
 * Normalise le mode de production (trim + minuscules).
 */
export function normalizeProductionMode(mode: string | null | undefined): string {
	return String(mode ?? '')
		.trim()
		.toLowerCase();
}

/**
 * Indique si le mode de production correspond à `llm-derived` (insensible à la casse/espaces).
 */
export function isLlmDerivedMode(mode: string | null | undefined): boolean {
	return normalizeProductionMode(mode) === 'llm-derived';
}

/**
 * Indique si un identifiant d'acteur correspond à un agent/bot automatisé non humain.
 */
export function isAutomatedActorId(actorId: string | null | undefined): boolean {
	const lowerId = String(actorId ?? '')
		.trim()
		.toLowerCase();
	if (!lowerId) return false;
	return lowerId === 'llm' || FORBIDDEN_ACTOR_PREFIXES.some((prefix) => lowerId.startsWith(prefix));
}

/**
 * Normalise un rôle d'acteur en snake_case minuscule.
 */
export function normalizeDriftActorRole(role: string | null | undefined): string {
	return String(role ?? '')
		.trim()
		.toLowerCase()
		.replace(/[\s-]+/g, '_');
}

/**
 * Vérifie si le rôle est habilité à trancher ou résoudre un écart de dérive.
 */
export function isAuthorizedDriftActorRole(role: string | null | undefined): boolean {
	const normalized = normalizeDriftActorRole(role);
	return normalized.length > 0 && AUTHORIZED_DRIFT_ROLES.has(normalized);
}

/**
 * Vérifie que la résolution est portée par un acteur humain identifié et habilité.
 * Interdit formellement tout traitement automatique `llm-derived` ou identifiant d'agent.
 */
export function assertHumanDriftActor(actor: DriftActorInput): ValidationResult {
	if (isLlmDerivedMode(actor.productionMode)) {
		return {
			valid: false,
			reason:
				'Invariant #378 violé : toute résolution automatique ou d’origine `llm-derived` est strictement interdite.'
		};
	}

	const actorId = String(actor.actorId ?? '').trim();
	if (!actorId) {
		return {
			valid: false,
			reason: 'Acteur humain identifié requis (identifiant manquant).'
		};
	}

	if (isAutomatedActorId(actorId)) {
		return {
			valid: false,
			reason: `Identifiant non humain refusé pour la résolution de dérive : "${actorId}".`
		};
	}

	const normalizedRole = normalizeDriftActorRole(actor.actorRole);
	if (!normalizedRole) {
		return {
			valid: false,
			reason: 'Rôle d’acteur humain requis pour tracer la résolution.'
		};
	}

	if (!isAuthorizedDriftActorRole(normalizedRole)) {
		return {
			valid: false,
			reason: `Le rôle "${actor.actorRole}" n'est pas habilité à résoudre un écart de dérive.`
		};
	}

	return { valid: true };
}

/**
 * Détermine si un `DriftFinding` ouvert doit marquer l'EDP associé comme `stale`.
 */
export function shouldMarkEdpStale(
	finding: { severity: DriftSeverity; state: DriftState },
	threshold: DriftSeverity = DRIFT_STALE_SEVERITY_THRESHOLD
): boolean {
	if (finding.state !== 'open') return false;
	return SEVERITY_RANK[finding.severity] >= SEVERITY_RANK[threshold];
}

/**
 * Construit un motif explicite et traçable pour `ExecutableDecisionPackage.staleReason`,
 * contenant systématiquement la référence du `DriftFinding`.
 */
export function buildStaleReasonForFinding(finding: {
	id: string;
	severity: DriftSeverity;
	kind?: DriftKind;
	attributeKey?: string | null;
	objectRef: Pick<DriftObjectRef, 'type' | 'id' | 'name'>;
}): string {
	const objectLabel = finding.objectRef.name || finding.objectRef.id;
	const attrSuffix = finding.attributeKey ? ` (${finding.attributeKey})` : '';
	const kindLabel = finding.kind ? `${finding.kind}` : 'drift';
	return `Dérive ${finding.severity} [${kindLabel}${attrSuffix}] sur ${finding.objectRef.type} "${objectLabel}" (finding ${finding.id}).`;
}

export const buildEdpStaleReason = buildStaleReasonForFinding;

/**
 * Indique si une dérogation (`waived`) est expirée à l'instant `now`.
 */
export function isWaiverExpired(
	waiverExpiresAt: Date | string | null | undefined,
	now: Date = new Date()
): boolean {
	if (!waiverExpiresAt) return true;
	const expiryMs =
		waiverExpiresAt instanceof Date
			? waiverExpiresAt.getTime()
			: Date.parse(String(waiverExpiresAt));
	if (!Number.isFinite(expiryMs)) return true;
	return expiryMs <= now.getTime();
}

/**
 * Valide une demande de résolution humaine tracée (*Remédier*, *Amender*, *Déroger*).
 */
export function validateDriftResolution(input: {
	action: DriftResolutionAction;
	currentState: DriftState;
	actor: DriftActorInput;
	reason?: string | null;
	expiresAt?: Date | string | null;
	amendedSubjectId?: string | null;
	rehydratedAt?: Date | string | null;
	now?: Date;
}): DriftResolutionValidationResult {
	const actorCheck = assertHumanDriftActor(input.actor);
	if (!actorCheck.valid) {
		return actorCheck;
	}

	if (input.currentState !== 'open') {
		return {
			valid: false,
			reason: `Transition "${input.action}" refusée : l'écart est déjà à l'état "${input.currentState}".`
		};
	}

	if (
		(input.action === 'remediated' || input.action === 'waived') &&
		input.amendedSubjectId &&
		!input.rehydratedAt
	) {
		return {
			valid: false,
			reason: `Transition "${input.action}" refusée : un amendement (${input.amendedSubjectId}) est déjà en cours de délibération sur cet écart.`
		};
	}

	const trimmedReason = String(input.reason ?? '').trim();
	if (trimmedReason.length < 5) {
		return {
			valid: false,
			reason: 'Une justification explicite d’au moins 5 caractères est obligatoire.'
		};
	}

	const now = input.now ?? new Date();
	if (input.action === 'waived') {
		if (!input.expiresAt) {
			return {
				valid: false,
				reason: 'Une date d’expiration future (expiresAt) est obligatoire pour déroger.'
			};
		}
		const parsed =
			input.expiresAt instanceof Date ? input.expiresAt : new Date(String(input.expiresAt));
		if (Number.isNaN(parsed.getTime())) {
			return {
				valid: false,
				reason: 'La date d’expiration fournie pour la dérogation est invalide.'
			};
		}
		if (parsed.getTime() <= now.getTime()) {
			return {
				valid: false,
				reason: 'La date d’expiration de la dérogation doit être strictement postérieure à maintenant.'
			};
		}
		return { valid: true, parsedExpiresAt: parsed };
	}

	return { valid: true };
}

/**
 * Détermine le comportement de persistance lorsqu'un écart déjà enregistré est observé à nouveau :
 *  - dérogation active non expirée -> préserver `waived` ;
 *  - dérogation expirée -> rouvrir à `open` ;
 *  - amendement en cours non encore réhydraté -> préserver le suivi d'amendement ;
 *  - sinon -> `open`.
 */
export function resolvePersistStateForExistingFinding(
	existing: {
		state: DriftState;
		waiverExpiresAt?: Date | string | null;
		amendedSubjectId?: string | null;
		rehydratedAt?: Date | string | null;
	} | null,
	now: Date = new Date()
): 'open' | 'preserve_waived' | 'preserve_amended' | 'reopen_expired_waiver' {
	if (!existing) return 'open';

	if (existing.state === 'waived') {
		return isWaiverExpired(existing.waiverExpiresAt, now)
			? 'reopen_expired_waiver'
			: 'preserve_waived';
	}

	if (
		(existing.state === 'amended' || (existing.state === 'open' && existing.amendedSubjectId)) &&
		existing.amendedSubjectId &&
		!existing.rehydratedAt
	) {
		return 'preserve_amended';
	}

	return 'open';
}

/**
 * Vérifie qu'une décision (notamment révisée suite à amendement de dérive) peut alimenter
 * la Porte G4 (capitalisation vers le Knowledge Hub).
 */
export function canDecisionFeedGateG4(input: {
	actorProductionMode?: string | null;
	decision: {
		arbiterId?: string | null;
		arbiterRole?: string | null;
		productionMode?: string | null;
	} | null;
	subjectDeliberationStatus?: string | null;
	linkedEdpStatus?: string | null;
	hasHumanAssertion?: boolean;
}): { allowed: boolean; reason?: string } {
	if (isLlmDerivedMode(input.actorProductionMode)) {
		return {
			allowed: false,
			reason:
				'Invariant II violé : un acteur `llm-derived` ne peut jamais déclencher la capitalisation en Porte G4.'
		};
	}

	if (!input.decision) {
		return {
			allowed: false,
			reason: 'Aucune décision enregistrée pour alimenter la Porte G4.'
		};
	}

	if (isLlmDerivedMode(input.decision.productionMode)) {
		return {
			allowed: false,
			reason:
				'Invariant #378 : une décision d’origine `llm-derived` ne peut alimenter la Porte G4 sans validation humaine.'
		};
	}

	const arbiterCheck = assertHumanDriftActor({
		actorId: input.decision.arbiterId,
		actorRole: input.decision.arbiterRole,
		productionMode: input.decision.productionMode ?? 'human-authored'
	});
	if (!arbiterCheck.valid && !input.hasHumanAssertion) {
		return {
			allowed: false,
			reason: arbiterCheck.reason || 'La décision doit être validée par un arbitre humain habilité.'
		};
	}

	if (input.subjectDeliberationStatus === 'awaiting_review' && !input.hasHumanAssertion) {
		return {
			allowed: false,
			reason:
				'La décision révisée attend une validation humaine (affirmation par un décideur distinct) avant capitalisation G4.'
		};
	}

	if (input.linkedEdpStatus === 'stale' || input.linkedEdpStatus === 'retracted') {
		return {
			allowed: false,
			reason: `L’EDP associé est à l’état "${input.linkedEdpStatus}" : résolvez la dérive et revalidez avant la Porte G4.`
		};
	}

	return { allowed: true };
}
