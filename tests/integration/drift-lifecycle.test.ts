import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { prisma } from '../../src/lib/server/prisma';
import { llmopsClient } from '../../src/lib/server/llmops/client';
import { computeIntentHash, persistDriftFindings } from '../../src/lib/server/edp/driftService';
import {
	amendDriftFinding,
	rehydrateAmendedSubjectEdp,
	remediateDriftFinding,
	waiveDriftFinding
} from '../../src/lib/server/edp/driftLifecycleService';
import {
	batchRatifyProjectType2Slots,
	buildProjectCompletenessLedger
} from '../../src/lib/server/edp/decisionSlotRegistry';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadOntologyCatalog } from '../../src/lib/server/edp/ontologyClient';
import { reconcileProject } from '../../src/lib/server/edp/reconciliationJob';
import { getProjectDriftOverview } from '../../src/lib/server/edp/driftOverviewService';
import { recordArbitrationDecision } from '../../src/lib/server/projects/arbitrationDb';
import {
	createCriterion,
	createOption,
	upsertEvaluation
} from '../../src/lib/server/projects/optionsDb';
import {
	prepareSubjectKbCandidates,
	submitSubjectKbCandidates
} from '../../src/lib/server/projects/capitalizationDb';
import { POST as resolvePost } from '../../src/routes/api/projects/[projectId]/drift/[findingId]/resolve/+server';
import { POST as rehydratePost } from '../../src/routes/api/projects/[projectId]/drift/[findingId]/rehydrate/+server';
import { GET as workbenchGet } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/workbench/+server';
import { POST as assertDecisionPost } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/decision/assert/+server';

const RUN = `dl378_${Date.now()}`;
const PROJECT_ID = `proj_${RUN}`;
const SCOPE = `dl378-${Date.now().toString().slice(-6)}`;
const SUBJECT_ID = `sub_${RUN}`;
const DECISION_ID = `dec_${RUN}`;
const EDP_ID = `edp_${RUN}`;
const LEAD_USER_ID = `usr_lead_${RUN}`;
const EXPERT_USER_ID = `usr_exp_${RUN}`;

const FROZEN_INVENTORY = {
	subject_id: SUBJECT_ID,
	nautobot_planned_devices: [
		{
			id: 'dev-lc-01',
			name: 'compute-lc-01',
			device_type: 'Generic-Server-2U',
			role: 'compute',
			site: 'dc-west',
			status: 'planned',
			oob_ip: '10.60.0.10/24'
		}
	]
};

const FROZEN_EDP_CONTENT = JSON.stringify({
	metadata: {
		id: EDP_ID,
		title: 'EDP Socle Compute',
		status: 'validated',
		revision: 1
	},
	decision_context: {
		problem: 'Standardiser les serveurs de calcul',
		decision: 'Generic-Server-2U avec réseau OOB',
		ontology_bindings: []
	},
	hydratedInventory: FROZEN_INVENTORY
});

function createSimulatedNautobotFetch(deviceType: string, status = 'active'): typeof fetch {
	return async (input, init) => {
		const url = new URL(String(input));
		const method = (init?.method || 'GET').toUpperCase();
		if (url.pathname === '/api/status/') {
			return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
		}
		if (url.pathname === '/api/extras/tags/') {
			return new Response(JSON.stringify({ results: [] }), { status: 200 });
		}
		if (url.pathname === '/api/dcim/devices/' && method === 'GET') {
			return new Response(
				JSON.stringify({
					results: [
						{
							id: 'aaaa1111-1111-4111-8111-111111111111',
							name: `${SCOPE}--compute-lc-01`,
							device_type: { model: deviceType },
							role: { name: 'compute' },
							location: { name: 'dc-west' },
							status: { value: status },
							custom_fields: {
								archinex_project: PROJECT_ID,
								archinex_subject_id: SUBJECT_ID,
								archinex_decision_id: DECISION_ID,
								archinex_decision_revision: 1,
								archinex_clause_refs: ['REQ-HW-01'],
								oob_ip: '10.60.0.10/24'
							}
						}
					]
				}),
				{ status: 200 }
			);
		}
		if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
			return new Response(JSON.stringify({ id: 'nb-created-1', status: 'ok' }), { status: 200 });
		}
		return new Response(JSON.stringify({ results: [] }), { status: 200 });
	};
}

function buildRouteEvent(params: {
	projectId: string;
	findingId?: string;
	subjectId?: string;
	body?: unknown;
	userId?: string;
	role?: string;
	productionMode?: string;
}) {
	const userId = params.userId ?? LEAD_USER_ID;
	const role = params.role ?? 'lead_architect';
	const headers = new Headers({
		'content-type': 'application/json',
		'x-user-id': userId,
		'x-user-role': role,
		'x-production-mode': params.productionMode ?? 'human-authored'
	});
	return {
		params: {
			projectId: params.projectId,
			...(params.findingId ? { findingId: params.findingId } : {}),
			...(params.subjectId ? { subjectId: params.subjectId } : {})
		},
		locals: {
			session: {
				user: {
					id: userId,
					email: `${userId}@archinex.local`,
					name: userId,
					role: 'user'
				},
				expires: new Date(Date.now() + 3_600_000).toISOString()
			}
		},
		request: {
			url: 'http://localhost/api/test',
			headers,
			json: async () => params.body
		}
	} as any;
}

describe('Issue #378 — Cycle de vie complet de la dérive (stale, notifications, Remédier/Amender/Déroger, Porte G4)', () => {
	beforeAll(async () => {
		vi.spyOn(llmopsClient, 'checkOption').mockResolvedValue({ verdicts: [], offline: false } as never);

		await prisma.user.createMany({
			data: [
				{
					id: LEAD_USER_ID,
					email: `${LEAD_USER_ID}@archinex.local`,
					name: 'Alice Lead',
					passwordHash: 'hash',
					role: 'user'
				},
				{
					id: EXPERT_USER_ID,
					email: `${EXPERT_USER_ID}@archinex.local`,
					name: 'Bob Expert',
					passwordHash: 'hash',
					role: 'user'
				}
			]
		});

		await prisma.project.create({
			data: {
				id: PROJECT_ID,
				title: 'Projet Cycle de vie dérive 378',
				shortName: 'DL378',
				type: 'generic_blueprint',
				badge: 'TEST',
				description: 'Test E2E cycle de vie dérive #378',
				strategy: JSON.stringify({
					nautobot: {
						url: 'https://nautobot.test.local',
						token: 'tok-378',
						isolationPrefix: SCOPE,
						isolateByProject: true
					}
				})
			}
		});

		await prisma.projectMember.createMany({
			data: [
				{
					projectId: PROJECT_ID,
					userId: LEAD_USER_ID,
					role: 'lead_architect',
					domains: JSON.stringify(['infrastructure'])
				},
				{
					projectId: PROJECT_ID,
					userId: EXPERT_USER_ID,
					role: 'domain_expert',
					domains: JSON.stringify(['infrastructure'])
				}
			]
		});

		await prisma.subject.create({
			data: {
				id: SUBJECT_ID,
				projectId: PROJECT_ID,
				sectionRef: '§1.1',
				name: 'Socle Serveurs Compute',
				domain: 'infrastructure',
				problemStatement: 'Définir la configuration matérielle des noeuds de calcul.',
				maturityLevel: 'L3_decided',
				deliberationStatus: 'arbitrated'
			}
		});

		const opt = await prisma.option.create({
			data: {
				id: `opt_${RUN}_orig`,
				subjectId: SUBJECT_ID,
				title: 'Generic-Server-2U',
				summary: 'Profil serveur standard',
				origin: 'human',
				status: 'retained',
				author: LEAD_USER_ID,
				role: 'lead_architect',
				productionMode: 'human-authored'
			}
		});

		await prisma.decision.create({
			data: {
				id: DECISION_ID,
				subjectId: SUBJECT_ID,
				retainedOptionId: opt.id,
				rejected: '[]',
				rationale: 'Choix matériel de référence.',
				reversibility: 'reversible',
				arbiterId: LEAD_USER_ID,
				arbiterRole: 'lead_architect',
				decidedAt: new Date('2026-11-20T10:00:00.000Z')
			}
		});

		await prisma.executableDecisionPackage.create({
			data: {
				id: EDP_ID,
				decisionId: DECISION_ID,
				subjectId: SUBJECT_ID,
				revision: 1,
				status: 'validated',
				content: FROZEN_EDP_CONTENT,
				policyHash: computeIntentHash(FROZEN_INVENTORY),
				productionMode: 'human-authored',
				validatorId: LEAD_USER_ID,
				validatorRole: 'lead_architect',
				validatedAt: new Date('2026-11-20T10:05:00.000Z')
			}
		});
	});

	afterAll(async () => {
		await prisma.kbNotification.deleteMany({
			where: { userId: { in: [LEAD_USER_ID, EXPERT_USER_ID] } }
		});
		await prisma.domainEvent.deleteMany({ where: { projectId: PROJECT_ID } });
		await prisma.driftFinding.deleteMany({ where: { projectId: PROJECT_ID } });
		await prisma.reconciliationRun.deleteMany({ where: { projectId: PROJECT_ID } });
		await prisma.projectReconciliationState.deleteMany({ where: { projectId: PROJECT_ID } });
		await prisma.executableDecisionPackage.deleteMany({
			where: { OR: [{ id: EDP_ID }, { decisionId: DECISION_ID }, { subjectId: { startsWith: 'subj-amend-' } }] }
		});
		await prisma.project.deleteMany({ where: { id: PROJECT_ID } });
		await prisma.user.deleteMany({ where: { id: { in: [LEAD_USER_ID, EXPERT_USER_ID] } } });
		rmSync(resolve(process.cwd(), '.archinex-catalogs', `${PROJECT_ID}.json`), { force: true });
	});

	it('1. Parcours E2E : dérive -> EDP stale -> DomainEvent & notifications -> refus llm-derived -> Amender -> décision révisée -> réhydratation -> finding clôturé', async () => {
		const t1 = new Date('2026-11-28T10:00:00.000Z');
		const rec1 = await reconcileProject(PROJECT_ID, {
			trigger: 'manual',
			fetchImpl: createSimulatedNautobotFetch('Alt-Server-1U', 'active'),
			now: () => t1
		});
		expect(rec1.status).toBe('succeeded');
		expect(rec1.openFindingsCount).toBe(1);

		// A. EDP marqué stale avec staleReason référençant le finding
		const edpStale = await prisma.executableDecisionPackage.findUnique({ where: { id: EDP_ID } });
		expect(edpStale?.status).toBe('stale');

		const finding = await prisma.driftFinding.findFirst({
			where: { projectId: PROJECT_ID, state: 'open' }
		});
		expect(finding).not.toBeNull();
		expect(edpStale?.staleReason).toContain(finding!.id);

		// B. DomainEvent + KbNotification + alerte dans /workbench
		const staleEvt = await prisma.domainEvent.findFirst({
			where: { projectId: PROJECT_ID, entityId: EDP_ID, type: 'EDP_MARKED_STALE' }
		});
		expect(staleEvt).not.toBeNull();

		const notifications = await prisma.kbNotification.findMany({
			where: {
				userId: { in: [LEAD_USER_ID, EXPERT_USER_ID] },
				eventType: 'drift.detected'
			}
		});
		expect(notifications.length).toBeGreaterThanOrEqual(1);

		const wbRes = await workbenchGet(
			buildRouteEvent({ projectId: PROJECT_ID, subjectId: SUBJECT_ID })
		);
		expect(wbRes.status).toBe(200);
		const wbBody = await wbRes.json();
		expect(wbBody.driftAlerts.staleEdps).toHaveLength(1);
		expect(wbBody.driftAlerts.findings.some((f: any) => f.id === finding!.id)).toBe(true);
		expect(wbBody.driftEvents.length).toBeGreaterThanOrEqual(1);

		// Porte G4 bloquée tant que l'EDP est stale
		await expect(
			prepareSubjectKbCandidates(SUBJECT_ID, {
				userId: LEAD_USER_ID,
				role: 'lead_architect',
				productionMode: 'human-authored'
			})
		).rejects.toThrow(/stale/);

		// C. Rejet strict de toute résolution `llm-derived` (API & service)
		const llmResolveRes = await resolvePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				productionMode: 'llm-derived',
				body: { resolution: 'remediated', reason: 'Tentative agent automatique' }
			})
		);
		expect(llmResolveRes.status).toBe(422);

		await expect(
			remediateDriftFinding({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				actor: { userId: 'agent:auto', role: 'lead_architect', productionMode: 'llm-derived' },
				reason: 'Tentative automatique'
			})
		).rejects.toThrow(/llm-derived/);

		await expect(
			waiveDriftFinding({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'llm-derived' },
				reason: 'Dérogation auto interdite',
				expiresAt: new Date(Date.now() + 86_400_000)
			})
		).rejects.toThrow(/llm-derived/);

		await expect(
			amendDriftFinding({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'llm-derived' },
				reason: 'Amendement auto interdit'
			})
		).rejects.toThrow(/llm-derived/);

		// Rejet casse/espaces sur `x-production-mode` (Défaut 3)
		const upperModeRes = await resolvePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				productionMode: 'LLM-DERIVED',
				body: { resolution: 'remediated', reason: 'Tentative contournement majuscules' }
			})
		);
		expect(upperModeRes.status).toBe(422);

		const paddedModeRes = await resolvePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				productionMode: '  llm-derived  ',
				body: { resolution: 'remediated', reason: 'Tentative contournement espaces' }
			})
		);
		expect(paddedModeRes.status).toBe(422);

		// Rejet de réhydratation avant `Amender` (Défaut 1)
		const prematureRehydrateRes = await rehydratePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				body: { amendedSubjectId: SUBJECT_ID, dryRun: true }
			})
		);
		expect(prematureRehydrateRes.status).toBe(422);

		// Rejet d'un rôle non habilité (403)
		const viewerRes = await resolvePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				role: 'viewer',
				body: { resolution: 'remediated', reason: 'Tentative par un lecteur non autorisé' }
			})
		);
		expect(viewerRes.status).toBe(403);

		// D. Résolution *Amender* via API
		const amendRes = await resolvePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				body: {
					resolution: 'amended',
					reason: 'Le profil matériel Alt-Server-1U devient le nouveau standard validé.'
				}
			})
		);
		expect(amendRes.status).toBe(200);
		const amendBody = await amendRes.json();
		expect(amendBody.status).toBe('ok');
		const amendedSubjectId: string = amendBody.amendedSubject.id;
		expect(amendedSubjectId).toBeTruthy();

		// Conflit d'état : impossible de déroger ou remédier tant que l'amendement est en attente de réhydratation (Défaut 5)
		await expect(
			waiveDriftFinding({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				reason: 'Tentative de dérogation concurrente',
				expiresAt: new Date(Date.now() + 86_400_000)
			})
		).rejects.toThrow(/amendement.*en cours/i);

		await expect(
			remediateDriftFinding({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				reason: 'Tentative de remédiation concurrente'
			})
		).rejects.toThrow(/amendement.*en cours/i);

		// E. Délibération et arbitrage sur le nouveau sujet d'amendement par un expert domaine (en attente d'affirmation humaine)
		const expertActor = {
			userId: EXPERT_USER_ID,
			role: 'domain_expert',
			domains: ['infrastructure'],
			productionMode: 'human-authored'
		};
		const c1 = await createCriterion(
			amendedSubjectId,
			{ name: 'Disponibilité', description: 'Continuité matérielle', kind: 'nfr', weight: 5 },
			expertActor
		);
		const c2 = await createCriterion(
			amendedSubjectId,
			{ name: 'Standardisation', description: 'Alignement CMDB', kind: 'compliance', weight: 4 },
			expertActor
		);
		const amendOpts = await prisma.option.findMany({ where: { subjectId: amendedSubjectId } });
		expect(amendOpts.length).toBeGreaterThanOrEqual(2);
		const retainedOpt = amendOpts[0];
		const rejectedOpt = amendOpts[1];

		for (const opt of [retainedOpt, rejectedOpt]) {
			await upsertEvaluation(
				amendedSubjectId,
				{
					optionId: opt.id,
					criterionId: c1.id,
					score: opt.id === retainedOpt.id ? 2 : 0,
					justification: 'Évaluation critère 1'
				},
				expertActor
			);
			await upsertEvaluation(
				amendedSubjectId,
				{
					optionId: opt.id,
					criterionId: c2.id,
					score: opt.id === retainedOpt.id ? 2 : -1,
					justification: 'Évaluation critère 2'
				},
				expertActor
			);
		}

		const revisedDecision = await recordArbitrationDecision(
			amendedSubjectId,
			{
				retainedOptionId: retainedOpt.id,
				rejected: [{ optionId: rejectedOpt.id, reason: 'Option non retenue après revue.' }],
				rationale: 'Adoption du modèle Alt-Server-1U comme nouvelle intention opposable.',
				reversibility: 'reversible',
				complianceCheckDerogation: {
					acknowledged: true,
					reason: 'Revue hors ligne tracée pour le test cycle de vie.'
				}
			},
			expertActor
		);
		expect(revisedDecision.id).toBeTruthy();

		// Tant que le sujet amendé est en `awaiting_review`, la Porte G4 et la réhydratation doivent bloquer
		await expect(
			prepareSubjectKbCandidates(amendedSubjectId, expertActor)
		).rejects.toThrow(/validation humaine/);

		await expect(
			rehydrateAmendedSubjectEdp({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				dryRun: true
			})
		).rejects.toThrow(/validation humaine/);

		// F. Affirmation humaine distincte (K16) par le Lead Architect
		const assertRes = await assertDecisionPost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				subjectId: amendedSubjectId,
				userId: LEAD_USER_ID,
				role: 'lead_architect',
				body: { facts: [] }
			})
		);
		expect(assertRes.status).toBe(200);

		// Porte G4 désormais autorisée après validation humaine
		const g4Prep = await prepareSubjectKbCandidates(amendedSubjectId, {
			userId: LEAD_USER_ID,
			role: 'lead_architect',
			productionMode: 'human-authored'
		});
		expect(g4Prep.candidates.length).toBeGreaterThanOrEqual(1);

		// Mais refusée si l'acteur de soumission G4 est llm-derived ou identifiant agent ou rôle non habilité (Défauts 2 & 3)
		await expect(
			submitSubjectKbCandidates(amendedSubjectId, g4Prep.candidates, {
				userId: 'agent:g4',
				role: 'lead_architect',
				productionMode: 'llm-derived'
			})
		).rejects.toThrow(/Invariant II violé/);

		await expect(
			prepareSubjectKbCandidates(amendedSubjectId, {
				userId: LEAD_USER_ID,
				role: 'lead_architect',
				productionMode: 'LLM-DERIVED'
			})
		).rejects.toThrow(/Invariant II violé/);

		await expect(
			prepareSubjectKbCandidates(amendedSubjectId, {
				userId: 'agent:bot',
				role: 'viewer',
				productionMode: 'human-authored'
			})
		).rejects.toThrow(/Identifiant non humain refusé/);

		await expect(
			submitSubjectKbCandidates(amendedSubjectId, g4Prep.candidates, {
				userId: 'agent:bot',
				role: 'lead_architect',
				productionMode: 'human-authored'
			})
		).rejects.toThrow(/Identifiant non humain refusé/);

		await expect(
			prepareSubjectKbCandidates(amendedSubjectId, {
				userId: LEAD_USER_ID,
				role: 'viewer',
				productionMode: 'human-authored'
			})
		).rejects.toThrow(/pas habilité/);

		// Rejet de réhydratation avec un amendedSubjectId divergent (Défaut 1)
		const mismatchRehydrateRes = await rehydratePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				body: { amendedSubjectId: SUBJECT_ID, dryRun: true }
			})
		);
		expect(mismatchRehydrateRes.status).toBe(422);

		// G. Réhydratation via API -> rétractation de l'ancien EDP stale -> clôture du finding
		const rehydrateRes = await rehydratePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				body: { amendedSubjectId, dryRun: true }
			})
		);
		expect(rehydrateRes.status).toBe(200);
		const rehydrateBody = await rehydrateRes.json();
		expect(rehydrateBody.newEdp.status).toBe('validated');
		expect(rehydrateBody.newEdp.revision).toBe(2);
		expect(rehydrateBody.retractedEdpIds).toContain(EDP_ID);
		expect(rehydrateBody.finding.state).toBe('amended');
		expect(rehydrateBody.finding.resolvedAt).toBeTruthy();

		// Double réhydratation refusée (Défaut 1)
		const secondRehydrateRes = await rehydratePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId: finding!.id,
				body: { amendedSubjectId, dryRun: true }
			})
		);
		expect(secondRehydrateRes.status).toBe(422);

		const oldEdpAfter = await prisma.executableDecisionPackage.findUnique({ where: { id: EDP_ID } });
		expect(oldEdpAfter?.status).toBe('retracted');

		// L'ancien sujet dont l'EDP a été rétracté ne peut plus alimenter la Porte G4 (Défaut 2)
		await expect(
			prepareSubjectKbCandidates(SUBJECT_ID, {
				userId: LEAD_USER_ID,
				role: 'lead_architect',
				productionMode: 'human-authored'
			})
		).rejects.toThrow(/retracted/);

		// Réconciliation post-réhydratation : aucun écart parasite missing/unexpected (Défaut 4)
		const recAfterRehydrate = await reconcileProject(PROJECT_ID, {
			trigger: 'manual',
			fetchImpl: createSimulatedNautobotFetch('Alt-Server-1U', 'active'),
			now: () => new Date('2026-11-28T10:12:00.000Z')
		});
		expect(recAfterRehydrate.status).toBe('succeeded');
		expect(recAfterRehydrate.openFindingsCount).toBe(0);
		expect(recAfterRehydrate.newFindingsCount).toBe(0);

		const closedOverview = await getProjectDriftOverview(PROJECT_ID, {
			now: new Date('2026-11-28T10:15:00.000Z')
		});
		expect(closedOverview.indicators.openBySeverity.total).toBe(0);
		expect(closedOverview.indicators.staleDecisionsCount).toBe(0);
	});

	it('2. Déroger (`waived`) préserve l’état tant que la date n’est pas échue, puis réouvre automatiquement à expiration', async () => {
		const tOpen = new Date('2026-11-29T09:00:00.000Z');
		const waiveSubjectId = `sub_waive_${RUN}`;
		const tempEdpId = `edp_waive_${RUN}`;
		await prisma.subject.create({
			data: {
				id: waiveSubjectId,
				projectId: PROJECT_ID,
				sectionRef: '§1.2',
				name: 'Sujet Dérogation Isolé',
				domain: 'infrastructure',
				problemStatement: 'Test isolation dérogation.',
				maturityLevel: 'L3_decided',
				deliberationStatus: 'arbitrated'
			}
		});
		await prisma.executableDecisionPackage.create({
			data: {
				id: tempEdpId,
				decisionId: `dec_waive_${RUN}`,
				subjectId: waiveSubjectId,
				revision: 3,
				status: 'validated',
				content: FROZEN_EDP_CONTENT,
				policyHash: 'hash-waive',
				productionMode: 'human-authored',
				validatorId: LEAD_USER_ID,
				validatorRole: 'lead_architect',
				validatedAt: tOpen
			}
		});

		const persisted = await persistDriftFindings(
			[
				{
					projectId: PROJECT_ID,
					subjectId: waiveSubjectId,
					decisionId: `dec_waive_${RUN}`,
					clauseRefs: ['REQ-WAIVE-01'],
					objectRef: { type: 'dcim.device', id: 'dev-waive-01', name: 'waive-node-01' },
					kind: 'status_regression',
					attributeKey: 'status',
					outOfDecision: false,
					expected: 'active',
					observed: 'offline',
					severity: 'high',
					sourceEvent: 'test-waive-open'
				}
			],
			prisma,
			{ now: tOpen }
		);
		expect(persisted).toHaveLength(1);
		const findingId = persisted[0].id;

		// Déroger avec expiration à J+5
		const baseNow = new Date();
		const expiry = new Date(baseNow.getTime() + 5 * 86_400_000);
		const waiveRes = await resolvePost(
			buildRouteEvent({
				projectId: PROJECT_ID,
				findingId,
				body: {
					resolution: 'waived',
					reason: 'Maintenance matérielle programmée avec bascule sur nœud de secours.',
					expiresAt: expiry.toISOString()
				}
			})
		);
		expect(waiveRes.status).toBe(200);
		const waiveBody = await waiveRes.json();
		expect(waiveBody.finding.state).toBe('waived');
		expect(waiveBody.finding.waiverExpiresAt).toBe(expiry.toISOString());

		// Tant que now < expiry, re-persister le même écart préserve `waived`
		const beforeExpiry = new Date(baseNow.getTime() + 2 * 86_400_000);
		const reObserved = await persistDriftFindings(
			[
				{
					projectId: PROJECT_ID,
					subjectId: waiveSubjectId,
					decisionId: `dec_waive_${RUN}`,
					clauseRefs: ['REQ-WAIVE-01'],
					objectRef: { type: 'dcim.device', id: 'dev-waive-01', name: 'waive-node-01' },
					kind: 'status_regression',
					attributeKey: 'status',
					outOfDecision: false,
					expected: 'active',
					observed: 'offline',
					severity: 'high',
					sourceEvent: 'test-waive-still-valid'
				}
			],
			prisma,
			{ now: beforeExpiry }
		);
		expect(reObserved[0].state).toBe('waived');

		// Passée l'échéance, getProjectDriftOverview (et reconcileProject) réouvre automatiquement
		const afterExpiry = new Date(baseNow.getTime() + 6 * 86_400_000);
		const expiredOverview = await getProjectDriftOverview(PROJECT_ID, { now: afterExpiry });
		const reopened = expiredOverview.findings.find((f) => f.id === findingId);
		expect(reopened).toBeDefined();
		expect(reopened?.state).toBe('open');
		expect(reopened?.reopenedAt).toBeTruthy();

		const edpReStaled = await prisma.executableDecisionPackage.findUnique({ where: { id: tempEdpId } });
		expect(edpReStaled?.status).toBe('stale');

		// Clôture via *Remédier* après intervention physique
		const remRes = await remediateDriftFinding({
			projectId: PROJECT_ID,
			findingId,
			actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
			reason: 'Serveur réparé et remis en production dans Nautobot.',
			now: new Date('2026-12-05T10:00:00.000Z')
		});
		expect(remRes.finding.state).toBe('remediated');
		expect(remRes.finding.resolutionActorId).toBe(LEAD_USER_ID);
		expect(remRes.restoredEdpIds).toContain(tempEdpId);
	});

	it('3. Amender avec un slot correspondant réutilise `promoteSlotToDeliberationSubject`', async () => {
		const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
		const coverageInput = {
			selectedConceptUrn: 'urn:archinex:ontology:concept:iam_security_zerotrust',
			title: 'IAM et sécurité Zero Trust',
			problem: 'Sélection des briques IAM.'
		};
		const ledger = await buildProjectCompletenessLedger(
			{
				projectId: PROJECT_ID,
				...coverageInput
			},
			catalog
		);
		const targetSlot = ledger.type2RatificationQueue[0];
		expect(targetSlot).toBeDefined();

		await batchRatifyProjectType2Slots(
			{
				projectId: PROJECT_ID,
				actorId: LEAD_USER_ID,
				actorRole: 'lead_architect',
				rationale: 'Ratification initiale des commodités IAM avant détection de dérive.',
				slotIds: [targetSlot.slotId]
			},
			coverageInput,
			catalog
		);

		const persisted = await persistDriftFindings(
			[
				{
					projectId: PROJECT_ID,
					subjectId: null,
					decisionId: null,
					clauseRefs: targetSlot.coveredRequirementRefs || [],
					objectRef: { type: 'dcim.device', id: 'dev-slot-01', name: 'iam-gateway-01' },
					kind: 'unexpected',
					attributeKey: 'out_of_decision',
					outOfDecision: true,
					expected: null,
					observed: { name: 'iam-gateway-01' },
					severity: 'high',
					sourceEvent: 'test-slot-amend'
				}
			],
			prisma,
			{ now: new Date('2026-11-30T08:00:00.000Z') }
		);

		const amendRes = await amendDriftFinding({
			projectId: PROJECT_ID,
			findingId: persisted[0].id,
			slotId: targetSlot.slotId,
			actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
			reason: 'Promotion de l’emplacement en sujet de délibération suite à dérive.'
		});

		expect(amendRes.usedSlotPromotion).toBe(true);
		expect(amendRes.amendedSubject.id).toContain('subj-');
		expect(amendRes.finding.amendedSubjectId).toBe(amendRes.amendedSubject.id);

		const createdSubj = await prisma.subject.findUnique({
			where: { id: amendRes.amendedSubject.id },
			include: { options: true }
		});
		expect(createdSubj).not.toBeNull();
		expect(createdSubj!.options.length).toBeGreaterThanOrEqual(1);
	});

	it('4. Refuse de réhydrater un écart déjà remediated/waived ou arbitré par un identifiant automatisé en majuscules (Défauts 1 & 5)', async () => {
		const subGuardId = `sub_guard_${RUN}`;
		await prisma.subject.create({
			data: {
				id: subGuardId,
				projectId: PROJECT_ID,
				sectionRef: '§1.3',
				name: 'Sujet Garde Réhydratation',
				domain: 'infrastructure',
				problemStatement: 'Validation des gardes de machine à états.',
				maturityLevel: 'L3_decided',
				deliberationStatus: 'arbitrated'
			}
		});

		const persisted = await persistDriftFindings(
			[
				{
					projectId: PROJECT_ID,
					subjectId: subGuardId,
					decisionId: null,
					clauseRefs: [],
					objectRef: { type: 'dcim.device', id: 'dev-guard-rem', name: 'guard-rem-01' },
					kind: 'status_regression',
					attributeKey: 'status',
					outOfDecision: false,
					expected: 'active',
					observed: 'offline',
					severity: 'high',
					sourceEvent: 'test-guard-rem'
				},
				{
					projectId: PROJECT_ID,
					subjectId: subGuardId,
					decisionId: null,
					clauseRefs: [],
					objectRef: { type: 'dcim.device', id: 'dev-guard-waive', name: 'guard-waive-01' },
					kind: 'status_regression',
					attributeKey: 'status',
					outOfDecision: false,
					expected: 'active',
					observed: 'offline',
					severity: 'high',
					sourceEvent: 'test-guard-waive'
				},
				{
					projectId: PROJECT_ID,
					subjectId: subGuardId,
					decisionId: null,
					clauseRefs: [],
					objectRef: { type: 'dcim.device', id: 'dev-guard-agent', name: 'guard-agent-01' },
					kind: 'attribute_mismatch',
					attributeKey: 'device_type',
					outOfDecision: false,
					expected: 'Gen-2U',
					observed: 'Alt-1U',
					severity: 'high',
					sourceEvent: 'test-guard-agent'
				}
			],
			prisma,
			{ now: new Date('2026-11-30T09:00:00.000Z') }
		);

		const [fRem, fWaive, fAgent] = persisted;
		await remediateDriftFinding({
			projectId: PROJECT_ID,
			findingId: fRem.id,
			actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
			reason: 'Corrigé manuellement dans Nautobot.'
		});
		await expect(
			rehydrateAmendedSubjectEdp({
				projectId: PROJECT_ID,
				findingId: fRem.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				dryRun: true
			})
		).rejects.toThrow(/déjà à l'état "remediated"/);

		await waiveDriftFinding({
			projectId: PROJECT_ID,
			findingId: fWaive.id,
			actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
			reason: 'Dérogation temporaire enregistrée.',
			expiresAt: new Date('2026-12-20T09:00:00.000Z')
		});
		await expect(
			rehydrateAmendedSubjectEdp({
				projectId: PROJECT_ID,
				findingId: fWaive.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				dryRun: true
			})
		).rejects.toThrow(/déjà à l'état "waived"/);

		const amendAgentRes = await amendDriftFinding({
			projectId: PROJECT_ID,
			findingId: fAgent.id,
			actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
			reason: 'Ouverture amendement pour vérification arbitre agent.'
		});
		const agentOpt = await prisma.option.findFirst({
			where: { subjectId: amendAgentRes.amendedSubject.id }
		});
		await prisma.decision.create({
			data: {
				id: `dec_agent_upper_${RUN}`,
				subjectId: amendAgentRes.amendedSubject.id,
				retainedOptionId: agentOpt!.id,
				rejected: '[]',
				rationale: 'Décision créée par un agent en majuscules.',
				reversibility: 'reversible',
				arbiterId: 'AGENT:UPPER',
				arbiterRole: 'lead_architect',
				decidedAt: new Date('2026-11-30T09:05:00.000Z')
			}
		});
		await prisma.subject.update({
			where: { id: amendAgentRes.amendedSubject.id },
			data: { maturityLevel: 'L3_decided', deliberationStatus: 'arbitrated' }
		});
		await prisma.domainEvent.create({
			data: {
				projectId: PROJECT_ID,
				entityType: 'decision',
				entityId: `dec_agent_upper_${RUN}`,
				type: 'DECISION_ASSERTED',
				actorId: LEAD_USER_ID,
				actorRole: 'lead_architect',
				productionMode: 'human-authored',
				payload: '{}'
			}
		});

		await expect(
			rehydrateAmendedSubjectEdp({
				projectId: PROJECT_ID,
				findingId: fAgent.id,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				dryRun: true
			})
		).rejects.toThrow(/llm-derived/);
	});

	it('5. Deux projets distincts promouvant le même slot ontologique ne collisionnent pas sur Subject.id (Défaut 6)', async () => {
		const projectBId = `proj_b_${RUN}`;
		const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
		const coverageInput = {
			selectedConceptUrn: 'urn:archinex:ontology:concept:iam_security_zerotrust',
			title: 'IAM et sécurité Zero Trust Projet B',
			problem: 'Sélection des briques IAM Projet B.'
		};

		try {
			await prisma.project.create({
				data: {
					id: projectBId,
					title: 'Projet B Isolation Slot',
					shortName: 'PB378',
					type: 'generic_blueprint',
					badge: 'TEST',
					description: 'Test non-collision slot entre deux projets'
				}
			});

			const ledgerB = await buildProjectCompletenessLedger(
				{ projectId: projectBId, ...coverageInput },
				catalog
			);
			const targetSlot = ledgerB.type2RatificationQueue[0];
			expect(targetSlot).toBeDefined();

			await batchRatifyProjectType2Slots(
				{
					projectId: projectBId,
					actorId: LEAD_USER_ID,
					actorRole: 'lead_architect',
					rationale: 'Ratification IAM Projet B.',
					slotIds: [targetSlot.slotId]
				},
				coverageInput,
				catalog
			);

			const persistedB = await persistDriftFindings(
				[
					{
						projectId: projectBId,
						subjectId: null,
						decisionId: null,
						clauseRefs: targetSlot.coveredRequirementRefs || [],
						objectRef: { type: 'dcim.device', id: 'dev-slot-b-01', name: 'iam-gateway-b-01' },
						kind: 'unexpected',
						attributeKey: 'out_of_decision',
						outOfDecision: true,
						expected: null,
						observed: { name: 'iam-gateway-b-01' },
						severity: 'high',
						sourceEvent: 'test-slot-amend-b'
					}
				],
				prisma,
				{ now: new Date('2026-11-30T10:00:00.000Z') }
			);

			const amendB = await amendDriftFinding({
				projectId: projectBId,
				findingId: persistedB[0].id,
				slotId: targetSlot.slotId,
				actor: { userId: LEAD_USER_ID, role: 'lead_architect', productionMode: 'human-authored' },
				reason: 'Promotion du même slot dans Projet B sans collision avec Projet A.'
			});

			expect(amendB.usedSlotPromotion).toBe(true);
			expect(amendB.amendedSubject.id).toContain(projectBId.replace(/[^a-zA-Z0-9_-]/g, '-'));

			const subjectsSameSlot = await prisma.subject.findMany({
				where: { id: { in: [amendB.amendedSubject.id] } }
			});
			expect(subjectsSameSlot).toHaveLength(1);
			expect(subjectsSameSlot[0].projectId).toBe(projectBId);
		} finally {
			await prisma.domainEvent.deleteMany({ where: { projectId: projectBId } });
			await prisma.driftFinding.deleteMany({ where: { projectId: projectBId } });
			await prisma.executableDecisionPackage.deleteMany({ where: { subjectId: { contains: projectBId } } });
			await prisma.project.deleteMany({ where: { id: projectBId } });
			rmSync(resolve(process.cwd(), '.archinex-catalogs', `${projectBId}.json`), { force: true });
		}
	});

	it('6. Adoption d’un objet hors décision (`unexpected`) via Amender -> réhydratation -> réconciliation sans écart parasite (Défaut 4)', async () => {
		const projectCId = `proj_c_${RUN}`;
		const scopeC = `dlc-${Date.now().toString().slice(-5)}`;
		const customNbFetch: typeof fetch = async (input, init) => {
			const url = new URL(String(input));
			const method = (init?.method || 'GET').toUpperCase();
			if (url.pathname === '/api/status/') {
				return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
			}
			if (url.pathname === '/api/extras/tags/') {
				return new Response(JSON.stringify({ results: [] }), { status: 200 });
			}
			if (url.pathname === '/api/dcim/devices/' && method === 'GET') {
				return new Response(
					JSON.stringify({
						results: [
							{
								id: 'cccc3333-3333-4333-8333-333333333333',
								name: `${scopeC}--edge-unplanned-01`,
								device_type: { model: 'Edge-Switch-1U' },
								role: { name: 'leaf' },
								location: { name: 'dc-east' },
								status: { value: 'active' }
							}
						]
					}),
					{ status: 200 }
				);
			}
			return new Response(JSON.stringify({ results: [] }), { status: 200 });
		};

		try {
			await prisma.project.create({
				data: {
					id: projectCId,
					title: 'Projet C Adoption Hors Décision',
					shortName: 'PC378',
					type: 'generic_blueprint',
					badge: 'TEST',
					description: 'Test adoption unexpected + rehydrate + reconcile',
					strategy: JSON.stringify({
						nautobot: {
							url: 'https://nautobot.test.local',
							token: 'tok-378-c',
							isolationPrefix: scopeC,
							isolateByProject: true
						}
					})
				}
			});
			await prisma.projectMember.create({
				data: {
					projectId: projectCId,
					userId: LEAD_USER_ID,
					role: 'lead_architect',
					domains: JSON.stringify(['infrastructure'])
				}
			});

			const recBefore = await reconcileProject(projectCId, {
				trigger: 'manual',
				fetchImpl: customNbFetch,
				now: () => new Date('2026-11-30T11:00:00.000Z')
			});
			expect(recBefore.openFindingsCount).toBe(1);

			const unexpectedFinding = await prisma.driftFinding.findFirst({
				where: { projectId: projectCId, state: 'open' }
			});
			expect(unexpectedFinding).not.toBeNull();
			expect(unexpectedFinding!.kind).toBe('unexpected');

			const leadActor = {
				userId: LEAD_USER_ID,
				role: 'lead_architect',
				productionMode: 'human-authored'
			};
			const amendRes = await amendDriftFinding({
				projectId: projectCId,
				findingId: unexpectedFinding!.id,
				actor: leadActor,
				reason: 'Intégrer cet équipement observé dans l’architecture cible.'
			});

			const c1 = await createCriterion(
				amendRes.amendedSubject.id,
				{ name: 'Opérabilité', description: 'Maintien en conditions opérationnelles', kind: 'nfr', weight: 5 },
				leadActor
			);
			const c2 = await createCriterion(
				amendRes.amendedSubject.id,
				{ name: 'Conformité', description: 'Alignement avec l’inventaire CMDB', kind: 'compliance', weight: 4 },
				leadActor
			);
			const opts = await prisma.option.findMany({ where: { subjectId: amendRes.amendedSubject.id } });
			await upsertEvaluation(
				amendRes.amendedSubject.id,
				{ optionId: opts[0].id, criterionId: c1.id, score: 2, justification: 'Conforme' },
				leadActor
			);
			await upsertEvaluation(
				amendRes.amendedSubject.id,
				{ optionId: opts[0].id, criterionId: c2.id, score: 2, justification: 'Aligné CMDB' },
				leadActor
			);
			await upsertEvaluation(
				amendRes.amendedSubject.id,
				{ optionId: opts[1].id, criterionId: c1.id, score: 0, justification: 'Moins adapté' },
				leadActor
			);
			await upsertEvaluation(
				amendRes.amendedSubject.id,
				{ optionId: opts[1].id, criterionId: c2.id, score: -1, justification: 'Écart CMDB' },
				leadActor
			);

			await recordArbitrationDecision(
				amendRes.amendedSubject.id,
				{
					retainedOptionId: opts[0].id,
					rejected: [{ optionId: opts[1].id, reason: 'Option secondaire' }],
					rationale: 'Adoption de edge-unplanned-01 validée.',
					reversibility: 'reversible',
					complianceCheckDerogation: {
						acknowledged: true,
						reason: 'Validation hors ligne.'
					}
				},
				leadActor
			);

			await rehydrateAmendedSubjectEdp({
				projectId: projectCId,
				findingId: unexpectedFinding!.id,
				actor: leadActor,
				dryRun: true,
				now: new Date('2026-11-30T11:05:00.000Z')
			});

			const recAfter = await reconcileProject(projectCId, {
				trigger: 'manual',
				fetchImpl: customNbFetch,
				now: () => new Date('2026-11-30T11:10:00.000Z')
			});
			expect(recAfter.status).toBe('succeeded');
			expect(recAfter.openFindingsCount).toBe(0);
			expect(recAfter.newFindingsCount).toBe(0);
		} finally {
			await prisma.domainEvent.deleteMany({ where: { projectId: projectCId } });
			await prisma.driftFinding.deleteMany({ where: { projectId: projectCId } });
			await prisma.reconciliationRun.deleteMany({ where: { projectId: projectCId } });
			await prisma.projectReconciliationState.deleteMany({ where: { projectId: projectCId } });
			await prisma.executableDecisionPackage.deleteMany({ where: { subjectId: { startsWith: 'subj-amend-' } } });
			await prisma.project.deleteMany({ where: { id: projectCId } });
			rmSync(resolve(process.cwd(), '.archinex-catalogs', `${projectCId}.json`), { force: true });
		}
	});
});
