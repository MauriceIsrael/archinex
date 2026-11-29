import type { ArchitectRole, MaturityLevel, Statement } from '$lib/types/epistemic';
import type { TelegraphicDraft } from '$lib/domain/telegraphic';
import type { MaturitySubject } from '$lib/domain/maturityBoard';
import type { LLMOpsSyncPayload } from '$lib/types/llmops';

/**
 * Pure merge helper for LLMOps board items into the local maturity board.
 */
export function mergeLLMOpsBoardSubjects(
	currentSubjects: MaturitySubject[],
	board: LLMOpsSyncPayload['board']
): MaturitySubject[] {
	if (!board || board.length === 0) return currentSubjects;
	const updatedSubjects = [...currentSubjects];

	for (const item of board) {
		const existingIndex = updatedSubjects.findIndex((s) => s.id === item.subject);
		const sectionRef = item.dependent_sections?.[0] ? `§${item.dependent_sections[0]}` : '§4.x';
		const role: ArchitectRole = (item.assigned_role as ArchitectRole) || 'lead_architect';

		if (existingIndex >= 0) {
			updatedSubjects[existingIndex] = {
				...updatedSubjects[existingIndex],
				name: item.name,
				level: item.level as MaturityLevel,
				is_stalled: item.is_stalled,
				stall_days: item.days_at_level
			};
		} else {
			updatedSubjects.push({
				id: item.subject,
				name: item.name,
				section_ref: sectionRef,
				level: item.level as MaturityLevel,
				blocking_count: 0,
				unlocks_count: 1,
				waiting_for_role: role,
				relative_effort: 'M',
				last_transition_date: item.updated_at || new Date().toISOString(),
				stall_days: item.days_at_level,
				is_stalled: item.is_stalled,
				dependent_subject_ids: []
			});
		}
	}
	return updatedSubjects;
}

/**
 * Pure merge helper for LLMOps statements into the local statement list (deduplicated by id).
 */
export function mergeLLMOpsStatements(
	currentStatements: Statement[],
	remoteStatements: LLMOpsSyncPayload['statements']
): Statement[] {
	if (!remoteStatements || remoteStatements.length === 0) return currentStatements;
	const existingStatementIds = new Set(currentStatements.map((s) => s.id));
	const newStatements: Statement[] = [];

	for (const s of remoteStatements) {
		if (!existingStatementIds.has(s.id)) {
			newStatements.push({
				id: s.id,
				section: s.section.startsWith('§') ? s.section : `§${s.section}`,
				triplet: {
					subject: s.subject,
					predicate: s.predicate,
					value: s.value
				},
				justification: {
					basedOn: s.based_on || []
				},
				authority: {
					author: s.author,
					role: (s.role as ArchitectRole) || 'infra_expert_architect',
					productionMode: 'human-authored'
				},
				maturity: {
					subjectLevel: 'L2_decomposed',
					confidence: s.confidence as any
				},
				revisability: {
					antecedents: s.based_on || []
				},
				status:
					s.status === 'retracted'
						? 'superseded'
						: (s.status as 'active' | 'under_review' | 'contested') || 'active',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			});
		}
	}
	return newStatements.length > 0 ? [...currentStatements, ...newStatements] : currentStatements;
}

/**
 * Pure helper hydrating missing/empty telegraphic drafts from an LLMOps sync payload.
 */
export function buildHydratedLLMOpsDrafts(
	currentDrafts: Record<string, TelegraphicDraft>,
	payload: LLMOpsSyncPayload
): Record<string, TelegraphicDraft> {
	const nextDrafts = { ...currentDrafts };
	for (const bItem of payload.board || []) {
		const stmts = (payload.statements || []).filter((s) => s.subject === bItem.subject);
		const subConflicts = (payload.conflicts || []).filter((c) => c.detail.includes(bItem.subject));

		if (!nextDrafts[bItem.subject] || nextDrafts[bItem.subject].retenu.length === 0) {
			nextDrafts[bItem.subject] = {
				section_id: bItem.dependent_sections?.[0] ? `§${bItem.dependent_sections[0]}` : '§4.x',
				subject: bItem.name,
				maturity: bItem.level as MaturityLevel,
				is_provisional: bItem.level !== 'L4_specified',
				retenu: stmts.map((s) => `${s.predicate} : ${s.value}`),
				suppose: [],
				conflit: subConflicts.map((c) => ({
					text: c.detail,
					opposing_reference: c.id,
					requires_arbitration: c.status === 'open'
				})),
				manque: bItem.open_question_ref
					? [
							{
								id: bItem.open_question_ref,
								question: `Question bloquante ${bItem.open_question_ref}`,
								assigned_role: (bItem.assigned_role as ArchitectRole) || 'lead_architect'
							}
						]
					: []
			};
		}
	}
	return nextDrafts;
}
