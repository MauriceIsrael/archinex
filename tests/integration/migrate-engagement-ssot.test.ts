import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '$lib/server/prisma';
import { runMigration } from '../../scripts/migrate-engagement-ssot';

describe('Migration SSOT Engagement JSON -> Tables relationnelles (#386)', () => {
	const stamp = Date.now();
	const engId = `test-mig-ssot-${stamp}`;
	const engProtectedId = `test-mig-nodowngrade-${stamp}`;
	const sub1Id = `sub-mig-1-${stamp}`;
	const sub2Id = `sub-mig-2-${stamp}`;
	const subProtectedId = `sub-mig-prot-${stamp}`;
	const optProtId = `opt-mig-prot-${stamp}`;
	const stmt1Id = `stmt-mig-1-${stamp}`;
	const stmt2Id = `stmt-mig-2-${stamp}`;

	beforeAll(async () => {
		// Engagement complet avec participants email pré-compte, drafts, dialogueMessages, statements & antecedents
		await prisma.engagement.upsert({
			where: { id: engId },
			create: {
				id: engId,
				title: 'Projet Migration Complète SSOT',
				shortName: 'MigSSOT',
				type: 'project_rfp',
				badge: 'MIG · TEST',
				description: 'Validation complète de la migration relationnelle',
				defaultSubjectId: sub1Id,
				defaultDocId: 'doc-default-mig',
				status: 'active',
				strategy: JSON.stringify({
					objectives: ['Tolérance aux pannes', 'Conformité'],
					principles: ['Zero-Trust'],
					constraints: ['Souveraineté UE']
				}),
				participants: JSON.stringify([
					{
						id: 'usr-lead-mig',
						name: 'Lead Architect Mig',
						email: 'Lead.Mig@Example.ORG',
						role: 'lead_architect',
						domains: ['architecture']
					},
					{
						name: 'Expert Pré-Compte',
						email: 'Pre.Account@Example.ORG',
						role: 'domain_expert',
						domains: ['security', 'network']
					}
				]),
				subjects: JSON.stringify([
					{
						id: sub1Id,
						section_ref: '§1.1',
						name: 'Segmentation Réseau Cœur',
						domain: 'network',
						level: 'L2_decomposed',
						problemStatement: 'Comment isoler les plans de contrôle et données ?',
						requirement_refs: ['REQ-01', 'REQ-02'],
						depends_on: [sub2Id],
						nature: 'architecture',
						singleOptionRationale: 'Standard unique imposé par interopérabilité'
					},
					{
						id: sub2Id,
						section_ref: '§1.2',
						name: 'Gestion des Clés HSM',
						domain: 'security',
						level: 'L1_framed',
						problemStatement: 'Politique de rotation des clés racines'
					}
				]),
				drafts: JSON.stringify({
					[sub1Id]: {
						isProvisional: false,
						maturity: 'L2_decomposed',
						retenu: ['Micro-segmentation VRF'],
						suppose: [{ text: 'BGP EVPN supporté', consequence: 'Routeurs PE compatibles', cost_hint: '+10 k€' }],
						conflit: [],
						manque: [],
						variante_b: {
							title: 'Overlay IPsec léger',
							cost_delta: '-15 %',
							trade_off: 'Moins d’isolation L2 mais déploiement rapide'
						},
						detailedSpec: '# Spécification HLD Segmentation\n\nSection complète.',
						updatedBy: 'Lead Architect Mig'
					}
				}),
				dialogueMessages: JSON.stringify([
					{
						id: `msg-${stamp}-1`,
						subjectId: sub1Id,
						channel: 'internal',
						author: 'Expert Sécurité',
						role: 'domain_expert',
						content: 'Vérifier compatibilité FIPS 140-3 sur les HSM.',
						timestamp: '2026-10-01T10:00:00Z',
						isAi: false
					},
					{
						id: `msg-${stamp}-2`,
						channel: 'expert_review',
						author: 'Synthétiseur',
						role: 'synthesizer',
						content: 'Synthèse globale du projet prête.',
						timestamp: '2026-10-01T11:00:00Z',
						isAi: true
					}
				]),
				statements: JSON.stringify([
					{
						id: stmt1Id,
						subjectId: sub1Id,
						section: '§1.1',
						triplet: { subject: 'core', predicate: 'uses', value: 'EVPN-VXLAN' },
						authority: { author: 'Lead', role: 'lead_architect', productionMode: 'human-authored' },
						maturity: { confidence: 'verified', subjectLevel: 'L2_decomposed' },
						revisability: { antecedents: [stmt2Id] }
					},
					{
						id: stmt2Id,
						subjectId: sub2Id,
						section: '§1.2',
						triplet: { subject: 'hsm', predicate: 'enforces', value: 'FIPS-140-3' },
						authority: { author: 'Expert', role: 'domain_expert', productionMode: 'human-authored' },
						maturity: { confidence: 'verified', subjectLevel: 'L1_framed' },
						revisability: { antecedents: [] }
					}
				])
			},
			update: {}
		});

		// Engagement avec un sujet déjà arbitré L3_decided + Decision en base relationnelle
		await prisma.project.upsert({
			where: { id: engProtectedId },
			create: {
				id: engProtectedId,
				title: 'Projet Protégé Anti-Rétrogradation',
				shortName: 'NoDowngrade',
				type: 'project_rfp',
				badge: 'GUARD',
				description: 'Doit conserver son état L3_decided',
				defaultSubjectId: subProtectedId
			},
			update: {}
		});

		await prisma.subject.upsert({
			where: { id: subProtectedId },
			create: {
				id: subProtectedId,
				projectId: engProtectedId,
				sectionRef: '§9.1',
				name: 'Sujet déjà arbitré relationnellement',
				domain: 'security',
				problemStatement: 'Énoncé officiel relationnel déjà validé',
				maturityLevel: 'L3_decided',
				deliberationStatus: 'arbitrated'
			},
			update: {}
		});

		await prisma.option.upsert({
			where: { id: optProtId },
			create: {
				id: optProtId,
				subjectId: subProtectedId,
				title: 'Option Retenue Relationnelle',
				summary: 'Option choisie en base',
				origin: 'human',
				status: 'retained',
				author: 'Lead',
				role: 'lead_architect',
				productionMode: 'human-authored'
			},
			update: {}
		});

		await prisma.decision.upsert({
			where: { subjectId: subProtectedId },
			create: {
				id: `dec-prot-${stamp}`,
				subjectId: subProtectedId,
				retainedOptionId: optProtId,
				rationale: 'Décision formelle déjà actée',
				reversibility: 'reversible',
				arbiterId: 'lead-1',
				arbiterRole: 'lead_architect'
			},
			update: {}
		});

		// Ancien blob Engagement JSON obsolète annonçant L0_named et un énoncé vide
		await prisma.engagement.upsert({
			where: { id: engProtectedId },
			create: {
				id: engProtectedId,
				title: 'Projet Protégé Anti-Rétrogradation',
				shortName: 'NoDowngrade',
				type: 'project_rfp',
				badge: 'GUARD',
				description: 'Blob obsolète',
				subjects: JSON.stringify([
					{
						id: subProtectedId,
						section_ref: '§9.1',
						name: 'Sujet déjà arbitré relationnellement',
						level: 'L0_named',
						problemStatement: ''
					}
				])
			},
			update: {}
		});
	});

	afterAll(async () => {
		await prisma.statementAntecedent.deleteMany({
			where: { statementId: { in: [stmt1Id, stmt2Id] } }
		});
		await prisma.engagement.deleteMany({ where: { id: { in: [engId, engProtectedId] } } });
		await prisma.project.deleteMany({ where: { id: { in: [engId, engProtectedId] } } });
	});

	it('migre Project, ProjectMember (email normalisé), Subject, SubjectDraft, DialogueMessage, Statement et réussit --verify + idempotence', async () => {
		const stats1 = await runMigration({ dryRun: false, verify: true, client: prisma });
		expect(stats1.verificationErrors).toEqual([]);
		expect(stats1.skippedDowngrades).toBeGreaterThanOrEqual(1);

		const project = await prisma.project.findUnique({
			where: { id: engId },
			include: {
				members: true,
				subjects: { include: { draft: true } },
				dialogueMessages: true,
				statements: { include: { antecedents: true } }
			}
		});

		expect(project).toBeDefined();
		expect(project?.defaultSubjectId).toBe(sub1Id);
		expect(project?.defaultDocId).toBe('doc-default-mig');

		// Membres : e-mails normalisés en minuscules + participant pré-compte sans userId explicite
		expect(project?.members).toHaveLength(2);
		const preAccountMember = project?.members.find((m) => m.email === 'pre.account@example.org');
		expect(preAccountMember).toBeDefined();
		expect(preAccountMember?.userId).toBe('pending:pre.account@example.org');
		expect(preAccountMember?.name).toBe('Expert Pré-Compte');

		// Sujets : métadonnées & brouillon 1:1 sans colonne maturity
		const sub1 = project?.subjects.find((s) => s.id === sub1Id);
		expect(sub1).toBeDefined();
		expect(JSON.parse(sub1?.requirementRefs || '[]')).toEqual(['REQ-01', 'REQ-02']);
		expect(JSON.parse(sub1?.dependsOn || '[]')).toEqual([sub2Id]);
		expect(sub1?.nature).toBe('architecture');
		expect(sub1?.singleOptionRationale).toBe('Standard unique imposé par interopérabilité');
		expect(sub1?.draft?.detailedSpec).toContain('Spécification HLD Segmentation');
		expect(JSON.parse(sub1?.draft?.retenu || '[]')).toEqual(['Micro-segmentation VRF']);
		expect(JSON.parse(sub1?.draft?.varianteB || 'null')).toEqual({
			title: 'Overlay IPsec léger',
			cost_delta: '-15 %',
			trade_off: 'Moins d’isolation L2 mais déploiement rapide'
		});

		// DialogueMessage rattachés au projet et optionnellement au sujet
		expect(project?.dialogueMessages).toHaveLength(2);
		expect(project?.dialogueMessages.find((m) => m.id === `msg-${stamp}-1`)?.subjectId).toBe(sub1Id);
		expect(project?.dialogueMessages.find((m) => m.id === `msg-${stamp}-2`)?.subjectId).toBeNull();

		// Antécédents dans le bon ordre même si stmt1 précède stmt2 dans le JSON
		const stmt1 = project?.statements.find((s) => s.id === stmt1Id);
		expect(stmt1?.confidence).toBe('verified');
		expect(stmt1?.antecedents.map((a) => a.antecedentId)).toEqual([stmt2Id]);

		// Garde anti-rétrogradation : le sujet protégé reste L3_decided avec son énoncé officiel
		const protectedSubject = await prisma.subject.findUnique({ where: { id: subProtectedId } });
		expect(protectedSubject?.maturityLevel).toBe('L3_decided');
		expect(protectedSubject?.deliberationStatus).toBe('arbitrated');
		expect(protectedSubject?.problemStatement).toBe('Énoncé officiel relationnel déjà validé');

		// Deuxième passe strictement idempotente (aucun doublon sur members, drafts, dialogueMessages, statements)
		const stats2 = await runMigration({ dryRun: false, verify: true, client: prisma });
		expect(stats2.verificationErrors).toEqual([]);

		const membersAfter = await prisma.projectMember.count({ where: { projectId: engId } });
		const msgsAfter = await prisma.dialogueMessage.count({ where: { projectId: engId } });
		expect(membersAfter).toBe(2);
		expect(msgsAfter).toBe(2);
	});
});
