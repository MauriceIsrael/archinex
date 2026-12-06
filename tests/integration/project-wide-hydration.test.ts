import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { prisma } from '../../src/lib/server/prisma';
import { hydrateAndVerifyProject } from '../../src/lib/server/edp/projectWideHydration';

const RUN = `pwh_${Date.now()}`;
const PROJECT_ID = `proj_${RUN}`;
const SUBJECT_ID = `sub_${RUN}`;
const OPTION_ID = `opt_${RUN}`;
const DECISION_ID = `dec_${RUN}`;
const EDP_ID = `edp_${RUN}`;

describe('hydrateAndVerifyProject — Hydratation globale projet via Prisma', () => {
	beforeAll(async () => {
		await prisma.project.create({
			data: {
				id: PROJECT_ID,
				title: 'Projet Test Hydratation Globale',
				shortName: 'PWH',
				type: 'architecture',
				badge: 'Test',
				description: 'Test intégration hydratation globale',
				strategy: 'Test intégration hydratation globale',
				status: 'active'
			}
		});

		await prisma.subject.create({
			data: {
				id: SUBJECT_ID,
				projectId: PROJECT_ID,
				sectionRef: 'SEC-1',
				name: 'Socle Réseau & Sécurité OAM',
				domain: 'infra',
				problemStatement: 'Isoler le plan d’administration OAM avec bastion dédié.',
				maturityLevel: 'L3_decided',
				deliberationStatus: 'arbitrated'
			}
		});

		await prisma.option.create({
			data: {
				id: OPTION_ID,
				subjectId: SUBJECT_ID,
				title: 'Zone OAM cloisonnée avec bastion',
				summary: 'Déploiement VRF OOB et bastion SSH/TLS dédié.',
				origin: 'human-authored',
				author: 'lead-architect',
				productionMode: 'human-authored',
				status: 'retained'
			}
		});

		await prisma.decision.create({
			data: {
				id: DECISION_ID,
				subjectId: SUBJECT_ID,
				retainedOptionId: OPTION_ID,
				rationale: 'Option retenue pour garantir le cloisonnement OAM.',
				reversibility: 'costly',
				arbiterId: 'lead-architect',
				arbiterRole: 'lead_architect'
			}
		});

		await prisma.executableDecisionPackage.create({
			data: {
				id: EDP_ID,
				decisionId: DECISION_ID,
				subjectId: SUBJECT_ID,
				revision: 1,
				status: 'validated',
				policyHash: 'test-policy-hash',
				content: JSON.stringify({
					explicitBindings: [
						{ urn: 'urn:archinex:ontology:security:zone:oam', revision: 1 }
					]
				})
			}
		});
	});

	afterAll(async () => {
		await prisma.executableDecisionPackage.deleteMany({ where: { subjectId: SUBJECT_ID } });
		await prisma.project.deleteMany({ where: { id: PROJECT_ID } });
		vi.restoreAllMocks();
	});

	it('agrège les sujets décidés (maturityLevel) et leurs EDP sans erreur Prisma', async () => {
		const result = await hydrateAndVerifyProject(PROJECT_ID, { dryRun: true });

		expect(result.projectId).toBe(PROJECT_ID);
		expect(result.decidedSubjectsCount).toBe(1);
		expect(result.subjectsEvaluatedCount).toBe(1);
		expect(result.subjectIds).toEqual([SUBJECT_ID]);
		expect(result.mergedBindingsCount).toBeGreaterThan(0);
		expect(result.hydratedInventory).toBeDefined();
		expect(result.armEnvelope).toBeDefined();
		expect(result.oracleResult).toBeDefined();
		expect(result.message).toContain('Hydratation globale projet');
	});
});
