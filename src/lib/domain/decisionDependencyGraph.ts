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
	isSubjectNode?: boolean;
}

export interface DecisionDependencyEdge {
	fromId: string;
	toId: string;
	linkIndex: number;
	isBrokenChain: boolean;
	edgeKind?: 'statement' | 'subject' | 'shared_requirement';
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

function extractRequirementRefs(subj: MaturitySubject): string[] {
	const raw =
		subj.requirement_ids ??
		(subj as any).requirementRefs ??
		(subj as any).requirement_refs ??
		(subj as any).coveredRequirementIds ??
		[];
	if (!Array.isArray(raw)) return [];
	return raw.map((r) => String(r).trim()).filter(Boolean);
}

/**
 * Construit le modèle complet du graphe des dépendances entre décisions ET entre sujets :
 * 1. Liens fins entre énoncés (`Statement.basedOn` / `revisability.antecedents`)
 * 2. Liens structurels inter-sujets (`depends_on_subject_ids`)
 * 3. Liens d'exigences partagées (`requirementRefs` communes)
 * Toute chaîne issue d'une décision réfutée passe automatiquement en rouge.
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

	// 1. Calculer les nœuds réfutés et leurs descendants directs/transitifs (niveau Statement)
	const retractedIds = new Set<string>();
	for (const stmt of statements) {
		if (stmt.status === 'retracted') {
			retractedIds.add(stmt.id);
		}
	}

	const impactedChainIds = new Set<string>(retractedIds);
	for (const rId of retractedIds) {
		for (const dId of findTransitiveDependents(rId, dependentsOf)) {
			impactedChainIds.add(dId);
		}
	}

	// Sujets touchés par une rétractation (soit directement, soit par cascade d'énoncés)
	const retractedSubjectIds = new Set<string>();
	for (const stmt of statements) {
		const sid = stmt.subjectId || stmt.section || '';
		if (impactedChainIds.has(stmt.id) && sid) {
			retractedSubjectIds.add(sid);
		}
	}

	// 2. Calculer les arêtes inter-sujets (depends_on_subject_ids + exigences partagées)
	const subjectPairs: Array<{ fromSubj: string; toSubj: string; kind: 'subject' | 'shared_requirement' }> = [];
	const seenPairKey = new Set<string>();

	for (const subj of subjects) {
		for (const depId of subj.depends_on_subject_ids || []) {
			if (!subjectMap.has(depId) || depId === subj.id) continue;
			const key = `${depId}->${subj.id}`;
			if (!seenPairKey.has(key)) {
				seenPairKey.add(key);
				subjectPairs.push({ fromSubj: depId, toSubj: subj.id, kind: 'subject' });
			}
		}
		for (const childId of subj.dependent_subject_ids || []) {
			if (!subjectMap.has(childId) || childId === subj.id) continue;
			const key = `${subj.id}->${childId}`;
			if (!seenPairKey.has(key)) {
				seenPairKey.add(key);
				subjectPairs.push({ fromSubj: subj.id, toSubj: childId, kind: 'subject' });
			}
		}
		if (subj.parent_subject_id && subjectMap.has(subj.parent_subject_id) && subj.parent_subject_id !== subj.id) {
			const key = `${subj.parent_subject_id}->${subj.id}`;
			if (!seenPairKey.has(key)) {
				seenPairKey.add(key);
				subjectPairs.push({ fromSubj: subj.parent_subject_id, toSubj: subj.id, kind: 'subject' });
			}
		}
	}

	// Exigences partagées entre sujets
	const subjectsByReq = new Map<string, string[]>();
	for (const subj of subjects) {
		for (const req of extractRequirementRefs(subj)) {
			const arr = subjectsByReq.get(req) || [];
			if (!arr.includes(subj.id)) arr.push(subj.id);
			subjectsByReq.set(req, arr);
		}
	}
	for (const [, subjIds] of subjectsByReq.entries()) {
		if (subjIds.length < 2) continue;
		const anchor = subjIds[0];
		for (let i = 1; i < subjIds.length; i++) {
			const target = subjIds[i];
			const fwdKey = `${anchor}->${target}`;
			const revKey = `${target}->${anchor}`;
			if (!seenPairKey.has(fwdKey) && !seenPairKey.has(revKey)) {
				seenPairKey.add(fwdKey);
				subjectPairs.push({ fromSubj: anchor, toSubj: target, kind: 'shared_requirement' });
			}
		}
	}

	// Propager l'état impacté aux sujets aval via depends_on_subject_ids
	let changed = true;
	while (changed) {
		changed = false;
		for (const pair of subjectPairs) {
			if (pair.kind === 'subject' && retractedSubjectIds.has(pair.fromSubj) && !retractedSubjectIds.has(pair.toSubj)) {
				retractedSubjectIds.add(pair.toSubj);
				changed = true;
			}
		}
	}

	// 3. Filtrage optionnel sur un sujet + son voisinage causal transitif (énoncés + sujets reliés)
	let visibleStatements = statements;
	const visibleSubjects = new Set<string>();
	if (options?.filterSubjectId) {
		const seedIds = new Set(
			statements.filter((s) => s.subjectId === options.filterSubjectId).map((s) => s.id)
		);
		const relatedIds = new Set<string>(seedIds);
		for (const id of seedIds) {
			for (const dep of findTransitiveDependents(id, dependentsOf)) relatedIds.add(dep);
			for (const ante of antecedentsOf.get(id) || []) relatedIds.add(ante);
		}
		visibleStatements = statements.filter((s) => relatedIds.has(s.id));
		for (const s of visibleStatements) {
			const sid = s.subjectId || s.section || '';
			if (sid) visibleSubjects.add(sid);
		}

		// Propagation transitive sur les dépendances structurelles inter-sujets (amont + aval)
		const subjUpstream = new Map<string, string[]>();
		const subjDownstream = new Map<string, string[]>();
		for (const pair of subjectPairs) {
			if (pair.kind !== 'subject') continue;
			const up = subjUpstream.get(pair.toSubj) || [];
			up.push(pair.fromSubj);
			subjUpstream.set(pair.toSubj, up);
			const down = subjDownstream.get(pair.fromSubj) || [];
			down.push(pair.toSubj);
			subjDownstream.set(pair.fromSubj, down);
		}
		const walkSubjects = (adj: Map<string, string[]>, startId: string) => {
			const queue = [startId];
			while (queue.length > 0) {
				const cur = queue.shift()!;
				visibleSubjects.add(cur);
				for (const nxt of adj.get(cur) || []) {
					if (!visibleSubjects.has(nxt)) {
						visibleSubjects.add(nxt);
						queue.push(nxt);
					}
				}
			}
		};
		walkSubjects(subjUpstream, options.filterSubjectId);
		walkSubjects(subjDownstream, options.filterSubjectId);
		// Inclure aussi les sujets partageant une exigence directe avec le sujet filtré
		for (const pair of subjectPairs) {
			if (
				pair.kind === 'shared_requirement' &&
				(pair.fromSubj === options.filterSubjectId || pair.toSubj === options.filterSubjectId)
			) {
				visibleSubjects.add(pair.fromSubj);
				visibleSubjects.add(pair.toSubj);
			}
		}
		// Inclure les énoncés des sujets visibles découverts par la chaîne inter-sujets
		if (visibleSubjects.size > 0) {
			const expandedStmtIds = new Set(visibleStatements.map((s) => s.id));
			for (const s of statements) {
				const sid = s.subjectId || s.section || '';
				if (sid && visibleSubjects.has(sid) && !expandedStmtIds.has(s.id)) {
					expandedStmtIds.add(s.id);
					visibleStatements.push(s);
				}
			}
		}
	} else {
		for (const s of statements) {
			const sid = s.subjectId || s.section || '';
			if (sid) visibleSubjects.add(sid);
		}
		for (const pair of subjectPairs) {
			visibleSubjects.add(pair.fromSubj);
			visibleSubjects.add(pair.toSubj);
		}
	}

	// 4. Construire les nœuds (Statement + ancres Sujet pour les sujets connectés sans énoncé)
	const nodeById = new Map<string, DecisionDependencyNode>();
	const representativeBySubject = new Map<string, string>();
	const nodes: DecisionDependencyNode[] = visibleStatements.map((stmt, idx) => {
		const stmtSubjectId = stmt.subjectId || stmt.section || '';
		const subj = subjectMap.get(stmtSubjectId);
		const subjectLabel = subj
			? `${subj.section_ref ? `${subj.section_ref} · ` : ''}${subj.name}`
			: stmt.section || stmtSubjectId;
		const isRetracted = stmt.status === 'retracted';
		const isInRetractedChain = impactedChainIds.has(stmt.id);

		const node: DecisionDependencyNode = {
			id: stmt.id,
			mermaidId: `n_${idx}`,
			label: stmt.triplet.subject || stmt.id,
			predicate: stmt.triplet.predicate || '',
			value: String(stmt.triplet.value ?? ''),
			subjectId: stmtSubjectId,
			subjectLabel,
			status: stmt.status,
			isRetracted,
			isInRetractedChain,
			antecedentCount: (antecedentsOf.get(stmt.id) || new Set()).size,
			dependentCount: (dependentsOf.get(stmt.id) || new Set()).size
		};
		nodeById.set(stmt.id, node);
		if (stmtSubjectId && !representativeBySubject.has(stmtSubjectId)) {
			representativeBySubject.set(stmtSubjectId, stmt.id);
		}
		return node;
	});

	let subjNodeIdx = 0;
	for (const subjId of visibleSubjects) {
		if (representativeBySubject.has(subjId)) continue;
		const subj = subjectMap.get(subjId);
		if (!subj) continue;
		const nodeId = `subj:${subj.id}`;
		const subjectLabel = `${subj.section_ref ? `${subj.section_ref} · ` : ''}${subj.name}`;
		const isImpacted = retractedSubjectIds.has(subj.id);
		const upstreamCount = subjectPairs.filter((p) => p.kind === 'subject' && p.toSubj === subj.id).length;
		const downstreamCount = subjectPairs.filter((p) => p.kind === 'subject' && p.fromSubj === subj.id).length;
		const subjNode: DecisionDependencyNode = {
			id: nodeId,
			mermaidId: `s_${subjNodeIdx++}`,
			label: subj.section_ref ? `${subj.section_ref} · ${subj.name}` : subj.name,
			predicate: 'maturité',
			value: subj.level,
			subjectId: subj.id,
			subjectLabel,
			status: isImpacted ? 'contested' : 'active',
			isRetracted: false,
			isInRetractedChain: isImpacted,
			antecedentCount: upstreamCount,
			dependentCount: downstreamCount,
			isSubjectNode: true
		};
		nodes.push(subjNode);
		nodeById.set(nodeId, subjNode);
		representativeBySubject.set(subj.id, nodeId);
	}

	// 5. Construire les arêtes (niveau Statement + niveau Sujet)
	const edges: DecisionDependencyEdge[] = [];
	const connectedSubjectEdges = new Set<string>();
	let linkIndex = 0;

	for (const node of nodes) {
		if (node.isSubjectNode) continue;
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
				isBrokenChain,
				edgeKind: 'statement'
			});
			connectedSubjectEdges.add(`${anteNode.subjectId}->${node.subjectId}`);
			linkIndex += 1;
		}
	}

	for (const pair of subjectPairs) {
		if (connectedSubjectEdges.has(`${pair.fromSubj}->${pair.toSubj}`)) continue;
		const fromNodeId = representativeBySubject.get(pair.fromSubj);
		const toNodeId = representativeBySubject.get(pair.toSubj);
		if (!fromNodeId || !toNodeId || fromNodeId === toNodeId) continue;
		const fromNode = nodeById.get(fromNodeId);
		const toNode = nodeById.get(toNodeId);
		if (!fromNode || !toNode) continue;

		const isBrokenChain =
			pair.kind === 'subject' && (fromNode.isInRetractedChain || toNode.isInRetractedChain);
		edges.push({
			fromId: fromNodeId,
			toId: toNodeId,
			linkIndex,
			isBrokenChain,
			edgeKind: pair.kind
		});
		linkIndex += 1;
	}

	// 6. Génération Mermaid
	const lines: string[] = ['flowchart LR'];
	lines.push('  classDef activeNode fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#064e3b');
	lines.push('  classDef contestedNode fill:#fef3c7,stroke:#d97706,stroke-width:2px,color:#78350f');
	lines.push('  classDef impactedNode fill:#fee2e2,stroke:#dc2626,stroke-width:2.5px,color:#7f1d1d');
	lines.push('  classDef retractedNode fill:#ffe4e6,stroke:#be123c,stroke-width:3px,color:#881337');

	const bySubject = new Map<string, DecisionDependencyNode[]>();
	for (const n of nodes) {
		const arr = bySubject.get(n.subjectId) || [];
		arr.push(n);
		bySubject.set(n.subjectId, arr);
	}

	const maturityLabel = (level: string): string => {
		switch (level) {
			case 'L0_raw':
				return 'L0 Brut';
			case 'L1_identified':
				return 'L1 Identifié';
			case 'L2_decomposed':
				return 'L2 Décomposé';
			case 'L3_decided':
				return 'L3 Tranché';
			case 'L4_specified':
				return 'L4 Spécifié';
			case 'L5_archived':
				return 'L5 Scellé';
			default:
				return level;
		}
	};

	const formatNodeLine = (n: DecisionDependencyNode): string => {
		const statusTag = n.isRetracted
			? '❌ RÉFUTÉE'
			: n.isInRetractedChain
				? '⚡ IMPACTÉE'
				: n.status === 'contested' || n.status === 'under_review'
					? '⚠ CONTESTÉE'
					: n.isSubjectNode
						? `📌 ${maturityLabel(n.value)}`
						: '✓ ACTIVE';
		const title = sanitizeMermaidLabel(n.label, 38);
		const val = n.isSubjectNode ? '' : sanitizeMermaidLabel(n.value, 34);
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
			if (groupNodes.length > 1) {
				const sgTitle = sanitizeMermaidLabel(groupNodes[0].subjectLabel, 44);
				lines.push(`  subgraph sg_${sgIdx}["${sgTitle}"]`);
				for (const n of groupNodes) {
					lines.push(formatNodeLine(n));
				}
				lines.push('  end');
				sgIdx += 1;
			} else {
				lines.push(formatNodeLine(groupNodes[0]));
			}
		}
	} else {
		for (const n of nodes) {
			lines.push(formatNodeLine(n));
		}
	}

	for (const e of edges) {
		const from = nodeById.get(e.fromId)!;
		const to = nodeById.get(e.toId)!;
		const arrow = e.isBrokenChain
			? '==>|"impact"|'
			: e.edgeKind === 'shared_requirement'
				? '-.->|"exigence commune"|'
				: e.edgeKind === 'subject'
					? '-->|"dépend (sujet)"|'
					: '-->|"dépend"|';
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
