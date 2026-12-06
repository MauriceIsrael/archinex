import type { Statement } from '$lib/types/epistemic';
import type { MaturitySubject } from '$lib/domain/maturityBoard';
import { buildCausalDAG, findTransitiveDependents } from '$lib/domain/retractation';

export interface DecisionDependencyNode {
	id: string;
	mermaidId: string;
	label: string;
	predicate: string;
	value: string;
	subjectId: string;
	subjectLabel: string;
	status: Statement['status'];
	isRetracted: boolean;
	isInRetractedChain: boolean;
	antecedentCount: number;
	dependentCount: number;
}

export interface DecisionDependencyEdge {
	fromId: string;
	toId: string;
	linkIndex: number;
	isBrokenChain: boolean;
}

export interface DecisionDependencyGraphModel {
	nodes: DecisionDependencyNode[];
	edges: DecisionDependencyEdge[];
	retractedCount: number;
	impactedChainCount: number;
	activeCount: number;
	subjectCount: number;
	mermaidCode: string;
}

function sanitizeMermaidLabel(raw: string, maxLen = 46): string {
	const cleaned = raw
		.replace(/[\r\n]+/g, ' ')
		.replace(/["`<>[\]{}()]/g, '')
		.trim();
	if (cleaned.length <= maxLen) return cleaned;
	return `${cleaned.slice(0, maxLen - 1)}…`;
}

/**
 * Construit le modèle complet du graphe des dépendances entre décisions
 * et génère le code Mermaid avec coloration rouge sur toute chaîne issue d'une décision réfutée.
 */
export function buildDecisionDependencyGraph(
	statements: Statement[],
	subjects: MaturitySubject[],
	options?: { filterSubjectId?: string }
): DecisionDependencyGraphModel {
	const subjectMap = new Map<string, MaturitySubject>();
	for (const s of subjects) {
		subjectMap.set(s.id, s);
	}

	const { dependentsOf, antecedentsOf } = buildCausalDAG(statements);

	// 1. Calculer l'ensemble des nœuds réfutés et de tous leurs descendants impactés
	const retractedIds = new Set<string>();
	for (const stmt of statements) {
		if (stmt.status === 'retracted') {
			retractedIds.add(stmt.id);
		}
	}

	const impactedChainIds = new Set<string>(retractedIds);
	for (const rId of retractedIds) {
		const descendants = findTransitiveDependents(rId, dependentsOf);
		for (const dId of descendants) {
			impactedChainIds.add(dId);
		}
	}

	// 2. Filtrage optionnel sur un sujet + son voisinage causal direct/transitif
	let visibleStatements = statements;
	if (options?.filterSubjectId) {
		const seedIds = new Set(
			statements.filter((s) => s.subjectId === options.filterSubjectId).map((s) => s.id)
		);
		const relatedIds = new Set<string>(seedIds);
		for (const id of seedIds) {
			for (const dep of findTransitiveDependents(id, dependentsOf)) {
				relatedIds.add(dep);
			}
			for (const ante of antecedentsOf.get(id) || []) {
				relatedIds.add(ante);
			}
		}
		visibleStatements = statements.filter((s) => relatedIds.has(s.id));
	}

	// 3. Construire les nœuds
	const nodeById = new Map<string, DecisionDependencyNode>();
	const nodes: DecisionDependencyNode[] = visibleStatements.map((stmt, idx) => {
		const subj = subjectMap.get(stmt.subjectId);
		const subjectLabel = subj
			? `${subj.section_ref ? `${subj.section_ref} · ` : ''}${subj.name}`
			: stmt.section || stmt.subjectId;
		const isRetracted = stmt.status === 'retracted';
		const isInRetractedChain = impactedChainIds.has(stmt.id);

		const node: DecisionDependencyNode = {
			id: stmt.id,
			mermaidId: `n_${idx}`,
			label: stmt.triplet.subject || stmt.id,
			predicate: stmt.triplet.predicate || '',
			value: stmt.triplet.value || '',
			subjectId: stmt.subjectId,
			subjectLabel,
			status: stmt.status,
			isRetracted,
			isInRetractedChain,
			antecedentCount: (antecedentsOf.get(stmt.id) || new Set()).size,
			dependentCount: (dependentsOf.get(stmt.id) || new Set()).size
		};
		nodeById.set(stmt.id, node);
		return node;
	});

	// 4. Construire les arêtes (antécédent -> dépendant)
	const edges: DecisionDependencyEdge[] = [];
	let linkIndex = 0;
	for (const node of nodes) {
		const antes = antecedentsOf.get(node.id);
		if (!antes) continue;
		for (const anteId of antes) {
			if (!nodeById.has(anteId)) continue;
			const anteNode = nodeById.get(anteId)!;
			const isBrokenChain = anteNode.isInRetractedChain || node.isInRetractedChain;
			edges.push({
				fromId: anteId,
				toId: node.id,
				linkIndex,
				isBrokenChain
			});
			linkIndex += 1;
		}
	}

	// 5. Génération Mermaid
	const lines: string[] = ['flowchart LR'];
	lines.push('  classDef activeNode fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#064e3b');
	lines.push('  classDef contestedNode fill:#fef3c7,stroke:#d97706,stroke-width:2px,color:#78350f');
	lines.push('  classDef impactedNode fill:#fee2e2,stroke:#dc2626,stroke-width:2.5px,color:#7f1d1d');
	lines.push('  classDef retractedNode fill:#ffe4e6,stroke:#be123c,stroke-width:3px,color:#881337');

	// Regrouper par sujet si plusieurs sujets sont présents
	const bySubject = new Map<string, DecisionDependencyNode[]>();
	for (const n of nodes) {
		const arr = bySubject.get(n.subjectId) || [];
		arr.push(n);
		bySubject.set(n.subjectId, arr);
	}

	const formatNodeLine = (n: DecisionDependencyNode): string => {
		const statusTag = n.isRetracted
			? '❌ RÉFUTÉE'
			: n.isInRetractedChain
				? '⚡ IMPACTÉE'
				: n.status === 'contested' || n.status === 'under_review'
					? '⚠ CONTESTÉE'
					: '✓ ACTIVE';
		const title = sanitizeMermaidLabel(n.label, 38);
		const val = sanitizeMermaidLabel(n.value, 34);
		const body = val ? `${title}<br/>${val}<br/><i>${statusTag}</i>` : `${title}<br/><i>${statusTag}</i>`;
		const cls = n.isRetracted
			? 'retractedNode'
			: n.isInRetractedChain
				? 'impactedNode'
				: n.status === 'contested' || n.status === 'under_review'
					? 'contestedNode'
					: 'activeNode';
		return `    ${n.mermaidId}["${body}"]:::${cls}`;
	};

	if (bySubject.size > 1) {
		let sgIdx = 0;
		for (const [, groupNodes] of bySubject) {
			const sgTitle = sanitizeMermaidLabel(groupNodes[0].subjectLabel, 44);
			lines.push(`  subgraph sg_${sgIdx}["${sgTitle}"]`);
			for (const n of groupNodes) {
				lines.push(formatNodeLine(n));
			}
			lines.push('  end');
			sgIdx += 1;
		}
	} else {
		for (const n of nodes) {
			lines.push(formatNodeLine(n));
		}
	}

	for (const e of edges) {
		const from = nodeById.get(e.fromId)!;
		const to = nodeById.get(e.toId)!;
		const arrow = e.isBrokenChain ? '==>|"impact"|' : '-->|"dépend"|';
		lines.push(`  ${from.mermaidId} ${arrow} ${to.mermaidId}`);
	}

	for (const e of edges) {
		if (e.isBrokenChain) {
			lines.push(`  linkStyle ${e.linkIndex} stroke:#dc2626,stroke-width:3px,color:#dc2626`);
		} else {
			lines.push(`  linkStyle ${e.linkIndex} stroke:#64748b,stroke-width:1.5px`);
		}
	}

	return {
		nodes,
		edges,
		retractedCount: nodes.filter((n) => n.isRetracted).length,
		impactedChainCount: nodes.filter((n) => !n.isRetracted && n.isInRetractedChain).length,
		activeCount: nodes.filter((n) => !n.isInRetractedChain && n.status === 'active').length,
		subjectCount: bySubject.size,
		mermaidCode: nodes.length > 0 ? lines.join('\n') : ''
	};
}
