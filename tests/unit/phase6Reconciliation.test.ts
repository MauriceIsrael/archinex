import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computePhaseNavigation } from '$lib/domain/phaseNavigation';

describe('Phase 6 · Build & Réconciliation', () => {
	it('calcule l’état de la Phase 6 (reconciliation) selon les sujets scellés/décidés', () => {
		const navEmpty = computePhaseNavigation({
			subjects: [],
			corpusCount: 0,
			frozenSnapshotIds: []
		});
		expect(navEmpty.phases.reconciliation.status).toBe('not_started');

		const navSealed = computePhaseNavigation({
			subjects: [
				{ id: 's1', section_ref: '§1', name: 'Core', level: 'L5_archived' } as any
			],
			corpusCount: 1,
			frozenSnapshotIds: ['s1']
		});
		expect(navSealed.phases.reconciliation.status).toBe('ready');
	});

	it('sépare Phase 5 (Consolidation & Récap Design) et Phase 6 (Build & Réconciliation) dans le header et les vues', () => {
		const header = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/ProjectEngagementHeader.svelte'),
			'utf-8'
		);
		const phase5 = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/Phase5ConsolidationHub.svelte'),
			'utf-8'
		);
		const phase6 = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/Phase6ReconciliationHub.svelte'),
			'utf-8'
		);

		expect(header).toContain('data-testid="phase-tab-consolidation"');
		expect(header).toContain('data-testid="phase-tab-reconciliation"');
		expect(phase5).not.toContain('<Phase5DriftView');
		expect(phase6).toContain('<Phase5DriftView');
		expect(phase6).toContain('<Phase5RealizationPanel');
	});
});
