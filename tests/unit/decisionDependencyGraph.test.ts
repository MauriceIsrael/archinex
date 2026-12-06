import { describe, it, expect } from 'vitest';
import { buildDecisionDependencyGraph } from '$lib/domain/decisionDependencyGraph';
import type { Statement } from '$lib/types/epistemic';
import type { MaturitySubject } from '$lib/domain/maturityBoard';

function makeStmt(
	id: string,
	subjectId: string,
	status: Statement['status'],
	basedOn: string[] = []
): Statement {
	return {
		id,
		projectId: 'p1',
		subjectId,
		section: subjectId,
		triplet: { subject: `node-${id}`, predicate: 'uses', value: `val-${id}` },
		justification: { basedOn },
		authority: { author: 'arch', role: 'lead_architect', productionMode: 'human-authored' },
		maturity: { confidence: 'verified', subjectLevel: 'L3_decided' },
		revisability: {},
		status,
		version: 1,
		createdAt: '2026-12-06T00:00:00Z',
		updatedAt: '2026-12-06T00:00:00Z'
	};
}

describe('buildDecisionDependencyGraph', () => {
	const subjects = [
		{ id: 'subj-a', section_ref: '§1', name: 'Coeur IP', level: 'L3_decided' },
		{ id: 'subj-b', section_ref: '§2', name: 'Sécurité', level: 'L3_decided' },
		{ id: 'subj-c', section_ref: '§3', name: 'Datacentre', level: 'L3_decided' }
	] as MaturitySubject[];

	it('colore en rouge toute la chaîne de dépendance issue d’une décision réfutée tout en préservant les nœuds sains', () => {
		const statements = [
			makeStmt('s1', 'subj-a', 'retracted', []),
			makeStmt('s2', 'subj-b', 'contested', ['s1']),
			makeStmt('s3', 'subj-b', 'active', ['s2']),
			makeStmt('s4', 'subj-c', 'active', [])
		];

		const graph = buildDecisionDependencyGraph(statements, subjects);

		expect(graph.retractedCount).toBe(1);
		expect(graph.impactedChainCount).toBe(2);
		expect(graph.activeCount).toBe(1);
		expect(graph.edges).toHaveLength(2);
		expect(graph.edges.every((e) => e.isBrokenChain)).toBe(true);

		expect(graph.mermaidCode).toContain(':::retractedNode');
		expect(graph.mermaidCode).toContain(':::impactedNode');
		expect(graph.mermaidCode).toContain(':::activeNode');
		expect(graph.mermaidCode).toContain('linkStyle 0 stroke:#dc2626,stroke-width:3px');
		expect(graph.mermaidCode).toContain('linkStyle 1 stroke:#dc2626,stroke-width:3px');
	});

	it('filtre sur un sujet tout en conservant ses dépendances inter-sujets', () => {
		const statements = [
			makeStmt('s1', 'subj-a', 'active', []),
			makeStmt('s2', 'subj-b', 'active', ['s1']),
			makeStmt('s4', 'subj-c', 'active', [])
		];

		const graph = buildDecisionDependencyGraph(statements, subjects, {
			filterSubjectId: 'subj-a'
		});

		expect(graph.nodes.map((n) => n.id)).toEqual(['s1', 's2']);
		expect(graph.edges).toHaveLength(1);
		expect(graph.edges[0].isBrokenChain).toBe(false);
		expect(graph.mermaidCode).toContain('linkStyle 0 stroke:#64748b');
	});

	it('relie les sujets via depends_on_subject_ids et exigences partagées, et propage le rouge aux sujets dépendants sans énoncé', () => {
		const linkedSubjects = [
			{
				id: 'subj-a',
				section_ref: '§1',
				name: 'Socle Sécurité',
				level: 'L3_decided',
				requirementRefs: ['REQ-01']
			},
			{
				id: 'subj-b',
				section_ref: '§2',
				name: 'Interco Lot 3',
				level: 'L3_decided',
				depends_on_subject_ids: ['subj-a']
			},
			{
				id: 'subj-c',
				section_ref: '§3',
				name: 'Audit & Conformité',
				level: 'L2_decomposed',
				requirementRefs: ['REQ-01']
			}
		] as unknown as MaturitySubject[];

		const statements = [makeStmt('s1', 'subj-a', 'retracted', [])];

		const graph = buildDecisionDependencyGraph(statements, linkedSubjects);

		expect(graph.nodes.some((n) => n.id === 'subj:subj-b' && n.isInRetractedChain)).toBe(true);
		expect(graph.edges.some((e) => e.edgeKind === 'subject' && e.isBrokenChain)).toBe(true);
		expect(graph.edges.some((e) => e.edgeKind === 'shared_requirement')).toBe(true);
		expect(graph.mermaidCode).toContain('exigence commune');
	});

	it('lit requirement_ids, dependent_subject_ids et parent_subject_id normalisés par maturityBoard', () => {
		const subjectsFromStore = [
			{
				id: 'subj-1',
				section_ref: '§1',
				name: 'Socle',
				level: 'L3_decided',
				requirement_ids: ['REQ-99'],
				dependent_subject_ids: ['subj-2']
			},
			{
				id: 'subj-2',
				section_ref: '§2',
				name: 'Réseau',
				level: 'L3_decided',
				dependent_subject_ids: []
			},
			{
				id: 'subj-3',
				section_ref: '§3',
				name: 'Gouvernance',
				level: 'L2_decomposed',
				requirement_ids: ['REQ-99'],
				dependent_subject_ids: []
			}
		] as unknown as MaturitySubject[];

		const graph = buildDecisionDependencyGraph([], subjectsFromStore);
		expect(graph.nodes).toHaveLength(3);
		expect(graph.edges.some((e) => e.edgeKind === 'subject')).toBe(true);
		expect(graph.edges.some((e) => e.edgeKind === 'shared_requirement')).toBe(true);
		expect(graph.mermaidCode).not.toContain('subgraph sg_');
		expect(graph.mermaidCode).toContain('L2 Décomposé');
	});

	it('propage transitivement amont/aval sur subjectPairs quand filterSubjectId est actif', () => {
		const chainSubjects = [
			{ id: 'subj-1', section_ref: '§1', name: 'Racine', level: 'L3_decided', dependent_subject_ids: [] },
			{ id: 'subj-2', section_ref: '§2', name: 'Pivot', level: 'L2_decomposed', depends_on_subject_ids: ['subj-1'], dependent_subject_ids: [] },
			{ id: 'subj-3', section_ref: '§3', name: 'Feuille', level: 'L1_identified', depends_on_subject_ids: ['subj-2'], dependent_subject_ids: [] },
			{ id: 'subj-4', section_ref: '§4', name: 'Isolé', level: 'L0_raw', dependent_subject_ids: [] }
		] as unknown as MaturitySubject[];

		const graph = buildDecisionDependencyGraph([], chainSubjects, { filterSubjectId: 'subj-1' });
		expect(graph.nodes.map((n) => n.subjectId).sort()).toEqual(['subj-1', 'subj-2', 'subj-3']);
		expect(graph.edges).toHaveLength(2);
		const pivot = graph.nodes.find((n) => n.subjectId === 'subj-2');
		expect(pivot?.antecedentCount).toBe(1);
		expect(pivot?.dependentCount).toBe(1);
	});
});
