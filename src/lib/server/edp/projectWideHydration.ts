import { prisma } from '$lib/server/prisma';
import { loadOntologyCatalog, type OntologyBindingItem } from './ontologyClient';
import {
	computeRefinementCoverage,
	composeMultiAxisHydration,
	evaluateMultiAxisOracle,
	type LldHydrationOverrides,
	type MultiAxisHydratedInventory,
	type MultiAxisOracleEvaluationResult
} from './refinementCoverage';
import { syncHydratedInventoryToNautobot, type NautobotSyncSummary } from './nautobotSync';
import {
	buildArmEnvelopeFromHydrated,
	pushArmToIpFlowManager,
	type ArmEnvelope,
	type IpfmSyncSummary
} from './ipfmSync';
import { loadProjectNautobotOptions } from './actions/context';

const DECIDED_LEVELS = new Set(['L3_decided', 'L4_specified', 'L5_archived']);

/**
 * Fusionne sans doublon les bindings ontologiques issus de plusieurs sujets d'un même projet.
 * En cas d'URN identique, la révision la plus élevée l'emporte.
 */
export function mergeProjectSubjectBindings(
	subjectBindingLists: OntologyBindingItem[][]
): OntologyBindingItem[] {
	const byUrn = new Map<string, OntologyBindingItem>();
	for (const list of subjectBindingLists) {
		for (const item of list) {
			if (!item?.urn) continue;
			const prev = byUrn.get(item.urn);
			if (!prev || Number(item.revision ?? 0) >= Number(prev.revision ?? 0)) {
				byUrn.set(item.urn, item);
			}
		}
	}
	return Array.from(byUrn.values());
}

export interface ProjectWideHydrationOptions {
	overrides?: LldHydrationOverrides;
	dryRun?: boolean;
	includeUndecidedFallback?: boolean;
}

export interface ProjectWideHydrationResult {
	success: boolean;
	projectId: string;
	subjectsEvaluatedCount: number;
	decidedSubjectsCount: number;
	subjectIds: string[];
	mergedBindingsCount: number;
	oracleResult: MultiAxisOracleEvaluationResult;
	nautobotSynced: boolean;
	nautobotSyncSummary: NautobotSyncSummary;
	ipfmSynced: boolean;
	ipfmSyncSummary: IpfmSyncSummary | null;
	armEnvelope: ArmEnvelope;
	hydratedInventory: MultiAxisHydratedInventory;
	message: string;
}

/**
 * Agrège tous les sujets décidés (L3/L4/L5) d'un projet, exécute l'hydratation multi-axes
 * et l'évaluation OPA/Rego sur le modèle consolidé unique, puis synchronise Nautobot et IPFM.
 */
export async function hydrateAndVerifyProject(
	projectId: string,
	options: ProjectWideHydrationOptions = {}
): Promise<ProjectWideHydrationResult> {
	const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });

	const allSubjects = await prisma.subject.findMany({
		where: { projectId },
		include: {
			decision: true,
			edpSnapshots: {
				orderBy: { revision: 'desc' },
				take: 1
			}
		}
	});

	const decidedSubjects = allSubjects.filter((s) => DECIDED_LEVELS.has(s.level));
	const targetSubjects =
		decidedSubjects.length > 0
			? decidedSubjects
			: options.includeUndecidedFallback !== false
				? allSubjects
				: [];

	const perSubjectBindings: OntologyBindingItem[][] = [];
	const aggregatedOverrides: LldHydrationOverrides = {};
	const requirementRefs = new Set<string>();

	for (const subj of targetSubjects) {
		const latestSnap = subj.edpSnapshots?.[0];
		let parsedSnap: Record<string, any> | null = null;
		if (latestSnap?.content) {
			try {
				parsedSnap = JSON.parse(latestSnap.content);
			} catch {
				parsedSnap = null;
			}
		}

		if (parsedSnap?.lldOverrides && typeof parsedSnap.lldOverrides === 'object') {
			Object.assign(aggregatedOverrides, parsedSnap.lldOverrides);
		}

		const explicitBindings: OntologyBindingItem[] = Array.isArray(parsedSnap?.explicitBindings)
			? parsedSnap.explicitBindings
			: [];
		const excludedLeafUrns: string[] = Array.isArray(parsedSnap?.excludedLeafUrns)
			? parsedSnap.excludedLeafUrns
			: [];
		const excludedAxisUrns: string[] = Array.isArray(parsedSnap?.excludedAxisUrns)
			? parsedSnap.excludedAxisUrns
			: [];

		const decisionText = subj.decision?.decisionText || subj.decision?.rationale || '';
		const cov = computeRefinementCoverage(
			{
				subjectId: subj.id,
				title: subj.name,
				problem: subj.problem || '',
				decisionText,
				explicitBindings,
				excludedLeafUrns,
				excludedAxisUrns,
				autoBindFromText: true,
				selectedConceptUrn: parsedSnap?.selectedConceptUrn || 'AUTO'
			},
			catalog
		);
		perSubjectBindings.push(cov.composedBindings);

		for (const cl of cov.clauses || []) {
			if (cl.clauseId) requirementRefs.add(cl.clauseId);
		}
	}

	const mergedBindings = mergeProjectSubjectBindings(perSubjectBindings);
	const effectiveOverrides: LldHydrationOverrides = {
		...aggregatedOverrides,
		...(options.overrides || {}),
		...(requirementRefs.size > 0
			? { projectRequirementRefs: Array.from(requirementRefs) }
			: {})
	};

	const consolidatedHydration = composeMultiAxisHydration(
		projectId,
		mergedBindings,
		catalog,
		effectiveOverrides
	);

	const oracleResult = await evaluateMultiAxisOracle(consolidatedHydration, mergedBindings, {
		projectId,
		catalog
	});

	const nautobotOpts = await loadProjectNautobotOptions(projectId);
	const syncSummary = await syncHydratedInventoryToNautobot(consolidatedHydration, {
		...nautobotOpts,
		trace: {
			projectId,
			subjectId: null,
			decisionId: `PROJECT-${projectId}`
		},
		dryRun: options.dryRun === true
	});

	const armEnvelope = buildArmEnvelopeFromHydrated(consolidatedHydration, {
		projectId,
		subjectId: projectId
	});

	let ipfmSummary: IpfmSyncSummary | null = null;
	if (!options.dryRun) {
		ipfmSummary = await pushArmToIpFlowManager(armEnvelope, {
			triggerNautobotSync: syncSummary.reachable
		});
	}

	const nautobotSynced = syncSummary.reachable;
	const ipfmSynced = Boolean(ipfmSummary?.armImported);
	const hasErrors =
		oracleResult.verdict === 'violated' || !nautobotSynced || syncSummary.errors.length > 0;

	const opaLabel =
		oracleResult.verdict === 'compliant'
			? 'OPA ✓ Conforme'
			: oracleResult.verdict === 'violated'
				? `OPA ❌ ${oracleResult.violations.length} violation(s)`
				: 'OPA ⚠ Incomplet';

	const message = `Hydratation globale projet (${targetSubjects.length} sujet(s) L3/L4, ${mergedBindings.length} feuille(s)) · ${opaLabel} · Nautobot : ${syncSummary.locationsSynced ?? 0} DC(s), ${syncSummary.racksSynced ?? 0} rack(s), ${syncSummary.devicesSynced} équipement(s), ${syncSummary.errors.length} erreur(s)${
		ipfmSummary ? ` · IPFM : ${ipfmSynced ? 'importé' : 'hors ligne/erreur'}` : ''
	}.`;

	return {
		success: !hasErrors,
		projectId,
		subjectsEvaluatedCount: targetSubjects.length,
		decidedSubjectsCount: decidedSubjects.length,
		subjectIds: targetSubjects.map((s) => s.id),
		mergedBindingsCount: mergedBindings.length,
		oracleResult,
		nautobotSynced,
		nautobotSyncSummary: syncSummary,
		ipfmSynced,
		ipfmSyncSummary: ipfmSummary,
		armEnvelope,
		hydratedInventory: consolidatedHydration,
		message
	};
}
