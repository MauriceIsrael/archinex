import { describe, it, expect, beforeEach } from 'vitest';
import { render } from 'svelte/server';
import DecisionDependencyGraphView from '$lib/components/deliberation/DecisionDependencyGraphView.svelte';
import { deliberationStore } from '$lib/stores/deliberationStore.svelte';

describe('DecisionDependencyGraphView.svelte', () => {
	beforeEach(() => {
		deliberationStore.statements = [
			{
				id: 'stmt-1',
				subjectId: 'subj-1',
				section: '§1',
				triplet: { subject: 'HSM', predicate: 'uses', value: 'FIPS 140-3 L3' },
				justification: { basedOn: [] },
				authority: { author: 'arch', role: 'lead_architect', productionMode: 'human-authored' },
				maturity: { confidence: 'verified', subjectLevel: 'L3_decided' },
				revisability: { antecedents: [] },
				status: 'active',
				createdAt: '2026-12-06T00:00:00.000Z',
				updatedAt: '2026-12-06T00:00:00.000Z'
			}
		];
		deliberationStore.subjects = [
			{
				id: 'subj-1',
				section_ref: '§1',
				name: 'Sécurité PKI & HSM',
				level: 'L3_decided',
				blocking_count: 0,
				unlocks_count: 1,
				waiting_for_role: 'lead_architect',
				relative_effort: 'M',
				last_transition_date: '2026-12-06T00:00:00.000Z',
				stall_days: 0,
				is_stalled: false,
				dependent_subject_ids: []
			}
		];
	});

	it('rend le graphe des dépendances entre décisions en SSR sans erreur', () => {
		const { html } = render(DecisionDependencyGraphView, {
			props: { title: 'Graphe Test', compact: false }
		});
		expect(html).toContain('Graphe Test');
		expect(html).toContain('Sécurité PKI');
	});
});
