import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ProjectRealizationCoverage } from '$lib/server/edp/driftOverviewService';

const { mockAuthorize, mockGetProjectRealizationCoverage, mockPrisma } = vi.hoisted(() => ({
	mockAuthorize: vi.fn(),
	mockGetProjectRealizationCoverage: vi.fn<() => Promise<ProjectRealizationCoverage>>(),
	mockPrisma: {
		requirementSource: { findMany: vi.fn() },
		subject: { findMany: vi.fn() },
		executableDecisionPackage: { findMany: vi.fn() },
		domainEvent: { findFirst: vi.fn() }
	}
}));

vi.mock('$lib/server/projects/projectAccess', () => ({
	authorizeProjectAccess: (...args: unknown[]) => mockAuthorize(...args)
}));

vi.mock('$lib/server/prisma', () => ({
	prisma: mockPrisma
}));

vi.mock('$lib/server/edp/driftOverviewService', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/edp/driftOverviewService')>();
	return {
		...actual,
		getProjectRealizationCoverage: (...args: unknown[]) =>
			mockGetProjectRealizationCoverage(...(args as []))
	};
});

import { GET } from '../../src/routes/api/projects/[projectId]/coverage/+server';

function makeCoverageEvent(projectId = 'proj-cov-399') {
	return {
		params: { projectId },
		url: new URL(`http://localhost/api/projects/${projectId}/coverage?threshold=decided`)
	} as unknown as Parameters<typeof GET>[0];
}

function seedBaseDb(edpContent: string, revision = 2) {
	mockAuthorize.mockResolvedValue({ user: { id: 'user-1', role: 'architect' } });
	mockPrisma.requirementSource.findMany.mockResolvedValue([
		{
			id: 'src-1',
			sha256: 'a'.repeat(64),
			title: 'CCTP Réseau',
			requirements: [
				{
					id: 'req-1',
					clauseRef: 'REQ-01',
					title: 'Déployer le commutateur cœur',
					category: 'Réseau',
					criticality: 'bloquant',
					proposedDisposition: 'deliberated',
					decidedDisposition: 'deliberated',
					proposedReason: 'Exigence structurante',
					decidedReason: 'Validé en comité',
					decidedBy: 'lead@example.org',
					clarificationQuestion: null
				}
			]
		}
	]);
	mockPrisma.subject.findMany.mockResolvedValue([
		{
			id: 'sub-1',
			name: 'Commutation cœur',
			sectionRef: 'SEC-01',
			domain: 'Réseau',
			waitingForRole: 'lead_architect',
			requirementRefs: JSON.stringify(['req-1', 'REQ-01']),
			decision: {
				id: 'dec-1',
				rationale: 'Architecture redondante validée',
				complianceCheck: JSON.stringify({ status: 'checked' }),
				decidedAt: new Date('2026-11-20T10:00:00.000Z')
			}
		}
	]);
	mockPrisma.executableDecisionPackage.findMany.mockResolvedValue([
		{
			id: 'edp-1',
			subjectId: 'sub-1',
			decisionId: 'dec-1',
			revision,
			status: 'validated',
			content: edpContent
		}
	]);
	mockPrisma.domainEvent.findFirst.mockResolvedValue(null);
}

describe('Garde stricte API /coverage contre le write-back non prouvé (#399)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('ignore realizedProven=true dans le JSON EDP si la réconciliation est non vérifiée', async () => {
		seedBaseDb(
			JSON.stringify({
				nautobotPlan: [
					{
						id: 'dev-1',
						kind: 'dcim.device',
						label: 'leaf-01',
						realizedProven: true,
						realizedAt: '2026-11-20T12:00:00.000Z'
					}
				]
			})
		);
		mockGetProjectRealizationCoverage.mockResolvedValue({
			projectId: 'proj-cov-399',
			posture: 'unverified',
			verified: false,
			lastSuccessAt: null,
			lastSuccessAgeMs: null,
			isStale: true,
			summary: { planned: 0, realized_proven: 0, declared_unproven: 0, unverified: 1, total: 1 },
			items: []
		});

		const res = await GET(makeCoverageEvent());
		const body = await res.json();
		expect(body.report.items[0].stage).toBe('planned');
		expect(body.report.items[0].plannedObjects[0].realizedProven).toBe(false);
		expect(body.report.indicators.overallRealizedProven.covered).toBe(0);
	});

	it('maintient l’exigence à planned si l’objet Nautobot est actif sans evidence_ref ou avec révision divergente', async () => {
		seedBaseDb(
			JSON.stringify({
				hydratedInventory: {
					nautobot_planned_devices: [{ id: 'dev-1', name: 'leaf-01' }]
				}
			}),
			2
		);
		mockGetProjectRealizationCoverage.mockResolvedValue({
			projectId: 'proj-cov-399',
			posture: 'no_drift',
			verified: true,
			lastSuccessAt: '2026-11-28T10:00:00.000Z',
			lastSuccessAgeMs: 1000,
			isStale: false,
			summary: { planned: 0, realized_proven: 0, declared_unproven: 1, unverified: 0, total: 1 },
			items: [
				{
					objectType: 'dcim.device',
					objectId: 'dev-1',
					objectName: 'leaf-01',
					subjectId: 'sub-1',
					decisionId: 'dec-1',
					decisionRevision: 2,
					clauseRefs: ['REQ-01'],
					state: 'declared_unproven',
					reason: 'Déclaré « active » mais non prouvé (preuve `evidence_ref` absente).',
					observedStatus: 'active',
					evidence: {
						realizedStatus: 'active',
						realizedAt: '2026-11-28T09:55:00.000Z',
						realizedRevision: 2,
						realizedBy: 'conn@1.0',
						evidenceRef: null
					},
					nautobotUrl: 'https://nautobot.example/dcim/devices/dev-1/'
				}
			]
		});

		const res = await GET(makeCoverageEvent());
		const body = await res.json();
		expect(body.report.items[0].stage).toBe('planned');
		expect(body.report.items[0].plannedObjects[0].realizedProven).toBe(false);
		expect(body.report.items[0].plannedObjects[0].realizationState).toBe('declared_unproven');
		expect(body.report.indicators.overallRealizedProven.covered).toBe(0);
	});

	it('passe à realized_proven uniquement lorsque evidence_ref est présent et realized_revision concorde', async () => {
		seedBaseDb(
			JSON.stringify({
				hydratedInventory: {
					nautobot_planned_devices: [{ id: 'dev-1', name: 'leaf-01' }]
				}
			}),
			2
		);
		mockGetProjectRealizationCoverage.mockResolvedValue({
			projectId: 'proj-cov-399',
			posture: 'no_drift',
			verified: true,
			lastSuccessAt: '2026-11-28T10:00:00.000Z',
			lastSuccessAgeMs: 1000,
			isStale: false,
			summary: { planned: 0, realized_proven: 1, declared_unproven: 0, unverified: 0, total: 1 },
			items: [
				{
					objectType: 'dcim.device',
					objectId: 'dev-1',
					objectName: 'leaf-01',
					subjectId: 'sub-1',
					decisionId: 'dec-1',
					decisionRevision: 2,
					clauseRefs: ['REQ-01'],
					state: 'realized_proven',
					reason: 'Réalisé et prouvé (rév. 2).',
					observedStatus: 'active',
					evidence: {
						realizedStatus: 'active',
						realizedAt: '2026-11-28T09:55:00.000Z',
						realizedRevision: 2,
						realizedBy: 'gitops-forge-connector@1.0.0',
						evidenceRef: 'https://forge.example/org/repo/pulls/42'
					},
					nautobotUrl: 'https://nautobot.example/dcim/devices/dev-1/'
				}
			]
		});

		const res = await GET(makeCoverageEvent());
		const body = await res.json();
		expect(body.report.items[0].stage).toBe('realized_proven');
		expect(body.report.items[0].plannedObjects[0].realizedProven).toBe(true);
		expect(body.report.items[0].plannedObjects[0].evidenceRef).toBe(
			'https://forge.example/org/repo/pulls/42'
		);
		expect(body.report.indicators.overallRealizedProven.covered).toBe(1);
	});

	it('refuse qu’un snapshot d’une révision antérieure (rév. 4) valide un EDP amendé (rév. 5)', async () => {
		seedBaseDb(
			JSON.stringify({
				hydratedInventory: {
					nautobot_planned_devices: [{ id: 'dev-1', name: 'edge-01' }]
				}
			}),
			5
		);
		mockGetProjectRealizationCoverage.mockResolvedValue({
			projectId: 'proj-cov-399',
			posture: 'no_drift',
			verified: true,
			lastSuccessAt: '2026-11-28T10:00:00.000Z',
			lastSuccessAgeMs: 1000,
			isStale: false,
			summary: { planned: 0, realized_proven: 1, declared_unproven: 0, unverified: 0, total: 1 },
			items: [
				{
					objectType: 'dcim.device',
					objectId: 'dev-1',
					objectName: 'edge-01',
					subjectId: 'sub-1',
					decisionId: 'dec-1',
					decisionRevision: 4,
					clauseRefs: ['REQ-01'],
					state: 'realized_proven',
					reason: 'Réalisé et prouvé (rév. 4).',
					observedStatus: 'active',
					evidence: {
						realizedStatus: 'active',
						realizedAt: '2026-11-28T09:55:00.000Z',
						realizedRevision: 4,
						realizedBy: 'gitops-forge-connector@1.0.0',
						evidenceRef: 'https://forge.example/org/repo/pulls/101'
					},
					nautobotUrl: 'https://nautobot.example/dcim/devices/dev-1/'
				}
			]
		});

		const res = await GET(makeCoverageEvent());
		const body = await res.json();
		expect(body.report.items[0].stage).toBe('planned');
		expect(body.report.items[0].plannedObjects[0].realizedProven).toBe(false);
		expect(body.report.items[0].plannedObjects[0].realizationState).toBe('declared_unproven');
		expect(body.report.indicators.overallRealizedProven.covered).toBe(0);
	});

	it('empêche la collision de noms entre types Nautobot distincts (tenancy.tenant vs dcim.device)', async () => {
		seedBaseDb(
			JSON.stringify({
				hydratedInventory: {
					nautobot_planned_devices: [{ id: 'dev-1', name: 'edge-01' }],
					tenants: [{ id: 'ten-1', name: 'edge-01' }]
				}
			}),
			2
		);
		mockGetProjectRealizationCoverage.mockResolvedValue({
			projectId: 'proj-cov-399',
			posture: 'no_drift',
			verified: true,
			lastSuccessAt: '2026-11-28T10:00:00.000Z',
			lastSuccessAgeMs: 1000,
			isStale: false,
			summary: { planned: 0, realized_proven: 1, declared_unproven: 0, unverified: 0, total: 1 },
			items: [
				{
					objectType: 'tenancy.tenant',
					objectId: 'ten-1',
					objectName: 'edge-01',
					subjectId: 'sub-1',
					decisionId: 'dec-1',
					decisionRevision: 2,
					clauseRefs: ['REQ-01'],
					state: 'realized_proven',
					reason: 'Réalisé et prouvé (rév. 2).',
					observedStatus: 'active',
					evidence: {
						realizedStatus: 'active',
						realizedAt: '2026-11-28T09:55:00.000Z',
						realizedRevision: 2,
						realizedBy: 'gitops-forge-connector@1.0.0',
						evidenceRef: 'https://forge.example/org/repo/pulls/102'
					},
					nautobotUrl: 'https://nautobot.example/tenancy/tenants/ten-1/'
				}
			]
		});

		const res = await GET(makeCoverageEvent());
		const body = await res.json();
		const plannedObjects = body.report.items[0].plannedObjects as Array<{
			id: string;
			kind: string;
			realizedProven: boolean;
			realizationState: string;
		}>;
		const deviceObj = plannedObjects.find((o) => o.kind === 'dcim.device');
		const tenantObj = plannedObjects.find((o) => o.kind === 'tenancy.tenant');
		expect(deviceObj?.realizedProven).toBe(false);
		expect(deviceObj?.realizationState).toBe('planned');
		expect(tenantObj?.realizedProven).toBe(true);
		expect(tenantObj?.realizationState).toBe('realized_proven');
	});
});
