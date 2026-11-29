import { describe, it, expect } from 'vitest';
import {
	buildHydratedLLMOpsDrafts,
	mergeLLMOpsBoardSubjects,
	mergeLLMOpsStatements
} from '../../src/lib/stores/deliberation/llmopsSyncHelpers';
import { buildProjectionContext } from '../../src/lib/stores/deliberation/projectionHelpers';
import type { MaturitySubject } from '../../src/lib/domain/maturityBoard';
import type { LLMOpsSyncPayload } from '../../src/lib/types/llmops';

describe('deliberation store extracted helpers', () => {
	it('mergeLLMOpsBoardSubjects updates existing subjects and appends new ones', () => {
		const current: MaturitySubject[] = [
			{
				id: 'sub-1',
				name: 'Old Name',
				section_ref: '§4.1',
				level: 'L1_framed',
				blocking_count: 0,
				unlocks_count: 1,
				waiting_for_role: 'lead_architect',
				relative_effort: 'M',
				last_transition_date: '2026-01-01T00:00:00Z',
				stall_days: 0,
				is_stalled: false,
				dependent_subject_ids: []
			}
		];
		const merged = mergeLLMOpsBoardSubjects(current, [
			{
				subject: 'sub-1',
				name: 'Updated Name',
				level: 'L2_decomposed',
				is_stalled: true,
				days_at_level: 5,
				dependent_sections: ['4.1']
			},
			{
				subject: 'sub-2',
				name: 'New Subject',
				level: 'L1_framed',
				is_stalled: false,
				days_at_level: 1,
				dependent_sections: ['5.2'],
				assigned_role: 'security_architect'
			}
		] as LLMOpsSyncPayload['board']);

		expect(merged).toHaveLength(2);
		expect(merged[0].name).toBe('Updated Name');
		expect(merged[0].level).toBe('L2_decomposed');
		expect(merged[0].is_stalled).toBe(true);
		expect(merged[1].id).toBe('sub-2');
		expect(merged[1].section_ref).toBe('§5.2');
	});

	it('mergeLLMOpsStatements deduplicates by id and maps retracted status to superseded', () => {
		const merged = mergeLLMOpsStatements(
			[
				{
					id: 'ST-1',
					section: '§4.1',
					triplet: { subject: 'sub-1', predicate: 'uses', value: 'TLS' },
					justification: { basedOn: [] },
					authority: { author: 'a', role: 'lead_architect', productionMode: 'human-authored' },
					maturity: { subjectLevel: 'L2_decomposed', confidence: 'verified' },
					revisability: { antecedents: [] },
					status: 'active',
					createdAt: '2026-01-01T00:00:00Z',
					updatedAt: '2026-01-01T00:00:00Z'
				}
			],
			[
				{
					id: 'ST-1',
					section: '4.1',
					subject: 'sub-1',
					predicate: 'uses',
					value: 'TLS',
					author: 'a',
					status: 'active'
				},
				{
					id: 'ST-2',
					section: '4.2',
					subject: 'sub-1',
					predicate: 'requires',
					value: 'HSM',
					author: 'b',
					status: 'retracted'
				}
			] as LLMOpsSyncPayload['statements']
		);

		expect(merged).toHaveLength(2);
		expect(merged[1].id).toBe('ST-2');
		expect(merged[1].section).toBe('§4.2');
		expect(merged[1].status).toBe('superseded');
	});

	it('buildHydratedLLMOpsDrafts populates missing drafts without overwriting non-empty ones', () => {
		const payload = {
			engagement: 'eng-1',
			source: 'live',
			syncedAt: '2026-01-01T00:00:00Z',
			health: { reachable: true },
			board: [
				{
					subject: 'sub-1',
					name: 'Subject 1',
					level: 'L2_decomposed',
					dependent_sections: ['4.1'],
					open_question_ref: 'Q-1'
				}
			],
			statements: [{ id: 'ST-1', subject: 'sub-1', predicate: 'uses', value: 'mTLS' }],
			conflicts: [{ id: 'C-1', detail: 'sub-1 conflict', status: 'open' }]
		} as unknown as LLMOpsSyncPayload;

		const drafts = buildHydratedLLMOpsDrafts({}, payload);
		expect(drafts['sub-1'].retenu).toEqual(['uses : mTLS']);
		expect(drafts['sub-1'].conflit).toHaveLength(1);
		expect(drafts['sub-1'].manque).toHaveLength(1);
	});

	it('buildProjectionContext prefers EDP clause requirements over base requirement ids', () => {
		const ctx = buildProjectionContext({
			subjectId: 'sub-1',
			activeEngagementId: 'eng-1',
			subject: {
				id: 'sub-1',
				name: 'Sub 1',
				section_ref: '§4.1',
				level: 'L2_decomposed',
				blocking_count: 0,
				unlocks_count: 0,
				waiting_for_role: 'lead_architect',
				relative_effort: 'S',
				last_transition_date: '2026-01-01',
				stall_days: 0,
				is_stalled: false,
				dependent_subject_ids: [],
				requirement_ids: ['req:REQ-1']
			},
			edpContext: {
				decisionSlots: [],
				ontologyAxes: [],
				clauses: [{ matchedRequirementId: 'REQ-1', text: 'Clause 1', status: 'covered' }],
				catalogComponents: []
			},
			detailedSpecText: 'Spec text'
		});
		expect(ctx.projectId).toBe('eng-1');
		expect(ctx.requirements).toHaveLength(1);
		expect(ctx.requirements?.[0]?.title).toBe('Clause 1');
		expect(ctx.detailedSpecText).toBe('Spec text');
	});
});
