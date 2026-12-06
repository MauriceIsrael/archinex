import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mergeProjectSubjectBindings } from '$lib/server/edp/projectWideHydration';

describe('projectWideHydration — Agrégation multi-sujets L3/L4', () => {
	it('fusionne sans doublon les bindings ontologiques de plusieurs sujets en conservant la révision la plus élevée', () => {
		const merged = mergeProjectSubjectBindings([
			[
				{ urn: 'urn:archinex:ontology:compute:cnf_sriov_dpdk', revision: 1 },
				{ urn: 'urn:archinex:ontology:security:zone:oam', revision: 1 }
			],
			[
				{ urn: 'urn:archinex:ontology:security:zone:oam', revision: 3 },
				{ urn: 'urn:archinex:ontology:security:zone:user_plane', revision: 1 }
			]
		]);

		expect(merged).toHaveLength(3);
		const oam = merged.find((b) => b.urn === 'urn:archinex:ontology:security:zone:oam');
		expect(oam?.revision).toBe(3);
	});

	it('expose le déclenchement de l’hydratation et évaluation OPA globale en Phase 4 et Phase 5', () => {
		const p4 = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/Phase4RefinementHub.svelte'),
			'utf-8'
		);
		const p5 = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/Phase5ConsolidationHub.svelte'),
			'utf-8'
		);
		expect(p4).toContain('data-testid="phase4-hydrate-project-btn"');
		expect(p4).toContain('data-testid="violated-subject-pointer-btn"');
		expect(p4).toContain('data-axis-urn={axis.axisUrn}');
		expect(p4).toContain('/edp/hydrate-project');
		expect(p5).toContain('data-testid="phase5-hydrate-project-btn"');
		expect(p5).toContain('/edp/hydrate-project');
	});
});
