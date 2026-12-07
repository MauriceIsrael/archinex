import { describe, it, expect } from 'vitest';
import { sanitizeMermaidSvgForDocumentEngine } from '$lib/server/projects/mermaidServerRenderer';
import { buildDocumentEnginePayload } from '$lib/server/projects/documentEngineBridge';
import type { HldFragment } from '$lib/domain/hldFragment';

describe('Mermaid Server Renderer & HLD integration', () => {
	it('normalise les SVG Mermaid pour la politique d inertie Document Engine', () => {
		const raw = `<svg viewBox="-8 -8 816.4 412.2" width="100%"><style>@import url('https://x'); .node { font-family: "trebuchet ms", sans-serif; }</style><marker orient="auto-start-reverse"><path d="M0 0"/></marker><text font-family="Arial">OK<br/>Line</text></svg>`;
		const clean = sanitizeMermaidSvgForDocumentEngine(raw);

		expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"');
		expect(clean).not.toContain('@import');
		expect(clean).not.toContain('auto-start-reverse');
		expect(clean).toContain('orient="auto"');
		expect(clean).not.toContain('<br');
		expect(clean).toContain('font-family="Inter"');
		expect(clean).toContain('font-family: Inter');
		expect(clean).toContain('width="817" height="413"');
	});

	it('intègre les SVG Mermaid pré-rendus (architecture cible et séquence) dans authoredFigures', () => {
		const frag: HldFragment = {
			subjectId: 'sub-mmd-1',
			title: 'Interconnexion MNO',
			status: 'decided',
			statusLabel: 'Tranché',
			control: [{ label: 'Décideur', value: 'lead_architect' }],
			synthesis: { headline: 'OK', details: [] },
			context: { problem: 'Test', dependsOn: [] },
			requirements: { items: [], unresolvedRefs: [], dossierPresent: true },
			drivers: [],
			options: [],
			decision: {
				retained: 'SecGW',
				rationale: 'OK',
				yStatement: 'Retenu',
				reversibility: 'reversible'
			},
			consequences: { acceptedRisks: [], acceptedViolations: [], coverageWarnings: [] },
			openPoints: [],
			provenance: { modelProposedOptions: 0, humanOptions: 0, modelEvaluations: 0, humanEvaluations: 0 },
			targetArchitectureMermaid: 'flowchart TD\n  A-->B',
			deploymentSequenceMermaid: 'sequenceDiagram\n  A->>B: Hello',
			generatedAt: '2026-12-05T12:00:00.000Z'
		};

		const preRendered = new Map<string, string>([
			['mermaid-arch:sub-mmd-1', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50"/></svg>'],
			['mermaid-seq:sub-mmd-1', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50"/></svg>']
		]);

		const payload = buildDocumentEnginePayload(
			{
				projectId: 'proj-1',
				projectTitle: 'Proj 1',
				fragments: [frag],
				markdown: '',
				generatedAt: '2026-12-05T12:00:00.000Z'
			},
			{ preRenderedMermaidSvgs: preRendered }
		);

		const figIds = Object.keys(payload.authoredFigures ?? {});
		expect(figIds.some((id) => id.startsWith('fig-mmd-arch-'))).toBe(true);
		expect(figIds.some((id) => id.startsWith('fig-mmd-seq-'))).toBe(true);
	});
});
