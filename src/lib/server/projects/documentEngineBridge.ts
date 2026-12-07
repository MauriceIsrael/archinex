import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import type { ProjectHldDossier } from './hldFragmentDb';
import type { HldFragment } from '$lib/domain/hldFragment';
import type { LogicalComponent } from '$lib/domain/edp/componentCatalog';
import { TOGAF_REFERENCE_BUILDING_BLOCKS } from '$lib/domain/edp/togafTaxonomy';
import type {
	ArchitectureLockManifest,
	ProjectDecisionSlotEntry
} from '$lib/server/edp/decisionSlotRegistry';
import { renderDecisionRadar } from '$lib/domain/editorialSvg/decisionRadar';
import {
	renderDecisionHeatmap,
	type DecisionHeatmapCriterion,
	type DecisionHeatmapOption
} from '$lib/domain/editorialSvg/decisionCardCharts';
import {
	renderRequirementTraceability,
	type TraceabilityRowInput
} from '$lib/domain/editorialSvg/requirementTraceability';
import { renderCoverageUnitGrid } from '$lib/domain/editorialSvg/coverageUnitGrid';
import {
	renderDeploymentSequenceSvg,
	type SequenceStepSpec
} from '$lib/domain/editorialSvg/deploymentSequenceSvg';
import { renderTraceableBlockTree } from '$lib/domain/editorialSvg/traceableBlockTree';
import type { ProjectionBlock, ProjectionBlockGraph, ProjectionBlockItem } from '$lib/domain/projectionBlocks';
import {
	renderMermaidBatchInHeadlessChromium,
	type MermaidRenderItem
} from './mermaidServerRenderer';

export interface DocumentEngineTransverseEnrichment {
	components?: LogicalComponent[];
	ratifiedSlots?: ProjectDecisionSlotEntry[];
	architectureLock?: ArchitectureLockManifest | null;
}

export interface DocumentEngineContext {
	author: string;
	date: string;
	project: {
		name: string;
		version: string;
	};
}

export interface DocumentEnginePayload {
	projectedGraph: {
		items: Array<{
			id: string;
			kind: string;
			layer: 'context' | 'application' | 'component' | 'infrastructure' | 'iaas';
			attributes: Record<string, unknown>;
		}>;
		relations: Array<{
			id: string;
			kind: string;
			sourceId: string;
			targetId: string;
			provenance: 'fact' | 'presumption';
		}>;
		views?: Array<{
			id: string;
			name: string;
			itemIds: string[];
		}>;
		scenarios?: Array<{
			id: string;
			name: string;
			description?: string;
			steps: Array<{
				id: string;
				relationRef: string;
				label?: string;
			}>;
		}>;
	};
	blueprint: {
		version: string;
		documentType: string;
		expectedContext: Record<string, string>;
		sections: Array<{
			id: string;
			title: string;
			blocks: Array<Record<string, unknown>>;
		}>;
	};
	generationContext: DocumentEngineContext;
	authoredFigures?: Record<string, DocumentEngineAuthoredFigure>;
}

export interface DocumentEngineAuthoredFigure {
	engine: 'mermaid';
	text: string;
	svg: string;
	svgChecksum: string;
	engineVersion: string;
	renderProfile: { fontProfile: 'inter-fontsource-5.3.0' };
	caption: string;
	altText: string;
	anchoredOn: string[];
	lastAnchorHashSeen: string;
}

function toAuthoredFigureId(
	prefix: string,
	kind: 'radar' | 'heatmap' | 'trace' | 'grid' | 'seq' | 'arch' | 'mmd-arch' | 'mmd-seq'
): string {
	const raw = `fig-${kind}-${prefix}`
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, '-')
		.replace(/-+/g, '-')
		.replace(/^-|-$/g, '');
	if (raw.length <= 63) return raw;
	const hash = createHash('sha256').update(raw).digest('hex').slice(0, 6);
	return `${raw.slice(0, 56).replace(/-+$/, '')}-${hash}`;
}

function toInertAuthoredFigure(
	svg: string,
	caption: string,
	altText: string,
	text: string
): DocumentEngineAuthoredFigure {
	const inertSvg = svg.replace(/font-family="[^"]*"/g, 'font-family="Inter"');
	const digest = createHash('sha256').update(inertSvg, 'utf-8').digest('hex');
	return {
		engine: 'mermaid',
		text: text || caption,
		svg: inertSvg,
		svgChecksum: `sha256:${digest}`,
		engineVersion: 'mermaid@11.0.0',
		renderProfile: { fontProfile: 'inter-fontsource-5.3.0' },
		caption,
		altText,
		anchoredOn: [],
		lastAnchorHashSeen: 'inline'
	};
}

function buildArchitectureTreeFromMermaid(
	frag: HldFragment,
	parsedGraph: {
		items: Array<{ id: string; kind: string; layer: string; attributes: Record<string, unknown> }>;
		relations: Array<{ id: string; kind: string; sourceId: string; targetId: string }>;
	}
): ProjectionBlockGraph | null {
	const items = parsedGraph.items.filter((it) => it.kind !== 'ArchitectureZone');
	if (items.length === 0) return null;

	const groupMap = new Map<
		string,
		{ label: string; components: string[]; items: ProjectionBlockItem[]; reqRefs: string[] }
	>();
	const reqRefs = frag.requirements.items.map((r) => r.clauseRef);

	items.forEach((it, idx) => {
		const name = String(it.attributes?.name || it.id).trim();
		const zone = String(it.attributes?.zone || '').trim();
		const layerLabel =
			zone ||
			(it.layer === 'context'
				? 'Systèmes Externes & Tiers'
				: it.layer === 'infrastructure' || it.layer === 'iaas'
					? 'Infrastructure & Réseau'
					: it.layer === 'component'
						? 'Composants Techniques'
						: 'Architecture Fonctionnelle & Applicative');
		const axisId = `zone-${layerLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`;
		let grp = groupMap.get(axisId);
		if (!grp) {
			grp = { label: layerLabel, components: [], items: [], reqRefs: reqRefs.slice(0, 4) };
			groupMap.set(axisId, grp);
		}
		grp.components.push(name);
		grp.items.push({
			index: idx,
			componentName: name,
			badge: {
				tag: frag.status === 'decided' ? 'Designed' : 'Proposed',
				label: String(it.attributes?.kind || it.layer || 'Composant'),
				tone: frag.status === 'decided' ? 'emerald' : 'amber'
			} as unknown as ProjectionBlockItem['badge'],
			statement: {
				id: it.id,
				triplet: {
					subject: name,
					predicate: name,
					value: zone || it.layer
				}
			} as unknown as ProjectionBlockItem['statement']
		});
	});

	const blocks: ProjectionBlock[] = Array.from(groupMap.entries()).map(([axisId, g], idx) => ({
		axisId,
		safeId: `blk_${idx + 1}`,
		label: g.label,
		components: g.components,
		items: g.items,
		requirementRefs: g.reqRefs,
		settledCount: frag.status === 'decided' ? g.items.length : 0,
		unsettledCount: frag.status === 'decided' ? 0 : g.items.length
	}));

	return {
		blocks,
		requirements: frag.requirements.items.map((r, i) => ({
			clauseRef: r.clauseRef,
			safeId: `req_${i + 1}`,
			title: r.title,
			targetAxisId: blocks[0]?.axisId ?? null
		})),
		statementAxis: new Map()
	};
}

function buildEditorialFiguresForFragment(
	frag: HldFragment,
	prefix: string,
	sequenceTableRows?: string[][],
	parsedArchGraph?: {
		items: Array<{ id: string; kind: string; layer: string; attributes: Record<string, unknown> }>;
		relations: Array<{ id: string; kind: string; sourceId: string; targetId: string }>;
	},
	preRenderedMermaidSvgs?: ReadonlyMap<string, string>
): {
	figures: Record<string, DocumentEngineAuthoredFigure>;
	figureIds: {
		radar?: string;
		heatmap?: string;
		traceability?: string;
		coverageGrid?: string;
		sequence?: string;
		architecture?: string;
		mermaidArchitecture?: string;
		mermaidSequence?: string;
	};
} {
	const figures: Record<string, DocumentEngineAuthoredFigure> = {};
	const figureIds: {
		radar?: string;
		heatmap?: string;
		traceability?: string;
		coverageGrid?: string;
		sequence?: string;
		architecture?: string;
		mermaidArchitecture?: string;
		mermaidSequence?: string;
	} = {};

	// 1. Radar + Matrice thermique multi-critères (non vides)
	if (frag.options.length >= 1) {
		const driverWeights = new Map(frag.drivers.map((d) => [d.name.toLowerCase(), d.weight]));
		const criteriaNames = new Set<string>();
		for (const opt of frag.options) {
			for (const sc of opt.scores) {
				if (sc.criterion?.trim()) criteriaNames.add(sc.criterion.trim());
			}
		}
		if (criteriaNames.size >= 1) {
			const criteria: DecisionHeatmapCriterion[] = Array.from(criteriaNames).map((name, idx) => ({
				id: `crit-${idx + 1}`,
				name,
				weight: driverWeights.get(name.toLowerCase()) ?? 3
			}));
			const options: DecisionHeatmapOption[] = frag.options.map((opt) => {
				const scoreMap: Record<string, number> = {};
				for (const crit of criteria) {
					const found = opt.scores.find((s) => s.criterion.trim() === crit.name);
					scoreMap[crit.id] = found ? found.score : 0;
				}
				return {
					id: opt.id,
					title: opt.title,
					retained: opt.status === 'retained',
					scores: scoreMap
				};
			});

			const heatmapRendered = renderDecisionHeatmap({
				subjectId: frag.subjectId,
				subjectName: frag.title,
				criteria,
				options,
				...(frag.decision?.retained ? { calloutText: `Option retenue : ${frag.decision.retained}` } : {}),
				dials: { skin: 'light', fontSource: 'system' }
			});
			const heatmapId = toAuthoredFigureId(prefix, 'heatmap');
			figures[heatmapId] = toInertAuthoredFigure(
				heatmapRendered.svg,
				`Matrice thermique d'évaluation — ${frag.title}`,
				`Scores pondérés de ${options.length} option(s) sur ${criteria.length} critère(s) pour ${frag.title}`,
				`editorial-heatmap:${frag.subjectId}`
			);
			figureIds.heatmap = heatmapId;

			if (criteriaNames.size >= 3) {
				const rendered = renderDecisionRadar({
					subjectId: frag.subjectId,
					subjectName: frag.title,
					criteria,
					options,
					dials: { skin: 'light', fontSource: 'system' }
				});
				const figId = toAuthoredFigureId(prefix, 'radar');
				figures[figId] = toInertAuthoredFigure(
					rendered.svg,
					`Radar d'arbitrage multicritère — ${frag.title}`,
					`Comparaison visuelle des options sur ${criteria.length} critères pondérés pour ${frag.title}`,
					`editorial-radar:${frag.subjectId}`
				);
				figureIds.radar = figId;
			}
		}
	}

	// 2. Traçabilité des exigences + Grille de couverture exécutive (non vides)
	if (frag.requirements.items.length > 0) {
		const rows: TraceabilityRowInput[] = frag.requirements.items.map((req) => ({
			requirementId: req.id,
			sourceRef: req.clauseRef,
			sourceLabel: req.clauseRef,
			requirementTitle: req.title,
			designElementId: frag.decision?.retained ? frag.subjectId : null,
			designElementLabel: frag.decision?.retained ?? null,
			verificationId: frag.status === 'decided' ? 'hld' : null,
			verificationLabel: frag.status === 'decided' ? 'Arbitrage HLD' : null
		}));
		const rendered = renderRequirementTraceability({
			subjectId: frag.subjectId,
			subjectName: frag.title,
			rows,
			dials: { skin: 'light', fontSource: 'system' }
		});
		const figId = toAuthoredFigureId(prefix, 'trace');
		figures[figId] = toInertAuthoredFigure(
			rendered.svg,
			`Matrice de traçabilité des exigences — ${frag.title}`,
			`Chaîne de traçabilité des ${rows.length} exigences rattachées à ${frag.title}`,
			`editorial-traceability:${frag.subjectId}`
		);
		figureIds.traceability = figId;

		if (rows.length >= 4) {
			const gridRendered = renderCoverageUnitGrid({
				subjectId: frag.subjectId,
				subjectName: frag.title,
				rows,
				dials: { skin: 'light', fontSource: 'system' }
			});
			const gridId = toAuthoredFigureId(prefix, 'grid');
			figures[gridId] = toInertAuthoredFigure(
				gridRendered.svg,
				`Grille de couverture des exigences — ${frag.title}`,
				`Vue exécutive 1 tuile = 1 exigence (${rows.length} exigences) pour ${frag.title}`,
				`editorial-unit-grid:${frag.subjectId}`
			);
			figureIds.coverageGrid = gridId;
		}
	}

	// 3. Architecture fonctionnelle & composants (Traceable Block Tree) — remplace les « grosses boîtes » elkjs
	if (parsedArchGraph) {
		const archBlockGraph = buildArchitectureTreeFromMermaid(frag, parsedArchGraph);
		if (archBlockGraph && archBlockGraph.blocks.length > 0) {
			const archRendered = renderTraceableBlockTree({
				subjectId: frag.subjectId,
				subjectName: frag.title,
				retainedOptionTitle: frag.decision?.retained ?? undefined,
				graph: archBlockGraph,
				dials: { skin: 'light', fontSource: 'system', detail: 'faithful', audience: 'executive' }
			});
			const archId = toAuthoredFigureId(prefix, 'arch');
			figures[archId] = toInertAuthoredFigure(
				archRendered.svg,
				`Architecture fonctionnelle & composants — ${frag.title}`,
				`Décomposition en zones fonctionnelles et composants logiques pour ${frag.title}`,
				frag.targetArchitectureMermaid || `editorial-arch:${frag.subjectId}`
			);
			figureIds.architecture = archId;
		}
	}

	// 4. Séquence de déploiement éditoriale (uniquement si >= 1 étape extraite)
	if (frag.deploymentSequenceMermaid && sequenceTableRows && sequenceTableRows.length > 0) {
		const actorSet: string[] = [];
		for (const row of sequenceTableRows) {
			const from = row[2];
			const to = row[3];
			if (from && !actorSet.includes(from)) actorSet.push(from);
			if (to && !actorSet.includes(to)) actorSet.push(to);
		}
		const actors = actorSet.slice(0, 5);
		const actorIdx = new Map(actors.map((a, i) => [a, i]));
		const steps: SequenceStepSpec[] = [];
		for (let i = 0; i < sequenceTableRows.length; i++) {
			const row = sequenceTableRows[i];
			const fromIdx = actorIdx.get(row[2]);
			const toIdx = actorIdx.get(row[3]);
			if (fromIdx === undefined || toIdx === undefined) continue;
			steps.push({
				id: `seq-step-${i + 1}`,
				fromActorIndex: fromIdx,
				toActorIndex: toIdx,
				label: row[4] || `Étape ${row[0]}`
			});
		}
		if (actors.length >= 2 && steps.length >= 1) {
			const rendered = renderDeploymentSequenceSvg({
				subjectId: frag.subjectId,
				subjectName: frag.title,
				actors,
				steps,
				dials: { skin: 'light', fontSource: 'system' }
			});
			const figId = toAuthoredFigureId(prefix, 'seq');
			figures[figId] = toInertAuthoredFigure(
				rendered.svg,
				`Séquence de déploiement & homologation — ${frag.title}`,
				`Diagramme de séquence éditorial des ${steps.length} échanges pour ${frag.title}`,
				frag.deploymentSequenceMermaid
			);
			figureIds.sequence = figId;
		}
	}

	const mmdArchSvg = preRenderedMermaidSvgs?.get(`mermaid-arch:${frag.subjectId}`);
	if (mmdArchSvg && frag.targetArchitectureMermaid) {
		const mmdArchId = toAuthoredFigureId(prefix, 'mmd-arch');
		figures[mmdArchId] = toInertAuthoredFigure(
			mmdArchSvg,
			`Architecture Cible Spécifiée (Mermaid) — ${frag.title}`,
			`Diagramme d'architecture cible Mermaid pour ${frag.title}`,
			frag.targetArchitectureMermaid
		);
		figureIds.mermaidArchitecture = mmdArchId;
	}

	const mmdSeqSvg = preRenderedMermaidSvgs?.get(`mermaid-seq:${frag.subjectId}`);
	if (mmdSeqSvg && frag.deploymentSequenceMermaid) {
		const mmdSeqId = toAuthoredFigureId(prefix, 'mmd-seq');
		figures[mmdSeqId] = toInertAuthoredFigure(
			mmdSeqSvg,
			`Diagramme de séquence Mermaid — ${frag.title}`,
			`Diagramme de séquence de déploiement Mermaid pour ${frag.title}`,
			frag.deploymentSequenceMermaid
		);
		figureIds.mermaidSequence = mmdSeqId;
	}

	return { figures, figureIds };
}

export class DocumentEngineUnavailableError extends Error {
	constructor(public readonly url: string, cause?: unknown) {
		super(
			`Document Engine n'est pas joignable sur ${url}. Veuillez vérifier qu'il est bien démarré (commande : 'npm run server' dans document-engine).`
		);
		this.name = 'DocumentEngineUnavailableError';
		if (cause) this.cause = cause;
	}
}

export function getDocumentEngineUrl(): string {
	return (process.env.DOCUMENT_ENGINE_URL?.trim() || 'http://localhost:3001').replace(/\/+$/, '');
}

export function getDocumentStudioUrl(): string {
	return (process.env.DOCUMENT_STUDIO_URL?.trim() || 'http://localhost:5174').replace(/\/+$/, '');
}

function sanitizeId(str: string): string {
	return str
		.replace(/[^\p{L}\p{N}]+/gu, '-')
		.replace(/^-|-$/g, '')
		.toLowerCase() || 'section';
}

/**
 * Infère un `kind` d'item Document Engine à partir d'un libellé pour appliquer la charte
 * visuelle native (palette de couleurs et icônes : System, Container, Component, Service, Database, Person).
 */
export function inferKind(label: string): string {
	const l = label.toLowerCase();
	if (/base|donn[ée]es?|bdd|database|storage|stockage|sql|hss|registre/.test(l)) return 'Database';
	if (/service|gateway|passerelle|proxy|agent|dea|secgw|api|microservice/.test(l)) return 'Service';
	if (/person|utilisateur|humain|op[ée]rateur|admin|exploitant|client/.test(l)) return 'Person';
	if (/syst[èe]me|system|c[œo]ur|plateforme|r[ée]seau|network|mme|cloud/.test(l)) return 'System';
	if (/module|serveur|conteneur|container/.test(l)) return 'Container';
	return 'Component';
}

/**
 * Extrait les composants (items) et les flux (relations) d'un schéma Mermaid pour alimenter
 * le graphe sémantique (`projectedGraph`) de Document Engine et générer des figures vectorielles réelles.
 */
export function parseMermaidToGraphElements(
	mermaid: string,
	prefix: string
): {
	items: Array<{
		id: string;
		kind: string;
		layer: 'application';
		attributes: Record<string, unknown>;
	}>;
	relations: Array<{
		id: string;
		kind: string;
		sourceId: string;
		targetId: string;
		provenance: 'fact';
	}>;
} {
	const items: Array<{
		id: string;
		kind: string;
		layer: 'application';
		attributes: Record<string, unknown>;
	}> = [];
	const relations: Array<{
		id: string;
		kind: string;
		sourceId: string;
		targetId: string;
		provenance: 'fact';
	}> = [];
	const seenItems = new Map<string, { id: string; kind: string; layer: 'application'; attributes: Record<string, unknown> }>();

	const getOrCreateItem = (rawId: string, rawLabel?: string) => {
		const cleanId = rawId.trim();
		if (!cleanId || ['SYSTEM', 'direction', 'BANNER', 'PENDING', 'OPT', 'classDef'].includes(cleanId)) return null;
		const itemId = `${prefix}-${cleanId.toLowerCase()}`;
		if (!seenItems.has(itemId)) {
			const labelToClean = rawLabel || cleanId;
			// Séparer le titre principal et le sous-titre éventuel (délimités par <br/> ou <small>)
			const splitParts = labelToClean.split(/<br\s*\/?>/i);
			const cleanName = splitParts[0]
				.replace(/<[^>]*>/g, ' ')
				.replace(/:::[\w-]+/g, '')
				.replace(/\s+/g, ' ')
				.trim();
			const cleanDesc = (splitParts[1] || '')
				.replace(/<[^>]*>/g, ' ')
				.replace(/:::[\w-]+/g, '')
				.replace(/\s+/g, ' ')
				.trim();

			const item = {
				id: itemId,
				kind: inferKind(cleanName || cleanId),
				layer: 'application' as const,
				attributes: {
					name: cleanName || cleanId,
					...(cleanDesc ? { description: cleanDesc } : {})
				}
			};
			seenItems.set(itemId, item);
			items.push(item);
		}
		return seenItems.get(itemId)!;
	};

	const lines = mermaid.split('\n');
	let relCount = 1;
	const arrowRegex = /\s*(?:==>|-->|-\.->|-\.-x|-\.-|---|--x|==)\s*/;

	for (const line of lines) {
		const trimmed = line.trim();
		if (
			!trimmed ||
			trimmed.startsWith('%%') ||
			trimmed.startsWith('subgraph') ||
			trimmed.startsWith('end') ||
			trimmed.startsWith('direction') ||
			trimmed.startsWith('classDef') ||
			trimmed.startsWith('class ')
		)
			continue;

		// 1. Déclarations de nœuds isolés : id["..."] ou id[...] ou id(...)
		const nodeDefMatch = trimmed.match(
			/^([a-zA-Z0-9_-]+)\s*(?:\[(?:"([^"]+)"|([^\]]+))\]|\((?:"([^"]+)"|([^)]+))\))/
		);
		if (nodeDefMatch && !arrowRegex.test(trimmed)) {
			getOrCreateItem(
				nodeDefMatch[1],
				nodeDefMatch[2] || nodeDefMatch[3] || nodeDefMatch[4] || nodeDefMatch[5]
			);
			continue;
		}

		// 2. Lignes avec flèches (simples, enchaînées, interdites ou annotées)
		if (arrowRegex.test(trimmed)) {
			const segments = trimmed.split(arrowRegex);
			let prevItem: ReturnType<typeof getOrCreateItem> = null;

			for (let i = 0; i < segments.length; i++) {
				let seg = segments[i].trim();
				let edgeLabel = 'connecte';

				const edgeLabelMatch = seg.match(/^\|([^|]+)\|\s*(.*)$/);
				if (edgeLabelMatch) {
					edgeLabel = edgeLabelMatch[1].replace(/^["']|["']$/g, '').trim();
					seg = edgeLabelMatch[2].trim();
				}

				const segNodeMatch = seg.match(
					/^([a-zA-Z0-9_-]+)(?:\s*(?:\[(?:"([^"]+)"|([^\]]+))\]|\((?:"([^"]+)"|([^)]+))\)))?/
				);
				if (!segNodeMatch) continue;

				const rawId = segNodeMatch[1];
				const rawLabel =
					segNodeMatch[2] || segNodeMatch[3] || segNodeMatch[4] || segNodeMatch[5] || rawId;
				const currentItem = getOrCreateItem(rawId, rawLabel);

				if (prevItem && currentItem) {
					relations.push({
						id: `${prefix}-rel-${relCount++}`,
						kind: edgeLabel,
						sourceId: prevItem.id,
						targetId: currentItem.id,
						provenance: 'fact'
					});
				}
				prevItem = currentItem;
			}
		}
	}

	return { items, relations };
}

/**
 * Extrait les acteurs, participants, interactions et étapes de phases d'un diagramme de séquence Mermaid (`sequenceDiagram`).
 * Génère les items/relations pour le graphe, la chaîne ordonnée pour `ProjectedScenario` et les lignes tabulaires pour le document Word.
 */
export function parseMermaidSequenceToElements(
	mermaid: string,
	prefix: string
): {
	items: Array<{
		id: string;
		kind: string;
		layer: 'application';
		attributes: Record<string, unknown>;
	}>;
	relations: Array<{
		id: string;
		kind: string;
		sourceId: string;
		targetId: string;
		provenance: 'fact';
	}>;
	scenario: {
		id: string;
		name: string;
		steps: Array<{
			id: string;
			relationRef: string;
			label: string;
		}>;
	};
	tableRows: string[][];
} {
	const items: Array<{
		id: string;
		kind: string;
		layer: 'application';
		attributes: Record<string, unknown>;
	}> = [];
	const relations: Array<{
		id: string;
		kind: string;
		sourceId: string;
		targetId: string;
		provenance: 'fact';
	}> = [];
	const steps: Array<{
		id: string;
		relationRef: string;
		label: string;
	}> = [];
	const tableRows: string[][] = [];

	const seenItems = new Map<string, { id: string; name: string }>();

	const getOrCreateItem = (rawId: string, rawLabel?: string, isActor?: boolean) => {
		const cleanId = rawId.trim();
		if (!cleanId || ['autonumber'].includes(cleanId)) return null;
		const itemId = `${prefix}-${cleanId.toLowerCase()}`;
		if (!seenItems.has(itemId)) {
			const cleanName = (rawLabel || cleanId)
				.replace(/<[^>]*>/g, ' ')
				.replace(/\s+/g, ' ')
				.trim();
			const item = {
				id: itemId,
				kind: isActor ? 'Person' : inferKind(cleanName),
				layer: 'application' as const,
				attributes: {
					name: cleanName
				}
			};
			items.push(item);
			seenItems.set(itemId, { id: itemId, name: cleanName });
		}
		return seenItems.get(itemId)!;
	};

	let currentPhase = 'Processus Nominal';
	let stepCounter = 1;
	const lines = mermaid.split('\n');

	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('%%') || trimmed === 'sequenceDiagram' || trimmed === 'autonumber') {
			continue;
		}

		// 1. Détection des acteurs et participants (ex: actor MME as MME Tiers (Lot 3))
		const actorParticipantMatch = trimmed.match(/^(actor|participant)\s+([a-zA-Z0-9_-]+)(?:\s+as\s+(.+))?$/i);
		if (actorParticipantMatch) {
			const isActor = actorParticipantMatch[1].toLowerCase() === 'actor';
			const rawId = actorParticipantMatch[2];
			const rawLabel = actorParticipantMatch[3] || rawId;
			getOrCreateItem(rawId, rawLabel, isActor);
			continue;
		}

		// 2. Détection des Notes de phase (ex: Note over MME,SecGW: Phase 1 : Négociation IKEv2...)
		const noteMatch = trimmed.match(/^Note(?:\s+over\s+[^:]+)?:\s*(.+)$/i);
		if (noteMatch) {
			currentPhase = noteMatch[1].trim();
			continue;
		}

		// 3. Détection des messages et interactions (ex: MME->>SecGW: IKE_SA_INIT..., SecGW-->>MME: SA...)
		// Noter l'utilisation de [a-zA-Z0-9_]+(?:-[a-zA-Z0-9_]+)* pour éviter d'avaler le premier tiret de -->> ou -->
		const interactionMatch = trimmed.match(
			/^([a-zA-Z0-9_]+(?:-[a-zA-Z0-9_]+)*)\s*(?:-->>|->>|-->|->)\s*([a-zA-Z0-9_]+(?:-[a-zA-Z0-9_]+)*)\s*:\s*(.+)$/
		);
		if (interactionMatch) {
			const sourceRaw = interactionMatch[1];
			const targetRaw = interactionMatch[2];
			const actionText = interactionMatch[3].trim();

			const sourceItem = getOrCreateItem(sourceRaw, sourceRaw);
			const targetItem = getOrCreateItem(targetRaw, targetRaw);

			if (sourceItem && targetItem) {
				const relationId = `${prefix}-seq-rel-${stepCounter}`;
				relations.push({
					id: relationId,
					kind: actionText.slice(0, 50),
					sourceId: sourceItem.id,
					targetId: targetItem.id,
					provenance: 'fact'
				});

				steps.push({
					id: `step-${stepCounter}`,
					relationRef: relationId,
					label: actionText
				});

				tableRows.push([
					String(stepCounter),
					currentPhase,
					sourceItem.name,
					targetItem.name,
					actionText
				]);

				stepCounter++;
			}
		}
	}

	return {
		items,
		relations,
		scenario: {
			id: `scenario-${prefix}`,
			name: `Chaîne de Déploiement Sécurisée & Homologation`,
			steps
		},
		tableRows
	};
}

/**
 * Traduit un fragment HLD Archinex en blocs de Blueprint conformes au contrat Document Engine.
 * Par défaut, n'insère pas de bloc de code textuel Mermaid brut si une figure vectorielle ou un tableau
 * de séquence ordonnancé est déjà présent (évite la duplication textuelle dans le document Word généré).
 */
function fragmentToBlueprintBlocks(
	frag: HldFragment,
	viewId?: string,
	sequenceTableRows?: string[][],
	options?: { includeMermaidCode?: boolean },
	editorialFigureIds?: {
		radar?: string;
		heatmap?: string;
		traceability?: string;
		coverageGrid?: string;
		sequence?: string;
		architecture?: string;
		mermaidArchitecture?: string;
		mermaidSequence?: string;
	},
	archFlowRows?: string[][]
): Array<Record<string, unknown>> {
	const blocks: Array<Record<string, unknown>> = [];

	// 1. Décision / Statut
	if (frag.decision?.yStatement) {
		blocks.push({
			type: 'callout',
			variant: frag.status === 'decided' ? 'decision' : 'warning',
			text: frag.decision.yStatement
		});
	} else {
		blocks.push({
			type: 'callout',
			variant: 'warning',
			text: `Statut de délibération : ${frag.statusLabel}. Décision en cours d'instruction.`
		});
	}

	// 2. Synthèse & En bref
	blocks.push({
		type: 'heading',
		level: 3,
		text: 'Synthèse du Sujet'
	});
	blocks.push({
		type: 'callout',
		variant: 'info',
		text: frag.synthesis.headline
	});
	if (frag.synthesis.details.length) {
		blocks.push({
			type: 'list',
			style: 'unordered',
			items: frag.synthesis.details
		});
	}

	// 3. Contexte & Problème
	blocks.push({
		type: 'heading',
		level: 3,
		text: 'Contexte et Problématique'
	});
	blocks.push({
		type: 'callout',
		variant: 'info',
		text: frag.context.problem
	});

	if (frag.context.dependsOn.length) {
		blocks.push({
			type: 'list',
			style: 'unordered',
			items: frag.context.dependsOn.map((d) => `À trancher avant : ${d}`)
		});
	}

	// 4. Exigences Couvertes
	if (frag.requirements.items.length) {
		blocks.push({
			type: 'heading',
			level: 3,
			text: 'Exigences Couvertes'
		});
		blocks.push({
			type: 'authored-table',
			caption: `Exigences du RFP rattachées au sujet ${frag.title}`,
			headers: ['Exigence', 'Intitulé', 'Criticité'],
			rows: frag.requirements.items.map((r) => [r.clauseRef, r.title, r.criticality])
		});
		if (editorialFigureIds?.traceability) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.traceability
			});
		}
		if (editorialFigureIds?.coverageGrid) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.coverageGrid
			});
		}
	}

	// 5. Options Étudiées
	if (frag.options.length) {
		blocks.push({
			type: 'heading',
			level: 3,
			text: 'Options Étudiées & Arbitrages'
		});
		if (editorialFigureIds?.heatmap) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.heatmap
			});
		}
		if (editorialFigureIds?.radar) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.radar
			});
		}
		for (const opt of frag.options) {
			const tag = opt.status === 'retained' ? ' [RETENUE]' : opt.status === 'rejected' ? ' [ÉCARTÉE]' : '';
			blocks.push({
				type: 'callout',
				variant: opt.status === 'retained' ? 'decision' : 'info',
				text: `${opt.title}${tag} : ${opt.summary}`
			});
			if (opt.scores.length) {
				blocks.push({
					type: 'authored-table',
					caption: `Évaluation multicritère : ${opt.title}`,
					headers: ['Critère', 'Score', 'Justification'],
					rows: opt.scores.map((s) => [s.criterion, String(s.score), s.justification || '—'])
				});
			}
		}
	}

	// 6. Architecture Spécifiée (Vue éditoriale fonctionnelle & flux, sans « grosses boîtes » elkjs)
	if (frag.targetArchitectureMermaid) {
		blocks.push({
			type: 'heading',
			level: 3,
			text: 'Architecture Fonctionnelle, Logicielle & Flux'
		});
		if (editorialFigureIds?.mermaidArchitecture) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.mermaidArchitecture
			});
		}
		if (editorialFigureIds?.architecture) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.architecture
			});
		}
		if (archFlowRows && archFlowRows.length > 0) {
			blocks.push({
				type: 'authored-table',
				caption: `Flux & Interactions d'Architecture — ${frag.title}`,
				headers: ['Émetteur', 'Protocole / Interaction', 'Destinataire'],
				rows: archFlowRows
			});
		}
		if (options?.includeMermaidCode) {
			blocks.push({
				type: 'code',
				language: 'mermaid',
				content: frag.targetArchitectureMermaid
			});
		}
	}

	// 6.b. Chaîne de Déploiement Sécurisée & Homologation
	if (frag.deploymentSequenceMermaid) {
		blocks.push({
			type: 'heading',
			level: 3,
			text: 'Chaîne de Déploiement Sécurisée & Homologation'
		});
		blocks.push({
			type: 'callout',
			variant: 'info',
			text: 'Séquence ordonnancée des jalons de qualification, de validation cryptographique et d homologation continue.'
		});
		if (editorialFigureIds?.mermaidSequence) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.mermaidSequence
			});
		}
		if (editorialFigureIds?.sequence) {
			blocks.push({
				type: 'authored-figure',
				figureId: editorialFigureIds.sequence
			});
		}
		if (sequenceTableRows && sequenceTableRows.length > 0) {
			blocks.push({
				type: 'authored-table',
				caption: `Jalons & Interactions de Déploiement / Homologation — ${frag.title}`,
				headers: ['Étape', 'Phase / Contexte', 'Émetteur', 'Destinataire', 'Opération / Contrôle'],
				rows: sequenceTableRows
			});
		}
		if (options?.includeMermaidCode) {
			blocks.push({
				type: 'code',
				language: 'mermaid',
				content: frag.deploymentSequenceMermaid
			});
		}
	}

	// 7. Conséquences & Risques acceptés
	if (frag.consequences.acceptedViolations.length || frag.consequences.acceptedRisks.length) {
		blocks.push({
			type: 'heading',
			level: 3,
			text: 'Conséquences & Risques Acceptés'
		});
		const items = [
			...frag.consequences.acceptedViolations.map((v) => `Écart accepté : ${v}`),
			...frag.consequences.acceptedRisks.map((r) => `Risque accepté : ${r}`)
		];
		blocks.push({
			type: 'list',
			style: 'unordered',
			items
		});
	}

	// 8. Points Ouverts
	if (frag.openPoints.length) {
		blocks.push({
			type: 'heading',
			level: 3,
			text: 'Points Ouverts'
		});
		blocks.push({
			type: 'list',
			style: 'unordered',
			items: frag.openPoints
		});
	}

	return blocks;
}

/**
 * Construit le payload complet pour l'API `/compile/*` de Document Engine
 * à partir du dossier HLD assemblé sous Archinex.
 */
function mapComponentToLayer(
	comp: LogicalComponent
): 'context' | 'application' | 'component' | 'infrastructure' | 'iaas' {
	const matchedBlock = TOGAF_REFERENCE_BUILDING_BLOCKS.find(
		(b) => b.logicalComponentName === comp.metadata.name
	);
	if (matchedBlock) return matchedBlock.documentEngineLayer;
	if (comp.spec.class === 'external' || comp.metadata.external) return 'context';
	if (comp.spec.class === 'business' || comp.spec.class === 'domain-functional') {
		return 'application';
	}
	if (comp.spec.class === 'infrastructure') return 'infrastructure';
	return 'component';
}

function mapComponentToKind(comp: LogicalComponent): string {
	const layer = mapComponentToLayer(comp);
	if (layer === 'context') return 'ExternalSystem';
	if (layer === 'application') return 'System';
	if (layer === 'infrastructure' || layer === 'iaas') return 'InfrastructureNode';
	return 'Component';
}

function appendTransverseEnrichment(
	enrichment: DocumentEngineTransverseEnrichment,
	allItems: DocumentEnginePayload['projectedGraph']['items'],
	allRelations: DocumentEnginePayload['projectedGraph']['relations'],
	views: Array<{ id: string; name: string; itemIds: string[] }>,
	sections: Array<{ id: string; title: string; blocks: Array<Record<string, unknown>> }>,
	seenItemIds: Set<string>,
	authoredFigures: Record<string, DocumentEngineAuthoredFigure>,
	projectTitle: string
): void {
	const seenRelationIds = new Set(allRelations.map((r) => r.id));
	const addRelation = (id: string, kind: string, sourceId: string, targetId: string) => {
		if (seenRelationIds.has(id) || sourceId === targetId) return;
		seenRelationIds.add(id);
		allRelations.push({
			id,
			kind,
			sourceId,
			targetId,
			provenance: 'fact'
		});
	};

	const activeComponents = (enrichment.components || []).filter(
		(c) => c.metadata.status !== 'inactive'
	);
	const ratifiedSlots = (enrichment.ratifiedSlots || []).filter(
		(s) => s.status === 'bound_verified' || s.status === 'bound_unverified' || s.status === 'waived'
	);
	const transverseViewItemIds: string[] = [];

	for (const comp of activeComponents) {
		const itemId = `transverse-comp-${comp.metadata.name}`;
		if (!seenItemIds.has(itemId)) {
			seenItemIds.add(itemId);
			allItems.push({
				id: itemId,
				kind: mapComponentToKind(comp),
				layer: mapComponentToLayer(comp),
				attributes: {
					name: comp.metadata.name,
					title: comp.metadata.displayName || comp.metadata.name,
					componentClass: comp.spec.class,
					functionalDomain: comp.metadata.functionalDomain,
					lifecycleStatus: comp.metadata.status,
					provenance: 'fact'
				}
			});
		}
		transverseViewItemIds.push(itemId);
	}

	for (const comp of activeComponents) {
		const sourceId = `transverse-comp-${comp.metadata.name}`;
		for (const dep of comp.spec.dependsOn || []) {
			const targetId = `transverse-comp-${dep}`;
			if (seenItemIds.has(targetId)) {
				addRelation(`rel-trans-dep-${comp.metadata.name}-${dep}`, 'DependsOn', sourceId, targetId);
			}
		}
		if (
			(comp.spec.security?.certificates || []).some((c) => c.autoRenew) &&
			seenItemIds.has('transverse-comp-pki-ca')
		) {
			addRelation(
				`rel-trans-pki-${comp.metadata.name}`,
				'ObtientCertificat',
				sourceId,
				'transverse-comp-pki-ca'
			);
		}
		if (comp.spec.security?.vault?.mount && seenItemIds.has('transverse-comp-vault-cluster')) {
			addRelation(
				`rel-trans-vault-${comp.metadata.name}`,
				'ConsommeSecrets',
				sourceId,
				'transverse-comp-vault-cluster'
			);
		}
		if (
			(comp.spec.compute?.modules || []).some((m) => m.nics.some((n) => n.class === 'events')) &&
			seenItemIds.has('transverse-comp-siem-soc')
		) {
			addRelation(
				`rel-trans-siem-${comp.metadata.name}`,
				'EmetLogsAudit',
				sourceId,
				'transverse-comp-siem-soc'
			);
		}
	}

	for (const slot of ratifiedSlots) {
		const slotItemId = `transverse-slot-${slot.slotId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
		if (!seenItemIds.has(slotItemId)) {
			seenItemIds.add(slotItemId);
			allItems.push({
				id: slotItemId,
				kind: 'DecisionSlot',
				layer: slot.documentEngineLayer || 'component',
				attributes: {
					name: slot.axisTitle,
					axisUrn: slot.axisUrn,
					togafDomain: slot.togafDomain,
					status: slot.status,
					boundLeafUrns: slot.boundLeafUrns,
					ratifiedBy: slot.ratifiedBy || 'explicit',
					provenance: 'fact'
				}
			});
		}
		transverseViewItemIds.push(slotItemId);
		for (const compName of slot.instantiatedComponents) {
			const targetId = `transverse-comp-${compName}`;
			if (seenItemIds.has(targetId)) {
				addRelation(
					`rel-slot-comp-${slotItemId}-${compName}`,
					'InstancieComposant',
					slotItemId,
					targetId
				);
			}
		}
	}

	views.push({
		id: 'view-socle-transverse',
		name: 'Architecture Transverse & Chaîne de Confiance (TOGAF)',
		itemIds: Array.from(new Set(transverseViewItemIds))
	});

	const lock = enrichment.architectureLock;
	const blocks: Array<Record<string, unknown>> = [
		{
			type: 'callout',
			variant: lock ? 'decision' : 'info',
			text: lock
				? `Socle transverse scellé (architecture.lock SHA-256 : ${lock.integritySha256}) — ${ratifiedSlots.length} emplacement(s) ratifié(s), ${activeComponents.length} composant(s) actif(s), verdict OPA : ${lock.oracleVerdict}.`
				: `Projection transverse TOGAF : ${ratifiedSlots.length} emplacement(s) ratifié(s) et ${activeComponents.length} composant(s) logique(s) instancié(s).`
		},
		{
			type: 'figure',
			layerId: 'infrastructure',
			viewRef: 'view-socle-transverse',
			caption: 'Topologie Transverse — Chaîne de Confiance PKI / HSM / Vault / PAM / SIEM',
			altText:
				"Schéma d'architecture projetant les emplacements de décision ratifiés et les composants logiques transverses"
		}
	];

	if (ratifiedSlots.length > 0) {
		blocks.push({
			type: 'authored-table',
			caption: 'Emplacements de Décision TOGAF Ratifiés',
			headers: ['Axe / Emplacement', 'Domaine TOGAF', 'Couche', 'Feuille(s) Retenue(s)', 'Statut', 'Ratifié par'],
			rows: ratifiedSlots.map((s) => [
				s.axisTitle,
				s.togafDomain,
				s.documentEngineLayer,
				s.boundLeafUrns.join(', ') || '—',
				s.status,
				s.ratifiedBy ? `${s.ratifiedBy} (${s.ratifiedRole || 'architecte'})` : 'Liaison explicite'
			])
		});
	}

	if (activeComponents.length > 0) {
		const domainGroups = new Map<
			string,
			{ label: string; components: string[]; items: ProjectionBlockItem[]; reqRefs: string[] }
		>();
		activeComponents.forEach((c, idx) => {
			const domain = c.metadata.functionalDomain || mapComponentToLayer(c);
			const axisId = `dom-${domain.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`;
			let grp = domainGroups.get(axisId);
			if (!grp) {
				grp = { label: domain, components: [], items: [], reqRefs: [] };
				domainGroups.set(axisId, grp);
			}
			grp.components.push(c.metadata.name);
			grp.items.push({
				index: idx,
				componentName: c.metadata.name,
				badge: {
					tag: 'Designed',
					label: `${c.spec.class} · ${mapComponentToLayer(c)}`,
					tone: 'emerald'
				} as unknown as ProjectionBlockItem['badge'],
				statement: {
					id: c.metadata.name || `comp-${idx}`,
					triplet: {
						subject: c.metadata.name,
						predicate: c.metadata.name,
						value: domain
					}
				} as unknown as ProjectionBlockItem['statement']
			});
		});

		const transverseGraph: ProjectionBlockGraph = {
			blocks: Array.from(domainGroups.entries()).map(([axisId, g], idx) => ({
				axisId,
				safeId: `tdom_${idx + 1}`,
				label: g.label,
				components: g.components,
				items: g.items,
				requirementRefs: g.reqRefs,
				settledCount: g.items.length,
				unsettledCount: 0
			})),
			requirements: [],
			statementAxis: new Map()
		};
		if (transverseGraph.blocks.length > 0) {
			const rendered = renderTraceableBlockTree({
				subjectId: 'transverse-arch',
				sectionRef: 'ARCH',
				subjectName: `Architecture Logicielle & Fonctionnelle — ${projectTitle}`,
				graph: transverseGraph,
				dials: { skin: 'light', fontSource: 'system', detail: 'faithful', audience: 'executive' }
			});
			const figId = 'fig-arch-transverse';
			authoredFigures[figId] = toInertAuthoredFigure(
				rendered.svg,
				`Architecture logicielle & fonctionnelle globale — ${projectTitle}`,
				`Cartographie par domaine fonctionnel des ${activeComponents.length} composants logiques`,
				`editorial-transverse-arch:${activeComponents.length}`
			);
			blocks.push({
				type: 'authored-figure',
				figureId: figId
			});
		}

		blocks.push({
			type: 'authored-table',
			caption: 'Composants Logiques Instanciés du Catalogue Projet',
			headers: ['Composant', 'Classe', 'Domaine Fonctionnel', 'Couche', 'Dépendances'],
			rows: activeComponents.map((c) => [
				c.metadata.name,
				c.spec.class,
				c.metadata.functionalDomain,
				mapComponentToLayer(c),
				(c.spec.dependsOn || []).join(', ') || '—'
			])
		});
	}

	if (lock) {
		blocks.push({
			type: 'authored-table',
			caption: "Manifeste d'Intégrité architecture.lock",
			headers: ['Propriété', 'Valeur'],
			rows: [
				['Empreinte SHA-256', lock.integritySha256],
				['Verdict Oracle OPA', lock.oracleVerdict],
				['Scellé par', `${lock.sealedBy} (${lock.sealedByRole})`],
				['Horodatage scellement', lock.sealedAt],
				['Empreinte Ontologie', lock.ontologyFingerprint],
				['Couverture angles morts TOGAF', `${lock.blindSpotCoveragePercent}%`]
			]
		});
	}

	sections.push({
		id: 'sec-socle-transverse-togaf',
		title: 'Socle Transverse, Chaîne de Confiance & Couverture TOGAF',
		blocks
	});
}

export function buildDocumentEnginePayload(
	dossier: ProjectHldDossier,
	options?: {
		includeMermaidCode?: boolean;
		transverseEnrichment?: DocumentEngineTransverseEnrichment;
		preRenderedMermaidSvgs?: ReadonlyMap<string, string>;
	}
): DocumentEnginePayload {
	const now = dossier.generatedAt.slice(0, 10);

	const sections: Array<{ id: string; title: string; blocks: Array<Record<string, unknown>> }> = [];
	const authoredFigures: Record<string, DocumentEngineAuthoredFigure> = {};

	// Section 1 : Cadrage et Métadonnées
	sections.push({
		id: 'cadrage-dossier-hld',
		title: 'Cadrage & Métadonnées du Dossier HLD',
		blocks: [
			{
				type: 'callout',
				variant: 'info',
				text: `Dossier de Conception d'Architecture de Haut Niveau (HLD) pour le projet « ${dossier.projectTitle} », généré sans dérive documentaire depuis les arbitrages et décisions enregistrés dans Archinex.`
			},
			{
				type: 'authored-table',
				caption: 'Synthèse des métadonnées du dossier',
				headers: ['Propriété', 'Valeur'],
				rows: [
					['Projet', dossier.projectTitle],
					['Identifiant Projet', dossier.projectId],
					['Sujets d Architecture', `${dossier.fragments.length}`],
					['Généré le', now]
				]
			}
		]
	});

	const allItems: DocumentEnginePayload['projectedGraph']['items'] = [];
	const allRelations: DocumentEnginePayload['projectedGraph']['relations'] = [];
	const views: Array<{ id: string; name: string; itemIds: string[] }> = [];
	const allScenarios: NonNullable<DocumentEnginePayload['projectedGraph']['scenarios']> = [];
	const seenItemIds = new Set<string>();

	// Sections 2..N : Chaque sujet d'architecture instruit
	for (const frag of dossier.fragments) {
		const prefix = sanitizeId(frag.subjectId);
		let fragItems: typeof allItems = [];
		let fragRelations: typeof allRelations = [];

		let parsedArchGraph:
			| {
					items: typeof allItems;
					relations: typeof allRelations;
			  }
			| undefined;
		if (frag.targetArchitectureMermaid) {
			const parsed = parseMermaidToGraphElements(frag.targetArchitectureMermaid, prefix);
			fragItems = parsed.items;
			fragRelations = parsed.relations;
			parsedArchGraph = { items: [...parsed.items], relations: [...parsed.relations] };
		}

		let seqTableRows: string[][] = [];
		if (frag.deploymentSequenceMermaid) {
			const seqParsed = parseMermaidSequenceToElements(frag.deploymentSequenceMermaid, prefix);
			seqTableRows = seqParsed.tableRows;
			if (seqParsed.scenario.steps.length > 0) {
				allScenarios.push(seqParsed.scenario);
			}
			for (const seqIt of seqParsed.items) {
				if (!seenItemIds.has(seqIt.id)) {
					seenItemIds.add(seqIt.id);
					allItems.push(seqIt);
				}
				// Assurer la présence des participants dans les éléments du fragment pour la vue
				if (!fragItems.some((it) => it.id === seqIt.id)) {
					fragItems.push(seqIt);
				}
			}
			fragRelations.push(...seqParsed.relations);
		}

		// Si le diagramme Mermaid n'a pas produit de nœuds, créer des nœuds par défaut
		if (fragItems.length === 0) {
			const subjId = `subj-${prefix}`;
			fragItems.push({
				id: subjId,
				kind: 'System',
				layer: 'application',
				attributes: { name: frag.title }
			});
			if (frag.decision?.retained) {
				const decId = `dec-${prefix}`;
				fragItems.push({
					id: decId,
					kind: 'Service',
					layer: 'application',
					attributes: { name: frag.decision.retained }
				});
				fragRelations.push({
					id: `rel-${prefix}-dec`,
					kind: 'Retient',
					sourceId: subjId,
					targetId: decId,
					provenance: 'fact'
				});
			}
		}

		for (const it of fragItems) {
			if (!seenItemIds.has(it.id)) {
				seenItemIds.add(it.id);
				allItems.push(it);
			}
		}
		allRelations.push(...fragRelations);

		const viewId = `view-${prefix}`;
		views.push({
			id: viewId,
			name: frag.title,
			itemIds: fragItems.map((i) => i.id)
		});

		const secId = `sec-${prefix}-${sanitizeId(frag.title).slice(0, 30)}`;
		const archNameById = new Map(
			(parsedArchGraph?.items ?? []).map((it) => [it.id, String(it.attributes?.name || it.id)])
		);
		const archFlowRows = (parsedArchGraph?.relations ?? []).map((rel) => [
			archNameById.get(rel.sourceId) || rel.sourceId,
			rel.kind,
			archNameById.get(rel.targetId) || rel.targetId
		]);
		const editorial = buildEditorialFiguresForFragment(
			frag,
			prefix,
			seqTableRows,
			parsedArchGraph,
			options?.preRenderedMermaidSvgs
		);
		Object.assign(authoredFigures, editorial.figures);
		sections.push({
			id: secId,
			title: frag.title,
			blocks: fragmentToBlueprintBlocks(
				frag,
				viewId,
				seqTableRows,
				options,
				editorial.figureIds,
				archFlowRows
			)
		});
	}

	if (options?.transverseEnrichment) {
		appendTransverseEnrichment(
			options.transverseEnrichment,
			allItems,
			allRelations,
			views,
			sections,
			seenItemIds,
			authoredFigures,
			dossier.projectTitle
		);
	}

	return {
		projectedGraph: {
			items: allItems,
			relations: allRelations,
			views,
			...(allScenarios.length > 0 ? { scenarios: allScenarios } : {})
		},
		blueprint: {
			version: '1.0',
			documentType: 'hld',
			expectedContext: {
				Author: 'string',
				Date: 'date',
				'Project.Name': 'string',
				'Project.Version': 'string'
			},
			sections
		},
		generationContext: {
			author: 'Archinex Lead Architect',
			date: now,
			project: {
				name: dossier.projectTitle,
				version: '1.0.0'
			}
		},
		...(Object.keys(authoredFigures).length > 0 ? { authoredFigures } : {})
	};
}

/**
 * Vérifie l'accessibilité du service Document Engine.
 */
export async function checkDocumentEngineHealth(timeoutMs = 1500): Promise<{ available: boolean; url: string }> {
	const url = getDocumentEngineUrl();
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		const res = await fetch(`${url}/fixtures/graphs`, {
			method: 'GET',
			signal: controller.signal
		});
		clearTimeout(timer);
		return { available: res.ok, url };
	} catch {
		return { available: false, url };
	}
}

const FALLBACK_MAX_HEADER_SIZE_BYTES = 256 * 1024;
const DEFAULT_COMPILE_TIMEOUT_MS = 15 * 60 * 1000;

export function getDocumentEngineCompileTimeoutMs(): number {
	const raw = Number(process.env.DOCUMENT_ENGINE_TIMEOUT_MS);
	return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_COMPILE_TIMEOUT_MS;
}

function extractErrorCode(err: unknown): string | undefined {
	let current: unknown = err;
	for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
		const record = current as { code?: unknown; cause?: unknown };
		if (typeof record.code === 'string' && record.code.length > 0) {
			return record.code;
		}
		current = record.cause;
	}
	return undefined;
}

function isHeadersOverflowError(err: unknown): boolean {
	const code = extractErrorCode(err);
	if (code === 'UND_ERR_HEADERS_OVERFLOW' || code === 'HPE_HEADER_OVERFLOW') {
		return true;
	}
	let current: unknown = err;
	for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
		const record = current as { name?: unknown; message?: unknown; cause?: unknown };
		if (record.name === 'HeadersOverflowError') return true;
		if (typeof record.message === 'string' && /headers overflow/i.test(record.message)) return true;
		current = record.cause;
	}
	return false;
}

function postJsonWithNodeHttp(
	endpoint: string,
	body: string,
	maxHeaderSize: number = FALLBACK_MAX_HEADER_SIZE_BYTES,
	timeoutMs: number = getDocumentEngineCompileTimeoutMs()
): Promise<{ ok: boolean; status: number; statusText: string; contentType: string | null; buffer: ArrayBuffer; text: string }> {
	return new Promise((resolve, reject) => {
		const target = new URL(endpoint);
		const transport = target.protocol === 'https:' ? https : http;
		const bodyBuffer = Buffer.from(body, 'utf-8');

		const req = transport.request(
			target,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Content-Length': bodyBuffer.byteLength
				},
				maxHeaderSize
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on('data', (chunk: Buffer | string) => {
					chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
				});
				res.on('end', () => {
					const full = Buffer.concat(chunks);
					const status = res.statusCode ?? 500;
					const statusText = res.statusMessage ?? '';
					const rawContentType = res.headers['content-type'];
					const contentType = Array.isArray(rawContentType) ? rawContentType[0] ?? null : rawContentType ?? null;
					const arrayBuffer = full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
					resolve({
						ok: status >= 200 && status < 300,
						status,
						statusText,
						contentType,
						buffer: arrayBuffer,
						text: status >= 200 && status < 300 ? '' : full.toString('utf-8')
					});
				});
			}
		);

		req.setTimeout(timeoutMs, () => {
			req.destroy(
				Object.assign(new Error(`Délai de compilation Document Engine dépassé (${timeoutMs} ms)`), {
					code: 'DOCUMENT_ENGINE_TIMEOUT'
				})
			);
		});
		req.on('error', reject);
		req.write(bodyBuffer);
		req.end();
	});
}

/**
 * Invoque l'API de Document Engine pour compiler le dossier HLD vers DOCX, Markdown ou PDF.
 */
export async function compileDossierWithDocumentEngine(
	dossier: ProjectHldDossier,
	format: 'docx' | 'markdown' | 'pdf' = 'pdf',
	options?: {
		includeMermaidCode?: boolean;
		transverseEnrichment?: DocumentEngineTransverseEnrichment;
	}
): Promise<{ buffer: ArrayBuffer; contentType: string; filename: string }> {
	const url = getDocumentEngineUrl();
	const mermaidItems: MermaidRenderItem[] = [];
	for (const frag of dossier.fragments) {
		if (frag.targetArchitectureMermaid?.trim()) {
			mermaidItems.push({
				key: `mermaid-arch:${frag.subjectId}`,
				code: frag.targetArchitectureMermaid
			});
		}
		if (frag.deploymentSequenceMermaid?.trim()) {
			mermaidItems.push({
				key: `mermaid-seq:${frag.subjectId}`,
				code: frag.deploymentSequenceMermaid
			});
		}
	}
	const preRenderedMermaidSvgs =
		mermaidItems.length > 0 ? await renderMermaidBatchInHeadlessChromium(mermaidItems) : undefined;
	const payload = buildDocumentEnginePayload(dossier, {
		...options,
		...(preRenderedMermaidSvgs && preRenderedMermaidSvgs.size > 0 ? { preRenderedMermaidSvgs } : {})
	});

	const sanitizedProject = sanitizeId(dossier.projectTitle || dossier.projectId);
	const filename = `hld-${sanitizedProject}-${dossier.generatedAt.slice(0, 10)}.${format === 'markdown' ? 'md' : format}`;

	const endpoint = `${url}/compile/${format}`;
	const body = JSON.stringify(payload);

	let status = 200;
	let statusText = 'OK';
	let ok = true;
	let headerContentType: string | null = null;
	let buffer: ArrayBuffer;
	let errorText = '';

	try {
		// Utilisation directe de node:http/https afin d'éviter la limite 16 Ko d'en-têtes
		// et le headersTimeout fixe de 300 s d'undici sur les dossiers volumineux.
		const res = await postJsonWithNodeHttp(endpoint, body);
		ok = res.ok;
		status = res.status;
		statusText = res.statusText;
		headerContentType = res.contentType;
		buffer = res.buffer;
		errorText = res.text;
	} catch (err) {
		if (isHeadersOverflowError(err)) {
			throw new Error(
				`Réponse Document Engine rejetée : les en-têtes HTTP dépassent le plafond toléré (${FALLBACK_MAX_HEADER_SIZE_BYTES} octets).`
			);
		}
		if (extractErrorCode(err) === 'DOCUMENT_ENGINE_TIMEOUT') {
			throw err instanceof Error ? err : new Error(String(err));
		}
		throw new DocumentEngineUnavailableError(url, err);
	}

	if (!ok) {
		if (status === 404) {
			throw new Error(
				`Erreur Document Engine (404 ${statusText}) sur ${endpoint} : un autre service (ex. Forgejo sur 127.0.0.1:3001) occupe peut-être ce port. Vérifiez DOCUMENT_ENGINE_URL.`
			);
		}
		throw new Error(`Erreur Document Engine (${status} ${statusText}) : ${errorText || 'Compilation échouée'}`);
	}

	const contentType =
		headerContentType ||
		(format === 'docx'
			? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			: format === 'pdf'
				? 'application/pdf'
				: 'text/markdown; charset=utf-8');

	return {
		buffer,
		contentType,
		filename
	};
}
