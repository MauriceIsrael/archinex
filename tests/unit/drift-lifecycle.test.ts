import { describe, it, expect } from 'vitest';
import {
	DRIFT_STALE_SEVERITY_THRESHOLD,
	normalizeProductionMode,
	isLlmDerivedMode,
	isAutomatedActorId,
	normalizeDriftActorRole,
	isAuthorizedDriftActorRole,
	assertHumanDriftActor,
	shouldMarkEdpStale,
	buildStaleReasonForFinding,
	isWaiverExpired,
	validateDriftResolution,
	resolvePersistStateForExistingFinding,
	canDecisionFeedGateG4
} from '../../src/lib/domain/edp/driftLifecycle';

describe('Domain EDP — Drift Lifecycle (#378)', () => {
	it('normalise et valide les rôles autorisés pour la résolution de dérive', () => {
		expect(normalizeDriftActorRole('  Lead Architect  ')).toBe('lead_architect');
		expect(normalizeDriftActorRole('domain-expert')).toBe('domain_expert');
		expect(normalizeDriftActorRole(null)).toBe('');

		expect(isAuthorizedDriftActorRole('lead_architect')).toBe(true);
		expect(isAuthorizedDriftActorRole('Lead Architect')).toBe(true);
		expect(isAuthorizedDriftActorRole('domain_expert')).toBe(true);
		expect(isAuthorizedDriftActorRole('security_architect')).toBe(true);
		expect(isAuthorizedDriftActorRole('decider')).toBe(true);
		expect(isAuthorizedDriftActorRole('viewer')).toBe(false);
		expect(isAuthorizedDriftActorRole('contributor')).toBe(false);
		expect(isAuthorizedDriftActorRole('')).toBe(false);
	});

	it('refuse tout acteur llm-derived, non identifié, agent ou rôle non habilité', () => {
		expect(
			assertHumanDriftActor({
				actorId: 'alice',
				actorRole: 'lead_architect',
				productionMode: 'llm-derived'
			})
		).toMatchObject({ valid: false });

		expect(
			assertHumanDriftActor({
				actorId: '   ',
				actorRole: 'lead_architect',
				productionMode: 'human-authored'
			})
		).toMatchObject({ valid: false });

		for (const badId of ['llm', 'agent:synthesizer', 'llm:auto', 'llm-bot', 'llm_worker', 'ai:helper', 'bot:sync']) {
			expect(
				assertHumanDriftActor({
					actorId: badId,
					actorRole: 'lead_architect',
					productionMode: 'human-authored'
				}).valid
			).toBe(false);
		}

		expect(
			assertHumanDriftActor({
				actorId: 'alice',
				actorRole: '',
				productionMode: 'human-authored'
			})
		).toMatchObject({ valid: false });

		expect(
			assertHumanDriftActor({
				actorId: 'alice',
				actorRole: 'viewer',
				productionMode: 'human-authored'
			})
		).toMatchObject({ valid: false });

		expect(
			assertHumanDriftActor({
				actorId: 'alice',
				actorRole: 'Lead Architect',
				productionMode: 'human-authored'
			})
		).toEqual({ valid: true });
	});

	it('déclenche le statut stale uniquement sur finding open de sévérité >= high et construit staleReason', () => {
		expect(DRIFT_STALE_SEVERITY_THRESHOLD).toBe('high');
		expect(shouldMarkEdpStale({ severity: 'critical', state: 'open' })).toBe(true);
		expect(shouldMarkEdpStale({ severity: 'high', state: 'open' })).toBe(true);
		expect(shouldMarkEdpStale({ severity: 'medium', state: 'open' })).toBe(false);
		expect(shouldMarkEdpStale({ severity: 'low', state: 'open' })).toBe(false);
		expect(shouldMarkEdpStale({ severity: 'critical', state: 'waived' })).toBe(false);
		expect(shouldMarkEdpStale({ severity: 'high', state: 'remediated' })).toBe(false);

		const reason = buildStaleReasonForFinding({
			id: 'find-123',
			severity: 'high',
			kind: 'attribute_mismatch',
			attributeKey: 'device_type',
			objectRef: { type: 'dcim.device', id: 'dev-1', name: 'compute-01' }
		});
		expect(reason).toContain('find-123');
		expect(reason).toContain('compute-01');
		expect(reason).toContain('device_type');

		const fallbackReason = buildStaleReasonForFinding({
			id: 'find-456',
			severity: 'critical',
			objectRef: { type: 'dcim.device', id: 'dev-2' }
		});
		expect(fallbackReason).toContain('find-456');
		expect(fallbackReason).toContain('dev-2');
		expect(fallbackReason).toContain('drift');
	});

	it('évalue correctement l’expiration des dérogations (waiver)', () => {
		const now = new Date('2026-11-28T12:00:00.000Z');
		expect(isWaiverExpired(null, now)).toBe(true);
		expect(isWaiverExpired(undefined, now)).toBe(true);
		expect(isWaiverExpired('not-a-date', now)).toBe(true);
		expect(isWaiverExpired('2026-11-28T11:59:59.000Z', now)).toBe(true);
		expect(isWaiverExpired(now, now)).toBe(true);
		expect(isWaiverExpired(new Date('2026-12-05T12:00:00.000Z'), now)).toBe(false);
		expect(isWaiverExpired('2026-12-05T12:00:00.000Z')).toBeTypeOf('boolean');
	});

	it('valide les transitions de résolution Remédier, Amender et Déroger avec raison et échéance future', () => {
		const now = new Date('2026-11-28T12:00:00.000Z');
		const human = { actorId: 'alice', actorRole: 'lead_architect', productionMode: 'human-authored' };

		expect(
			validateDriftResolution({
				action: 'remediated',
				currentState: 'open',
				actor: { ...human, productionMode: 'llm-derived' },
				reason: 'Correction automatique',
				now
			}).valid
		).toBe(false);

		expect(
			validateDriftResolution({
				action: 'remediated',
				currentState: 'remediated',
				actor: human,
				reason: 'Déjà résolu',
				now
			}).valid
		).toBe(false);

		expect(
			validateDriftResolution({
				action: 'remediated',
				currentState: 'open',
				actor: human,
				reason: 'ok',
				now
			}).valid
		).toBe(false);

		expect(
			validateDriftResolution({
				action: 'remediated',
				currentState: 'open',
				actor: human,
				reason: 'Châssis remplacé en salle conformément au plan.',
				now
			})
		).toEqual({ valid: true });

		expect(
			validateDriftResolution({
				action: 'amended',
				currentState: 'open',
				actor: human,
				reason: 'Alignement de la décision sur le nouveau profil matériel.',
				now
			})
		).toEqual({ valid: true });

		expect(
			validateDriftResolution({
				action: 'waived',
				currentState: 'open',
				actor: human,
				reason: 'Fenêtre de migration temporaire approuvée.',
				expiresAt: null,
				now
			}).valid
		).toBe(false);

		expect(
			validateDriftResolution({
				action: 'waived',
				currentState: 'open',
				actor: human,
				reason: 'Fenêtre de migration temporaire approuvée.',
				expiresAt: 'invalid-date',
				now
			}).valid
		).toBe(false);

		expect(
			validateDriftResolution({
				action: 'waived',
				currentState: 'open',
				actor: human,
				reason: 'Fenêtre de migration temporaire approuvée.',
				expiresAt: '2026-11-28T12:00:00.000Z',
				now
			}).valid
		).toBe(false);

		const futureDate = new Date('2026-12-15T12:00:00.000Z');
		const waivedOk = validateDriftResolution({
			action: 'waived',
			currentState: 'open',
			actor: human,
			reason: 'Dérogation temporaire validée par le comité.',
			expiresAt: futureDate.toISOString(),
			now
		});
		expect(waivedOk.valid).toBe(true);
		expect(waivedOk.parsedExpiresAt?.toISOString()).toBe(futureDate.toISOString());

		const waivedDateObj = validateDriftResolution({
			action: 'waived',
			currentState: 'open',
			actor: human,
			reason: 'Dérogation avec objet Date valide.',
			expiresAt: futureDate,
			now
		});
		expect(waivedDateObj.valid).toBe(true);
	});

	it('préserve les dérogations valides, rouvre les dérogations expirées et préserve les amendements en cours', () => {
		const now = new Date('2026-11-28T12:00:00.000Z');
		expect(resolvePersistStateForExistingFinding(null, now)).toBe('open');
		expect(
			resolvePersistStateForExistingFinding(
				{ state: 'waived', waiverExpiresAt: '2026-12-01T00:00:00.000Z' },
				now
			)
		).toBe('preserve_waived');
		expect(
			resolvePersistStateForExistingFinding(
				{ state: 'waived', waiverExpiresAt: '2026-11-28T11:00:00.000Z' },
				now
			)
		).toBe('reopen_expired_waiver');
		expect(
			resolvePersistStateForExistingFinding(
				{ state: 'open', amendedSubjectId: 'subj-amend-1', rehydratedAt: null },
				now
			)
		).toBe('preserve_amended');
		expect(
			resolvePersistStateForExistingFinding(
				{ state: 'amended', amendedSubjectId: 'subj-amend-1', rehydratedAt: null },
				now
			)
		).toBe('preserve_amended');
		expect(
			resolvePersistStateForExistingFinding(
				{ state: 'remediated', amendedSubjectId: null, rehydratedAt: null },
				now
			)
		).toBe('open');
	});

	it('applique la garde Porte G4 uniquement sur décision validée par un humain et EDP non stale', () => {
		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'llm-derived',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'human-authored' }
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: null
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'llm-derived' }
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'agent:synthesizer', arbiterRole: 'lead_architect', productionMode: 'human-authored' },
				hasHumanAssertion: false
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'bob', arbiterRole: 'domain_expert', productionMode: 'human-authored' },
				subjectDeliberationStatus: 'awaiting_review',
				hasHumanAssertion: false
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'human-authored' },
				subjectDeliberationStatus: 'arbitrated',
				linkedEdpStatus: 'stale'
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'human-authored' },
				subjectDeliberationStatus: 'arbitrated',
				linkedEdpStatus: 'retracted'
			}).allowed
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'bob', arbiterRole: 'domain_expert', productionMode: 'human-authored' },
				subjectDeliberationStatus: 'awaiting_review',
				linkedEdpStatus: 'validated',
				hasHumanAssertion: true
			})
		).toEqual({ allowed: true });

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'human-authored' },
				subjectDeliberationStatus: 'arbitrated',
				linkedEdpStatus: null
			})
		).toEqual({ allowed: true });
	});

	it('normalise productionMode et identifiants automatisés contre tout contournement casse/espaces et bloque les conflits d’amendement en cours', () => {
		expect(normalizeProductionMode('  LLM-Derived  ')).toBe('llm-derived');
		expect(normalizeProductionMode(null)).toBe('');
		expect(isLlmDerivedMode('LLM-DERIVED')).toBe(true);
		expect(isLlmDerivedMode('  llm-derived  ')).toBe(true);
		expect(isLlmDerivedMode('human-authored')).toBe(false);

		expect(isAutomatedActorId('AGENT:UPPER')).toBe(true);
		expect(isAutomatedActorId('  AI:helper  ')).toBe(true);
		expect(isAutomatedActorId('BOT:sync')).toBe(true);
		expect(isAutomatedActorId('LLM')).toBe(true);
		expect(isAutomatedActorId('alice')).toBe(false);
		expect(isAutomatedActorId('')).toBe(false);

		expect(
			assertHumanDriftActor({
				actorId: 'alice',
				actorRole: 'lead_architect',
				productionMode: 'LLM-DERIVED'
			}).valid
		).toBe(false);
		expect(
			assertHumanDriftActor({
				actorId: 'alice',
				actorRole: 'lead_architect',
				productionMode: '  llm-derived  '
			}).valid
		).toBe(false);
		expect(
			assertHumanDriftActor({
				actorId: 'AGENT:UPPER',
				actorRole: 'lead_architect',
				productionMode: 'human-authored'
			}).valid
		).toBe(false);

		expect(
			canDecisionFeedGateG4({
				actorProductionMode: '  LLM-DERIVED  ',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'human-authored' }
			}).allowed
		).toBe(false);
		expect(
			canDecisionFeedGateG4({
				actorProductionMode: 'human-authored',
				decision: { arbiterId: 'alice', arbiterRole: 'lead_architect', productionMode: 'LLM-DERIVED' }
			}).allowed
		).toBe(false);

		const now = new Date('2026-11-28T12:00:00.000Z');
		const human = { actorId: 'alice', actorRole: 'lead_architect', productionMode: 'human-authored' };
		expect(
			validateDriftResolution({
				action: 'remediated',
				currentState: 'open',
				actor: human,
				reason: 'Tentative de court-circuit pendant amendement.',
				amendedSubjectId: 'subj-amend-1',
				rehydratedAt: null,
				now
			}).valid
		).toBe(false);
		expect(
			validateDriftResolution({
				action: 'waived',
				currentState: 'open',
				actor: human,
				reason: 'Tentative de dérogation pendant amendement.',
				expiresAt: '2026-12-10T12:00:00.000Z',
				amendedSubjectId: 'subj-amend-1',
				rehydratedAt: null,
				now
			}).valid
		).toBe(false);
		expect(
			validateDriftResolution({
				action: 'amended',
				currentState: 'open',
				actor: human,
				reason: 'Idempotence amendement en cours.',
				amendedSubjectId: 'subj-amend-1',
				rehydratedAt: null,
				now
			}).valid
		).toBe(true);
	});
});
