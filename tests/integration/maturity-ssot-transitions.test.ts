import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { render } from 'svelte/server';
import { prisma } from '$lib/server/prisma';
import { llmopsClient } from '$lib/server/llmops/client';
import { computeSubjectMaturity } from '$lib/server/projects/maturitySelector';
import {
	getEngagementByIdFromDb,
	saveEngagementToDb,
	updateEngagementInDb
} from '$lib/server/engagementsDb';
import { buildUnifiedMaturitySnapshot } from '$lib/domain/maturityCriteria';
import { GET as listSubjects } from '../../src/routes/api/projects/[projectId]/subjects/+server';
import {
	GET as getSubject,
	PATCH as patchSubject
} from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/+server';
import { GET as getWorkbench } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/workbench/+server';
import { GET as getMaturityCriteria } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/maturity-criteria/+server';
import {
	GET as getDecision,
	POST as postDecision
} from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/decision/+server';
import { POST as assertDecision } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/decision/assert/+server';
import { POST as freezeSubject } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/freeze/+server';
import { POST as postCriterion } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/criteria/+server';
import { POST as postOption } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/options/+server';
import { POST as postEvaluation } from '../../src/routes/api/projects/[projectId]/subjects/[subjectId]/evaluations/+server';
import SubjectThreadHeader from '$lib/components/deliberation/thread/SubjectThreadHeader.svelte';
import ArbitrationPanel from '$lib/components/deliberation/ArbitrationPanel.svelte';
import DecisionSurveyCard from '$lib/components/deliberation/DecisionSurveyCard.svelte';

function makeEvent(params: Record<string, string>, session: any, body?: unknown) {
	return {
		params,
		locals: { session },
		request:
			body !== undefined
				? new Request('http://localhost/test', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(body)
					})
				: new Request('http://localhost/test')
	} as any;
}

describe('Maturity Single Source of Truth Transitions L0 -> L5 + K16 + Non-Downgrade (#386)', () => {
	const stamp = Date.now();
	const projectId = `test-ssot-life-${stamp}`;
	const subjectId = `sub-ssot-life-${stamp}`;
	const leadSession = { user: { id: 'lead-ssot', email: 'lead.ssot@example.org', name: 'Lead SSOT', role: 'admin' } };
	const expertSession = {
		user: { id: 'expert-ssot', email: 'expert.ssot@example.org', name: 'Expert SSOT', role: 'user' }
	};

	let crit1Id = '';
	let crit2Id = '';
	let opt1Id = '';
	let opt2Id = '';

	async function assertAllEndpointsAgree(expectedLevel: string, expectedAwaitingReview = false) {
		const [listRes, getRes, wbRes, mcRes, decRes, engProfile] = await Promise.all([
			listSubjects(makeEvent({ projectId }, leadSession)),
			getSubject(makeEvent({ projectId, subjectId }, leadSession)),
			getWorkbench(makeEvent({ projectId, subjectId }, leadSession)),
			getMaturityCriteria(makeEvent({ projectId, subjectId }, leadSession)),
			getDecision(makeEvent({ projectId, subjectId }, leadSession)),
			getEngagementByIdFromDb(projectId)
		]);

		const listJson = await listRes.json();
		const getJson = await getRes.json();
		const wbJson = await wbRes.json();
		const mcJson = await mcRes.json();
		const decJson = await decRes.json();

		const listSub = listJson.subjects.find((s: any) => s.id === subjectId);
		const engSub = engProfile?.subjects.find((s: any) => s.id === subjectId);

		expect(listSub.maturityLevel).toBe(expectedLevel);
		expect(Boolean(listSub.awaitingReview)).toBe(expectedAwaitingReview);
		expect(getJson.subject.maturityLevel).toBe(expectedLevel);
		expect(Boolean(getJson.subject.awaitingReview)).toBe(expectedAwaitingReview);
		expect(wbJson.subject.maturityLevel).toBe(expectedLevel);
		expect(Boolean(wbJson.subject.awaitingReview)).toBe(expectedAwaitingReview);
		expect(wbJson.criteriaReport.displayedLevel).toBe(expectedLevel);
		expect(mcJson.subjectLevel).toBe(expectedLevel);
		expect(mcJson.report.displayedLevel).toBe(expectedLevel);
		expect(decJson.subjectLevel).toBe(expectedLevel);
		expect(Boolean(decJson.awaitingReview)).toBe(expectedAwaitingReview);
		expect(engSub?.level).toBe(expectedLevel);
		expect(Boolean(engSub?.awaiting_review)).toBe(expectedAwaitingReview);
	}

	beforeAll(async () => {
		vi.spyOn(llmopsClient, 'checkOption').mockResolvedValue({ verdicts: [], offline: false } as never);
		vi.spyOn(llmopsClient, 'getFrameworkCoverage').mockResolvedValue({ frameworks: [] } as never);

		await prisma.project.create({
			data: {
				id: projectId,
				title: 'Projet Cycle SSOT Complet',
				shortName: 'SSOT',
				type: 'project_rfp',
				badge: 'SSOT',
				description: 'Cycle complet L0 -> L5',
				defaultSubjectId: subjectId,
				members: {
					create: [
						{ userId: 'lead-ssot', name: 'Lead SSOT', email: 'lead.ssot@example.org', role: 'lead_architect', domains: '["general"]' },
						{ userId: 'expert-ssot', name: 'Expert SSOT', email: 'expert.ssot@example.org', role: 'domain_expert', domains: '["general"]' }
					]
				},
				subjects: {
					create: {
						id: subjectId,
						sectionRef: '§2.1',
						name: 'Topologie Active-Active',
						domain: 'general',
						problemStatement: '',
						maturityLevel: 'L0_named',
						deliberationStatus: 'open'
					}
				}
			}
		});
	});

	afterAll(async () => {
		vi.restoreAllMocks();
		await prisma.project.deleteMany({ where: { id: projectId } });
	});

	it('suit le cycle complet L0 -> L1 -> L2 -> awaiting_review (K16) -> L3 -> L4 -> L5 sans divergence entre routes et composants', async () => {
		// 1. L0_named initial
		await assertAllEndpointsAgree('L0_named', false);

		// 2. L0 -> L1 via énoncé + 2 critères
		const currentBeforeL1 = await (await getSubject(makeEvent({ projectId, subjectId }, leadSession))).json();
		const patchL1Res = await patchSubject(
			makeEvent({ projectId, subjectId }, leadSession, {
				expectedVersion: currentBeforeL1.subject.version,
				problemStatement: 'Assurer un basculement inter-sites inférieur à 30 secondes.'
			})
		);
		expect(patchL1Res.status).toBe(200);
		const c1Res = await postCriterion(
			makeEvent({ projectId, subjectId }, leadSession, {
				name: 'RTO',
				description: 'Temps de reprise',
				kind: 'nfr',
				weight: 5
			})
		);
		crit1Id = (await c1Res.json()).criterion.id;

		const c2Res = await postCriterion(
			makeEvent({ projectId, subjectId }, leadSession, {
				name: 'Coût',
				description: 'Budget CAPEX/OPEX',
				kind: 'cost',
				weight: 3
			})
		);
		crit2Id = (await c2Res.json()).criterion.id;
		await assertAllEndpointsAgree('L1_framed', false);

		// 3. L1 -> L2 via 2 options + 4 évaluations
		const o1Res = await postOption(
			makeEvent({ projectId, subjectId }, leadSession, {
				title: 'Double grappe active',
				summary: 'Réplication synchrone inter-DC',
				origin: 'human',
				kbRefs: []
			})
		);
		opt1Id = (await o1Res.json()).option.id;

		const o2Res = await postOption(
			makeEvent({ projectId, subjectId }, leadSession, {
				title: 'Actif-Passif à froid',
				summary: 'Reprise manuelle sur sauvegarde',
				origin: 'human',
				kbRefs: []
			})
		);
		opt2Id = (await o2Res.json()).option.id;

		for (const optId of [opt1Id, opt2Id]) {
			for (const critId of [crit1Id, crit2Id]) {
				await postEvaluation(
					makeEvent({ projectId, subjectId }, leadSession, {
						optionId: optId,
						criterionId: critId,
						score: optId === opt1Id ? 2 : 1,
						justification: 'Évaluation complète documentée',
						evidenceRefs: []
					})
				);
			}
		}
		await assertAllEndpointsAgree('L2_decomposed', false);

		// 4. Décision non-Lead (K16) -> reste L2_decomposed + awaitingReview = true
		const decExpertRes = await postDecision(
			makeEvent({ projectId, subjectId }, expertSession, {
				retainedOptionId: opt1Id,
				rationale: 'Meilleur RTO pour les services critiques',
				reversibility: 'costly',
				rejected: [{ optionId: opt2Id, reason: 'RTO insuffisant' }]
			})
		);
		expect(decExpertRes.status).toBe(201);
		const decExpertJson = await decExpertRes.json();
		expect(decExpertJson.subjectLevel).toBe('L2_decomposed');
		expect(decExpertJson.awaitingReview).toBe(true);
		await assertAllEndpointsAgree('L2_decomposed', true);

		// Cohérence SSR des composants sur K16 (aucun écran ne doit afficher L3_decided !)
		const snapshotK16 = await computeSubjectMaturity({ projectId, subjectId });
		const headerHtml = render(SubjectThreadHeader, {
			props: {
				isSplitView: false,
				activeSubject: {
					id: subjectId,
					section_ref: '§2.1',
					name: 'Topologie Active-Active',
					level: snapshotK16.level,
					awaiting_review: snapshotK16.awaitingReview
				}
			}
		}).body;
		expect(headerHtml).toContain('L2 · Décomposé');
		expect(headerHtml).toContain('En revue');
		expect(headerHtml).not.toContain('L3 · Décidé');

		const arbHtml = render(ArbitrationPanel, {
			props: {
				projectId,
				subjectId,
				options: [],
				criteria: [],
				argumentsList: [],
				maturityResult: snapshotK16.maturityResult,
				decision: decExpertJson.decision
			}
		}).body;
		expect(arbHtml).toContain('En revue');
		expect(arbHtml).not.toContain('Décision scellée (L3 · Décidé)');

		const surveyHtml = render(DecisionSurveyCard, {
			props: {
				projectId,
				subjectId,
				decision: decExpertJson.decision,
				options: [
					{
						id: opt1Id,
						subjectId,
						title: 'Double grappe active',
						summary: 'Réplication synchrone inter-DC',
						origin: 'human',
						kbRefs: [],
						status: 'retained',
						author: 'Lead',
						role: 'lead_architect',
						productionMode: 'human-authored',
						version: 1
					}
				],
				sessionUser: leadSession.user
			}
		}).body;
		expect(surveyHtml).toContain('En revue K16');
		expect(surveyHtml).not.toContain('Jalon L3 · Décidé');

		// 5. Affirmation K16 par le Lead -> L3_decided unifié partout
		const assertRes = await assertDecision(makeEvent({ projectId, subjectId }, leadSession, {}));
		expect(assertRes.status).toBe(200);
		await assertAllEndpointsAgree('L3_decided', false);

		// 6. Rédaction de la spécification HLD + homologation L4_specified (refusée au non-Lead, acceptée au Lead)
		await prisma.subjectDraft.upsert({
			where: { subjectId },
			create: {
				subjectId,
				isProvisional: false,
				detailedSpec: '# Spécification HLD Active-Active\n\nArchitecture détaillée validée.'
			},
			update: {
				isProvisional: false,
				detailedSpec: '# Spécification HLD Active-Active\n\nArchitecture détaillée validée.'
			}
		});

		const beforeL4 = await (await getSubject(makeEvent({ projectId, subjectId }, leadSession))).json();
		const nonLeadL4 = await patchSubject(
			makeEvent({ projectId, subjectId }, expertSession, {
				expectedVersion: beforeL4.subject.version,
				maturityLevel: 'L4_specified'
			})
		);
		expect(nonLeadL4.status).toBe(403);

		const leadL4 = await patchSubject(
			makeEvent({ projectId, subjectId }, leadSession, {
				expectedVersion: beforeL4.subject.version,
				maturityLevel: 'L4_specified'
			})
		);
		expect(leadL4.status).toBe(200);
		await assertAllEndpointsAgree('L4_specified', false);

		// 7. Scellement L5_archived
		const freezeRes = await freezeSubject(
			makeEvent({ projectId, subjectId }, leadSession, {
				snapshot: {
					sectionId: subjectId,
					sectionRef: '§2.1',
					title: 'Topologie Active-Active',
					sealSha256: 'a'.repeat(64),
					sealedAt: new Date().toISOString(),
					sealedBy: 'Lead SSOT'
				}
			})
		);
		expect(freezeRes.status).toBe(200);
		await assertAllEndpointsAgree('L5_archived', false);

		// 8. Garde anti-rétrogradation sur saveEngagementToDb avec un profil JSON périmé L0_named
		await saveEngagementToDb({
			id: projectId,
			title: 'Projet Cycle SSOT Complet',
			shortName: 'SSOT',
			type: 'project_rfp',
			badge: 'SSOT',
			description: 'Tentative écrasement JSON périmé',
			defaultSubjectId: subjectId,
			defaultDocId: '',
			strategy: { objectives: [], principles: [], constraints: [] },
			participants: [],
			subjects: [
				{
					id: subjectId,
					section_ref: '§2.1',
					name: 'Topologie Active-Active',
					level: 'L0_named',
					blocking_count: 0,
					unlocks_count: 0,
					waiting_for_role: 'lead_architect',
					relative_effort: 'M',
					last_transition_date: new Date().toISOString(),
					stall_days: 0,
					is_stalled: false,
					dependent_subject_ids: []
				}
			],
			drafts: {},
			statements: [],
			corpusDocuments: [],
			dialogueMessages: []
		});
		await assertAllEndpointsAgree('L5_archived', false);
	});
});

describe('Régressions SSOT Challenger M1 (#386) — K16, non-rétrogradation L1/L2, Hub cutover, révision & dialogueMessages', () => {
	const stamp = Date.now();
	const createdProjectIds: string[] = [];

	beforeAll(() => {
		vi.spyOn(llmopsClient, 'checkOption').mockResolvedValue({ verdicts: [], offline: false } as never);
		vi.spyOn(llmopsClient, 'getFrameworkCoverage').mockResolvedValue({ frameworks: [] } as never);
	});

	afterAll(async () => {
		vi.restoreAllMocks();
		if (createdProjectIds.length > 0) {
			await prisma.project.deleteMany({ where: { id: { in: createdProjectIds } } });
		}
	});

	async function seedL2Subject(opts: {
		projectId: string;
		subjectId: string;
		sectionRef?: string;
		strategy?: string;
		storedMaturityLevel?: string;
	}) {
		createdProjectIds.push(opts.projectId);
		const leadSession = {
			user: { id: `lead-${opts.projectId}`, email: `lead.${opts.projectId}@example.org`, name: 'Lead', role: 'admin' }
		};
		const expertSession = {
			user: { id: `exp-${opts.projectId}`, email: `exp.${opts.projectId}@example.org`, name: 'Expert', role: 'user' }
		};
		await prisma.project.create({
			data: {
				id: opts.projectId,
				title: `Projet ${opts.projectId}`,
				shortName: 'REG',
				type: 'project_rfp',
				badge: 'REG',
				description: 'Test régression SSOT',
				strategy: opts.strategy ?? '{}',
				defaultSubjectId: opts.subjectId,
				members: {
					create: [
						{
							userId: leadSession.user.id,
							name: 'Lead',
							email: leadSession.user.email,
							role: 'lead_architect',
							domains: '["general"]'
						},
						{
							userId: expertSession.user.id,
							name: 'Expert',
							email: expertSession.user.email,
							role: 'domain_expert',
							domains: '["general"]'
						}
					]
				},
				subjects: {
					create: {
						id: opts.subjectId,
						sectionRef: opts.sectionRef ?? '§2.1',
						name: 'Sujet L2 complet',
						domain: 'general',
						problemStatement: 'Problème architectural formalisé',
						maturityLevel: opts.storedMaturityLevel ?? 'L2_decomposed',
						deliberationStatus: 'open',
						criteria: {
							create: [
								{
									id: `c1-${opts.subjectId}`,
									name: 'Critère 1',
									description: 'd1',
									kind: 'nfr',
									weight: 5,
									author: 'Lead',
									role: 'lead_architect',
									productionMode: 'human-authored'
								},
								{
									id: `c2-${opts.subjectId}`,
									name: 'Critère 2',
									description: 'd2',
									kind: 'cost',
									weight: 3,
									author: 'Lead',
									role: 'lead_architect',
									productionMode: 'human-authored'
								}
							]
						},
						options: {
							create: [
								{
									id: `o1-${opts.subjectId}`,
									title: 'Option A',
									summary: 'sA',
									origin: 'human',
									author: 'Lead',
									role: 'lead_architect',
									productionMode: 'human-authored',
									evaluations: {
										create: [
											{
												criterionId: `c1-${opts.subjectId}`,
												score: 2,
												justification: 'OK',
												author: 'Lead',
												role: 'lead_architect',
												productionMode: 'human-authored'
											},
											{
												criterionId: `c2-${opts.subjectId}`,
												score: 1,
												justification: 'OK',
												author: 'Lead',
												role: 'lead_architect',
												productionMode: 'human-authored'
											}
										]
									}
								},
								{
									id: `o2-${opts.subjectId}`,
									title: 'Option B',
									summary: 'sB',
									origin: 'human',
									author: 'Lead',
									role: 'lead_architect',
									productionMode: 'human-authored',
									evaluations: {
										create: [
											{
												criterionId: `c1-${opts.subjectId}`,
												score: 0,
												justification: 'Moyen',
												author: 'Lead',
												role: 'lead_architect',
												productionMode: 'human-authored'
											},
											{
												criterionId: `c2-${opts.subjectId}`,
												score: 2,
												justification: 'Économique',
												author: 'Lead',
												role: 'lead_architect',
												productionMode: 'human-authored'
											}
										]
									}
								}
							]
						}
					}
				}
			}
		});
		return {
			leadSession,
			expertSession,
			opt1Id: `o1-${opts.subjectId}`,
			opt2Id: `o2-${opts.subjectId}`
		};
	}

	it('Régression 1 (K16): updateEngagementInDb ne corrompt pas awaiting_review en L3_decided et PATCH L4 refuse toute décision non affirmée', async () => {
		const projectId = `reg-k16-${stamp}`;
		const subjectId = `sub-reg-k16-${stamp}`;
		const { leadSession, expertSession, opt1Id, opt2Id } = await seedL2Subject({ projectId, subjectId });

		const decRes = await postDecision(
			makeEvent({ projectId, subjectId }, expertSession, {
				retainedOptionId: opt1Id,
				rationale: 'Proposition expert non encore affirmée',
				reversibility: 'reversible',
				rejected: [{ optionId: opt2Id, reason: 'Moins adaptée' }]
			})
		);
		expect(decRes.status).toBe(201);

		await updateEngagementInDb(projectId, {
			subjects: [
				{
					id: subjectId,
					section_ref: '§2.1',
					name: 'Sujet L2 complet',
					level: 'L1_framed',
					blocking_count: 0,
					unlocks_count: 0,
					waiting_for_role: 'lead_architect',
					relative_effort: 'M',
					last_transition_date: new Date().toISOString(),
					stall_days: 0,
					is_stalled: false,
					dependent_subject_ids: []
				}
			]
		});

		const dbSubj = await prisma.subject.findUniqueOrThrow({ where: { id: subjectId } });
		expect(dbSubj.maturityLevel).toBe('L2_decomposed');
		expect(dbSubj.deliberationStatus).toBe('awaiting_review');

		// Même si la colonne DB avait dérivé à L3_decided, PATCH L4 évalue computeSubjectMaturity (awaitingReview) et bloque en 422
		await prisma.subject.update({ where: { id: subjectId }, data: { maturityLevel: 'L3_decided' } });
		const current = await (await getSubject(makeEvent({ projectId, subjectId }, leadSession))).json();
		const l4Blocked = await patchSubject(
			makeEvent({ projectId, subjectId }, leadSession, {
				expectedVersion: current.subject.version,
				maturityLevel: 'L4_specified'
			})
		);
		expect(l4Blocked.status).toBe(422);
	});

	it('Régression 2 (Non-rétrogradation L1/L2 & derived_subjects_l1): un JSON périmé L0_named ne rétrograde pas L1_framed/L2_decomposed et derived_subjects_l1 reflète le calcul relationnel', async () => {
		const projectId = `reg-nodown-${stamp}`;
		const parentId = `sub-parent-${stamp}`;
		const childId = `sub-child-${stamp}`;
		const { leadSession, opt1Id, opt2Id } = await seedL2Subject({
			projectId,
			subjectId: parentId,
			sectionRef: '§2'
		});

		await postDecision(
			makeEvent({ projectId, subjectId: parentId }, leadSession, {
				retainedOptionId: opt1Id,
				rationale: 'Arbitrage Lead',
				reversibility: 'reversible',
				rejected: [{ optionId: opt2Id, reason: 'Écartée' }]
			})
		);

		// Sujet enfant avec énoncé + 2 critères (L1 relationnel) mais colonne DB lagging à L0_named
		await prisma.subject.create({
			data: {
				id: childId,
				projectId,
				sectionRef: '§2.1',
				name: 'Sous-sujet cadré',
				domain: 'general',
				problemStatement: 'Problème enfant cadré',
				maturityLevel: 'L0_named',
				deliberationStatus: 'open',
				criteria: {
					create: [
						{
							id: `c1-${childId}`,
							name: 'C1',
							description: 'd1',
							kind: 'nfr',
							weight: 3,
							author: 'Lead',
							role: 'lead_architect',
							productionMode: 'human-authored'
						},
						{
							id: `c2-${childId}`,
							name: 'C2',
							description: 'd2',
							kind: 'cost',
							weight: 2,
							author: 'Lead',
							role: 'lead_architect',
							productionMode: 'human-authored'
						}
					]
				}
			}
		});

		// Avant même toute sync DB, le parent doit voir derived_subjects_l1 = true via la maturité calculée de l'enfant
		const parentSnapBefore = await computeSubjectMaturity({ projectId, subjectId: parentId });
		expect(
			parentSnapBefore.criteriaReport.transitions.L4_specified.criteria.find(
				(c) => c.id === 'derived_subjects_l1'
			)?.satisfied
		).toBe(true);

		// Sauvegarde client périmée annonçant L0_named pour l'enfant : ne doit pas rétrograder, doit synchroniser L1_framed
		await updateEngagementInDb(projectId, {
			subjects: [
				{
					id: childId,
					section_ref: '§2.1',
					name: 'Sous-sujet cadré',
					level: 'L0_named',
					blocking_count: 0,
					unlocks_count: 0,
					waiting_for_role: 'lead_architect',
					relative_effort: 'S',
					last_transition_date: new Date().toISOString(),
					stall_days: 0,
					is_stalled: false,
					dependent_subject_ids: []
				}
			]
		});

		const childAfter = await prisma.subject.findUniqueOrThrow({ where: { id: childId } });
		expect(childAfter.maturityLevel).toBe('L1_framed');

		const parentMc = await (await getMaturityCriteria(makeEvent({ projectId, subjectId: parentId }, leadSession))).json();
		expect(
			parentMc.report.transitions.L4_specified.criteria.find((c: any) => c.id === 'derived_subjects_l1')
				?.satisfied
		).toBe(true);
	});

	it('Régression 3 (Hub cutover split-brain): toutes les surfaces s’accordent sur le même niveau sur un projet basculé Hub', async () => {
		const projectId = `reg-hub-${stamp}`;
		const subjectId = `sub-hub-${stamp}`;
		const { leadSession } = await seedL2Subject({
			projectId,
			subjectId,
			strategy: JSON.stringify({ systemOfRecord: 'hub', hubEngagementId: 'eng-reg-hub' }),
			storedMaturityLevel: 'L1_framed'
		});

		const [listRes, getRes, wbRes, mcRes, decRes, engProfile] = await Promise.all([
			listSubjects(makeEvent({ projectId }, leadSession)),
			getSubject(makeEvent({ projectId, subjectId }, leadSession)),
			getWorkbench(makeEvent({ projectId, subjectId }, leadSession)),
			getMaturityCriteria(makeEvent({ projectId, subjectId }, leadSession)),
			getDecision(makeEvent({ projectId, subjectId }, leadSession)),
			getEngagementByIdFromDb(projectId)
		]);

		const listSub = (await listRes.json()).subjects.find((s: any) => s.id === subjectId);
		const getJson = await getRes.json();
		const wbJson = await wbRes.json();
		const mcJson = await mcRes.json();
		const decJson = await decRes.json();
		const engSub = engProfile?.subjects.find((s) => s.id === subjectId);

		expect(listSub.maturityLevel).toBe('L2_decomposed');
		expect(getJson.subject.maturityLevel).toBe('L2_decomposed');
		expect(wbJson.subject.maturityLevel).toBe('L2_decomposed');
		expect(wbJson.criteriaReport.displayedLevel).toBe('L2_decomposed');
		expect(mcJson.subjectLevel).toBe('L2_decomposed');
		expect(mcJson.report.displayedLevel).toBe('L2_decomposed');
		expect(decJson.subjectLevel).toBe('L2_decomposed');
		expect(decJson.maturityResult.level).toBe('L2_decomposed');
		expect(engSub?.level).toBe('L2_decomposed');

		// Même si buildUnifiedMaturitySnapshot reçoit un hubLevel explicite différent, snapshot.level et maturityResult.level restent alignés
		const aligned = buildUnifiedMaturitySnapshot({
			maturityInput: {
				subject: { id: 's', name: 'S', problemStatement: 'P' },
				criteria: [],
				options: [],
				evaluations: [],
				arguments: []
			},
			criteriaInput: {
				subject: { id: 's', name: 'S', level: 'L0_named', hubLevel: 'L1_framed' },
				isHubCutover: true
			}
		});
		expect(aligned.level).toBe('L1_framed');
		expect(aligned.maturityResult.level).toBe('L1_framed');
	});

	it('Régression 4 (Révision non-Lead après DECISION_ASSERTED): invalide la validation antérieure, repasse en awaiting_review et autorise une nouvelle affirmation', async () => {
		const projectId = `reg-rev-${stamp}`;
		const subjectId = `sub-rev-${stamp}`;
		const { leadSession, expertSession, opt1Id, opt2Id } = await seedL2Subject({ projectId, subjectId });

		// 1. Décision initiale non-Lead -> L2_decomposed, awaitingReview: true
		const d1 = await postDecision(
			makeEvent({ projectId, subjectId }, expertSession, {
				retainedOptionId: opt1Id,
				rationale: 'Choix initial Option A',
				reversibility: 'reversible',
				rejected: [{ optionId: opt2Id, reason: 'Option B moins adaptée' }]
			})
		);
		expect(d1.status).toBe(201);
		const d1Json = await d1.json();
		expect(d1Json.subjectLevel).toBe('L2_decomposed');
		expect(d1Json.awaitingReview).toBe(true);

		// 2. Affirmation par le Lead -> L3_decided, awaitingReview: false
		const a1 = await assertDecision(makeEvent({ projectId, subjectId }, leadSession, {}));
		expect(a1.status).toBe(200);
		const a1Json = await a1.json();
		expect(a1Json.subjectLevel).toBe('L3_decided');
		expect(a1Json.awaitingReview).toBe(false);

		// 3. Révision non-Lead vers Option B -> l'ancienne assertion NE DOIT PLUS revalider la révision
		const d2 = await postDecision(
			makeEvent({ projectId, subjectId }, expertSession, {
				retainedOptionId: opt2Id,
				rationale: 'Révision vers Option B',
				reversibility: 'costly',
				rejected: [{ optionId: opt1Id, reason: 'Option A écartée en révision' }]
			})
		);
		expect(d2.status).toBe(201);
		const d2Json = await d2.json();
		expect(d2Json.subjectLevel).toBe('L2_decomposed');
		expect(d2Json.awaitingReview).toBe(true);
		expect(d2Json.decision.validatedBy).toBeUndefined();

		const getAfterRev = await (await getDecision(makeEvent({ projectId, subjectId }, leadSession))).json();
		expect(getAfterRev.subjectLevel).toBe('L2_decomposed');
		expect(getAfterRev.awaitingReview).toBe(true);
		expect(getAfterRev.decision.validatedBy).toBeUndefined();

		// 4. Le Lead peut de nouveau affirmer la révision (pas d'idempotence fantôme sur l'ancienne version)
		const a2 = await assertDecision(makeEvent({ projectId, subjectId }, leadSession, {}));
		expect(a2.status).toBe(200);
		const a2Json = await a2.json();
		expect(a2Json.alreadyAsserted).toBeUndefined();
		expect(a2Json.subjectLevel).toBe('L3_decided');
		expect(a2Json.awaitingReview).toBe(false);
	});

	it('Régression dialogueMessages: un appel saveEngagementToDb partiel avec subjects: [] préserve subjectId des sujets du projet', async () => {
		const projectId = `reg-dlg-${stamp}`;
		const subjectId = `sub-dlg-${stamp}`;
		await seedL2Subject({ projectId, subjectId });

		await saveEngagementToDb({
			id: projectId,
			title: `Projet ${projectId}`,
			shortName: 'REG',
			type: 'project_rfp',
			badge: 'REG',
			description: 'Test régression SSOT',
			defaultSubjectId: subjectId,
			defaultDocId: '',
			strategy: { objectives: [], principles: [], constraints: [] },
			participants: [],
			subjects: [],
			drafts: {},
			statements: [],
			corpusDocuments: [],
			dialogueMessages: [
				{
					id: `msg-reg-${stamp}`,
					subjectId,
					channel: 'internal',
					author: 'Expert',
					role: 'domain_expert',
					content: 'Message ciblé sur un sujet existant',
					timestamp: new Date().toISOString(),
					isAi: false
				}
			]
		});

		const msg = await prisma.dialogueMessage.findUniqueOrThrow({ where: { id: `msg-reg-${stamp}` } });
		expect(msg.subjectId).toBe(subjectId);
	});
});
