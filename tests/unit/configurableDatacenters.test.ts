import { describe, it, expect } from 'vitest';
import { loadOntologyCatalog } from '$lib/server/edp/ontologyClient';
import { composeMultiAxisHydration } from '$lib/server/edp/refinementCoverage';

describe('composeMultiAxisHydration — Datacenters configurables par projet', () => {
	const sampleBindings = [
		{ urn: 'urn:archinex:ontology:compute:cnf_sriov_dpdk', revision: 1 },
		{ urn: 'urn:archinex:ontology:security:zone:oam', revision: 1 }
	];

	it('respecte datacentersCount = 3 en générant 3 DCs, 3 racks, 3 ASNs et la topologie HA multi-DC', async () => {
		const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
		const hydrated = composeMultiAxisHydration('sub_dc_3', sampleBindings, catalog, {
			datacentersCount: 3
		});

		expect(hydrated.capacity_summary?.datacenters_count).toBe(3);
		expect(hydrated.planned_racks?.map((r) => r.datacenter)).toEqual(['dc1', 'dc2', 'dc3']);
		expect(hydrated.planned_ipam_plan?.asns.map((a) => a.asn)).toEqual([65100, 65101, 65102]);
		expect(
			(hydrated.sylva_workload_cluster_values as any)?.spec?.ha_resilience?.topology_spread_inter_dc
		).toBe(true);
		expect(hydrated.ha_rams?.topology.geo_redundancy.mode).toBe('3dc-active');
	});

	it('respecte une liste explicite de noms de datacenters (ex. par1, mrs1)', async () => {
		const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
		const hydrated = composeMultiAxisHydration('sub_dc_named', sampleBindings, catalog, {
			datacenters: ['par1', 'mrs1']
		});

		expect(hydrated.capacity_summary?.datacenters_count).toBe(2);
		expect(hydrated.planned_racks?.map((r) => r.name)).toEqual(['rack-par1-01', 'rack-mrs1-01']);
	});

	it('respecte datacentersCount = 1 (single-dc) sans GLB', async () => {
		const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
		const hydrated = composeMultiAxisHydration('sub_dc_1', sampleBindings, catalog, {
			datacentersCount: 1
		});

		expect(hydrated.capacity_summary?.datacenters_count).toBe(1);
		expect(hydrated.planned_racks).toHaveLength(1);
		expect(hydrated.planned_network_devices?.some((d) => d.role === 'glb')).toBe(false);
		expect(hydrated.ha_rams?.topology.geo_redundancy.mode).toBe('single-dc');
	});
});
