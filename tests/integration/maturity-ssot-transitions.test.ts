import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { render } from 'svelte/server';
import { prisma } from '$lib/server/prisma';
import { llmopsClient } from '$lib/server/llmops/client';
import { computeSubjectMaturity } from '$lib/server/projects/maturitySelector';
import { getEngagementByIdFromDb, saveEngagementToDb } from '$lib/server/engagementsDb';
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
