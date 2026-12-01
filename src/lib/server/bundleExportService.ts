import { prisma } from '$lib/server/prisma';
import type { EngagementBundle, ConfidentialityLevel } from '$lib/domain/engagementBundle';
import { verifyEngagementBundle } from '$lib/domain/bundleVerifier';
import { assembleEngagementBundle, sanitizeHandle, type AssemblyInput, type AssemblyStatement } from '$lib/domain/bundleAssembly';
import type { SnapshotRef } from '$lib/domain/freezeExport';
import { listRequirementSources, toAssemblySources } from '$lib/server/projects/requirementsDb';
import { loadProjectComponentCatalog } from '$lib/server/edp/componentCatalogRepository';
import { parseDecisionComplianceCheck } from '$lib/server/projects/arbitrationDb';

export interface ExportBundleResult {
	bundle: EngagementBundle;
	snapshotRef: SnapshotRef;
}

export interface ExportBundleOptions {
	projectId: string;
	confidentiality: ConfidentialityLevel;
	actorHandle: string;
	sourceRevision?: string;
	now?: Date;
}

/**
 * Service serveur pour exporter et sceller un dossier d'engagement (Lots A16-A17).
 */
export async function exportEngagementBundle(
	options: ExportBundleOptions
): Promise<ExportBundleResult> {
	if (!options.confidentiality) {
		throw new Error(
			'CONFIDENTIALITY_REQUIRED: Le niveau de confidentialité (public, internal, confidential, secret) est obligatoire.'
		);
	}

	// 1. Lecture de l'état stocké (aucune interprétation ici : l'assemblage est une fonction pure)
	const project = await prisma.project.findUnique({
		where: { id: options.projectId },
		include: {
			subjects: { include: { decision: true, questions: true, options: true } },
			statements: true
		}
	});

	if (!project || project.status === 'deleted') {
		throw new Error(`NOT_FOUND: Projet '${options.projectId}' introuvable.`);
	}
	const title = project.title;

	const sources = project ? await listRequirementSources(project.id) : [];
	const now = options.now ?? new Date();
	const actorHandle = sanitizeHandle(options.actorHandle);

	const baseStatements: AssemblyStatement[] = (project?.statements ?? []).map((st) => ({
		id: st.id,
		subjectId: st.subjectId,
		subjectRef: st.subjectRef,
		predicate: st.predicate,
		value: st.value,
		unit: st.unit,
		productionMode: st.productionMode,
		author: st.author,
		createdAt: st.createdAt,
		confidence: st.confidence,
		status: st.status,
		basedOn: parseJsonArray<string>(st.basedOn)
	}));

	// Enrichissement déterministe avec les composants logiques instanciés du projet (Phase 4/5)
	const firstSubject = project?.subjects?.[0];
	if (firstSubject) {
		try {
			const catalogBundle = loadProjectComponentCatalog(options.projectId);
			const existingStmtIds = new Set(baseStatements.map((s) => s.id));
			const anchorDate = firstSubject.decision?.decidedAt ?? project?.createdAt ?? new Date('2026-01-01T00:00:00.000Z');
			for (const comp of catalogBundle.components) {
				if (comp.metadata.status === 'inactive') continue;
				const stmtId = `STMT-CATALOG-${comp.metadata.name.toUpperCase()}`;
				if (existingStmtIds.has(stmtId)) continue;
				existingStmtIds.add(stmtId);
				baseStatements.push({
					id: stmtId,
					subjectId: firstSubject.id,
					subjectRef: comp.metadata.name,
					predicate: 'instantiates_logical_component',
					value: `${comp.metadata.displayName || comp.metadata.name} (tenant=${comp.metadata.tenant}, status=planned)`,
					unit: null,
					productionMode: 'human-authored',
					author: actorHandle,
					createdAt: anchorDate,
					confidence: 'verified',
					status: 'active',
					basedOn: []
				});
			}
		} catch {
			// Non bloquant si aucun catalogue personnalisé n'est persisté sur disque
		}
	}

	// 2. Assemblage déterministe du dossier (même état stocké = même sceau)
	const input: AssemblyInput = {
		project: { id: options.projectId, title },
		confidentiality: options.confidentiality,
		sourceRevision: options.sourceRevision,
		now,
		sources: toAssemblySources(sources),
		subjects: (project?.subjects ?? []).map((s) => ({
			id: s.id,
			sectionRef: s.sectionRef,
			name: s.name,
			domain: s.domain,
			maturityLevel: s.maturityLevel,
			requirementRefs: parseJsonArray<string>(s.requirementRefs),
			decision: s.decision
				? {
						id: s.decision.id,
						retainedOptionId: s.decision.retainedOptionId,
						rejected: parseJsonArray<{ optionId: string; reason: string }>(s.decision.rejected),
						rationale: s.decision.rationale,
						complianceStatus: resolveCompliancePosition(s.decision).status,
						complianceRationale: resolveCompliancePosition(s.decision).rationale,
						complianceCheck: parseDecisionComplianceCheck(s.decision.complianceCheck) ?? null,
						arbiterId: s.decision.arbiterId,
						decidedAt: s.decision.decidedAt
					}
				: null,
			options: s.options.map((o) => ({ id: o.id, title: o.title })),
			questions: s.questions.map((q) => ({ id: q.id, text: q.text, blocking: q.blocking, status: q.status }))
		})),
		statements: baseStatements
	};

	const bundle = assembleEngagementBundle(input);

	// 4. Vérification stricte
	const problems = verifyEngagementBundle(bundle);
	if (problems.length > 0) {
		const details = problems.map((p) => `[${p.code}] ${p.path}: ${p.message}`).join(' ; ');
		const error = new Error(`BUNDLE_VERIFICATION_FAILED: ${details}`);
		(error as unknown as Record<string, unknown>).problems = problems;
		throw error;
	}

	// 5. Enregistrement immuable dans l'historique d'audit (DomainEvent)
	try {
		await prisma.domainEvent.create({
			data: {
				projectId: options.projectId,
				entityType: 'bundle_export',
				entityId: bundle.snapshotId,
				type: 'BUNDLE_EXPORTED',
				payload: JSON.stringify({
					snapshotId: bundle.snapshotId,
					checksum: bundle.checksum,
					isProvisional: bundle.data.is_provisional,
					confidentiality: options.confidentiality,
					exportedBy: actorHandle
				}),
				actorId: actorHandle,
				actorRole: 'lead_architect',
				productionMode: 'human-authored'
			}
		});
	} catch (e) {
		console.warn('[BundleExport] Erreur lors de l enregistrement de l événement DomainEvent:', e);
	}

	const snapshotRef: SnapshotRef = {
		sourceSystem: 'archinex',
		snapshotId: bundle.snapshotId,
		checksum: bundle.checksum,
		producedAt: bundle.createdAt
	};

	return { bundle, snapshotRef };
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
	try {
		const v = JSON.parse(raw || '[]');
		return Array.isArray(v) ? (v as T[]) : [];
	} catch {
		return [];
	}
}

function resolveCompliancePosition(decision: {
	acceptedViolations?: string | null;
	complianceStatus?: string | null;
	complianceRationale?: string | null;
}): {
	status: 'Compliant' | 'Partially compliant' | 'Non-compliant' | 'Provisional';
	rationale?: string;
} {
	const legacy = extractCompliancePosition(decision.acceptedViolations);
	const dedicatedStatus = decision.complianceStatus as
		| 'Compliant'
		| 'Partially compliant'
		| 'Non-compliant'
		| undefined;
	if (dedicatedStatus) {
		// Si une ancienne ligne non migrée contient encore un marqueur explicite différent du défaut 'Compliant', respecter le marqueur legacy.
		const list = parseJsonArray<{ typedId: string; justification: string }>(decision.acceptedViolations);
		const hasLegacyMarker = list.some((v) => v.typedId.startsWith('COMPLIANCE_STATUS:'));
		if (hasLegacyMarker && dedicatedStatus === 'Compliant' && legacy.status !== 'Compliant') {
			return legacy;
		}
		return {
			status: dedicatedStatus,
			rationale: decision.complianceRationale || legacy.rationale
		};
	}
	return legacy;
}

function extractCompliancePosition(rawAcceptedViolations: string | null | undefined): {
	status: 'Compliant' | 'Partially compliant' | 'Non-compliant' | 'Provisional';
	rationale?: string;
} {
	const list = parseJsonArray<{ typedId: string; justification: string }>(rawAcceptedViolations);
	const entry = list.find((v) => v.typedId.startsWith('COMPLIANCE_STATUS:'));
	if (entry) {
		const status = entry.typedId.replace('COMPLIANCE_STATUS:', '') as
			| 'Compliant'
			| 'Partially compliant'
			| 'Non-compliant';
		return {
			status,
			rationale: entry.justification || undefined
		};
	}
	const realViolations = list.filter((v) => !v.typedId.startsWith('COMPLIANCE_STATUS:'));
	if (realViolations.length > 0) {
		return {
			status: 'Partially compliant',
			rationale: realViolations.map((v) => `${v.typedId}: ${v.justification}`).join(' ; ')
		};
	}
	return {
		status: 'Compliant',
		rationale: undefined
	};
}

