import type { Statement } from '$lib/types/epistemic';
import type { TelegraphicDraft } from '$lib/domain/telegraphic';
import type { Decision, Option } from '$lib/domain/options';
import type { MaturitySubject } from '$lib/domain/maturityBoard';
import type { SealedSnapshot } from '$lib/domain/freezeExport';
import type { EngagementProfile } from '$lib/domain/engagements';
import {
	extractProjectionBlocks,
	generateMermaidDiagram,
	generateTargetArchitectureDiagram,
	generateDeploymentSequenceDiagram,
	generateStructurizrDSL,
	generateStructurizrVisualMermaid,
	generateC4xDSL,
	generateSysMLv2,
	generateSysMLVisualMermaid,
	generateConfigJSON,
	type ArchitectureProjectionPattern,
	type ProjectionContext
} from '$lib/domain/artifactProjections';
import {
	generatePetitesBriquesCanvas,
	generatePetitesBriquesYAML
} from '$lib/domain/petitesBriquesBridge';

export interface SubjectDecisionContext {
	decision: Decision | null;
	options: Option[];
}

export interface SubjectEdpContext {
	decisionSlots: any[];
	ontologyAxes: any[];
	clauses: any[];
	catalogComponents: any[];
}

export function buildProjectionContext(params: {
	subjectId: string;
	activeEngagement?: EngagementProfile;
	activeEngagementId: string;
	subject?: MaturitySubject;
	decisionContext?: SubjectDecisionContext;
	edpContext?: SubjectEdpContext;
	frozenSnapshot?: SealedSnapshot;
	detailedSpecText: string;
	resolvedPattern?: ArchitectureProjectionPattern;
}): ProjectionContext {
	const {
		activeEngagement: eng,
		activeEngagementId,
		subject,
		decisionContext,
		edpContext: edpCtx,
		frozenSnapshot,
		detailedSpecText,
		resolvedPattern
	} = params;

	const { decision, options = [] } = decisionContext ?? {};
	const baseRequirements = (subject?.requirement_ids || []).map((id) => ({
		clauseRef: id.split(':').pop() || id,
		title: id
	}));
	const clauseRequirements = (edpCtx?.clauses || []).map((c: any) => ({
		clauseRef: c.matchedRequirementId || c.clauseId || c.text,
		title: c.text || c.clauseId,
		axisUrn: c.matchedAxisUrn,
		status: c.status,
		matchedLeafTitle: c.matchedLeafTitle
	}));

	return {
		projectId: eng?.id || activeEngagementId || 'default-project',
		projectName: eng?.title || 'Engagement Archinex',
		enterpriseName: eng?.title || 'Organisation',
		actors: [],
		decision: decision
			? {
					retainedOptionId: decision.retainedOptionId,
					retainedOptionTitle:
						options.find((o) => o.id === decision.retainedOptionId)?.title ?? decision.retainedOptionId,
					rationale: decision.rationale,
					reversibility: decision.reversibility,
					decidedAt: decision.decidedAt,
					arbiterRole: decision.arbiterRole
				}
			: null,
		options: options.map((o) => ({ id: o.id, title: o.title, summary: o.summary, status: o.status })),
		requirements: clauseRequirements.length > 0 ? clauseRequirements : baseRequirements,
		decisionSlots: edpCtx?.decisionSlots,
		ontologyAxes: edpCtx?.ontologyAxes,
		catalogComponents: edpCtx?.catalogComponents,
		sealSha256: frozenSnapshot?.sealSha256,
		detailedSpecText,
		resolvedPattern
	};
}

export function computeSubjectProjections(
	subject: MaturitySubject,
	draft: TelegraphicDraft,
	allStatements: Statement[],
	context: ProjectionContext,
	sealedAt?: string
) {
	const sectionStatements = allStatements.filter(
		(s) => s.section === subject.section_ref || s.triplet.subject === subject.id
	);
	const pbCanvas = generatePetitesBriquesCanvas(subject, draft, sectionStatements, context);
	return {
		mermaid: generateMermaidDiagram(subject, draft, sectionStatements, context),
		targetArchitectureMermaid: generateTargetArchitectureDiagram(subject, draft, sectionStatements, context),
		deploymentSequenceMermaid: generateDeploymentSequenceDiagram(subject, draft, sectionStatements, context),
		structurizrDSL: generateStructurizrDSL(subject, draft, sectionStatements, context),
		structurizrVisual: generateStructurizrVisualMermaid(subject, draft, sectionStatements, context),
		c4xDSL: generateC4xDSL(subject, draft, sectionStatements, context),
		sysmlV2: generateSysMLv2(subject, draft, sectionStatements, context),
		sysmlVisual: generateSysMLVisualMermaid(subject, draft, sectionStatements, context),
		configJSON: generateConfigJSON(subject, draft, sectionStatements, sealedAt, context),
		petitesBriquesCanvas: pbCanvas,
		petitesBriquesYAML: generatePetitesBriquesYAML(pbCanvas),
		projectionBlocks: extractProjectionBlocks(subject, draft, sectionStatements, context)
	};
}

export function computeFocusedProjectionMermaid(
	subject: MaturitySubject,
	draft: TelegraphicDraft,
	allStatements: Statement[],
	context: ProjectionContext,
	kind: 'structurizr' | 'sysml',
	axisId?: string
): string {
	const sectionStatements = allStatements.filter(
		(s) => s.section === subject.section_ref || s.triplet.subject === subject.id
	);
	return kind === 'structurizr'
		? generateStructurizrVisualMermaid(subject, draft, sectionStatements, context, axisId)
		: generateSysMLVisualMermaid(subject, draft, sectionStatements, context, axisId);
}
