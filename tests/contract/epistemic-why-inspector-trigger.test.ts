import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { executeRetractionCascade } from '$lib/domain/retractation';
import type { Statement } from '$lib/types/epistemic';
import type { MaturitySubject } from '$lib/domain/maturityBoard';

describe('SubjectDiscussionPane epistemic statements & cross-subject cascade', () => {
	it('affiche la chaîne causale épistémique, la propagation inter-sujets et ouvre WhyInspector au clic', () => {
		const source = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/thread/SubjectDiscussionPane.svelte'),
			'utf-8'
		);
		expect(source).toContain('data-testid="subject-epistemic-statements-panel"');
		expect(source).toContain('data-testid="epistemic-cascade-impacts"');
		expect(source).toContain('deliberationStore.openWhyInspector(stmt)');
	});

	it('rétrograde en cascade les sujets liés par subjectId tout en préservant les sujets indépendants', () => {
		const makeStmt = (id: string, subjectId: string, basedOn: string[]): Statement => ({
			id,
			subjectId,
			section: subjectId,
			triplet: { subject: `ref-${id}`, predicate: 'pred', value: 'val' },
			justification: { basedOn },
			authority: { author: 'a', role: 'lead_architect', productionMode: 'human-authored' },
			maturity: { confidence: 'verified', subjectLevel: 'L3_decided' },
			revisability: { antecedents: [] },
			status: 'active',
			createdAt: '2026-12-05T00:00:00Z',
			updatedAt: '2026-12-05T00:00:00Z'
		});

		const statements = [
			makeStmt('s-root', 'subj-14', []),
			makeStmt('s-dep-1', 'subj-05', ['s-root']),
			makeStmt('s-dep-2', 'subj-06', ['s-dep-1']),
			makeStmt('s-unlinked', 'subj-01', [])
		];

		const subjects: MaturitySubject[] = [
			{ id: 'subj-14', section_ref: '§14', name: 'Interco Lot 3', level: 'L3_decided', ownerRole: 'lead_architect' } as unknown as MaturitySubject,
			{ id: 'subj-05', section_ref: '§5', name: 'HSM & PKI', level: 'L3_decided', ownerRole: 'lead_architect' } as unknown as MaturitySubject,
			{ id: 'subj-06', section_ref: '§6', name: 'Démarcation Lot 3', level: 'L3_decided', ownerRole: 'lead_architect' } as unknown as MaturitySubject,
			{ id: 'subj-01', section_ref: '§1', name: 'Datacentres', level: 'L3_decided', ownerRole: 'lead_architect' } as unknown as MaturitySubject
		];

		const res = executeRetractionCascade({
			targetStatementId: 's-root',
			reason: 'Durcissement crypto',
			statements,
			subjects,
			drafts: {}
		});

		expect(res.demotedStatements.map((s) => s.id).sort()).toEqual(['s-dep-1', 's-dep-2']);
		const byId = new Map(res.updatedSubjects.map((s) => [s.id, s.level]));
		expect(byId.get('subj-14')).toBe('L2_decomposed');
		expect(byId.get('subj-05')).toBe('L2_decomposed');
		expect(byId.get('subj-06')).toBe('L2_decomposed');
		expect(byId.get('subj-01')).toBe('L3_decided');
	});
});
