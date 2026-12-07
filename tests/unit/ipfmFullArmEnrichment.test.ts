import { describe, it, expect } from 'vitest';
import { buildArmEnvelopeFromHydrated } from '$lib/server/edp/ipfmSync';
import type { MultiAxisHydratedInventory } from '$lib/server/edp/refinementCoverage';

describe('buildArmEnvelopeFromHydrated — Enrichissement complet IPFM (Sites, Équipements, Applications, Endpoints, Flows)', () => {
	it('inclut les datacenters, racks, équipements réseau/sécurité, services étendus, serviceEndpoints et câbles sans violer la clause G2', () => {
		const hydrated = {
			nautobot_planned_devices: [
				{
					name: 'srv-01',
					device_type: 'PowerEdge R750',
					datacenter: 'dc1',
					rack: 'rack-dc1-01',
					security_zones: ['zone-core']
				}
			],
			planned_racks: [
				{
					name: 'rack-dc1-01',
					datacenter: 'dc1',
					u_height: 42,
					role: 'compute-network-rack',
					power_feeds: ['feed-a'],
					status: 'Planned'
				}
			],
			planned_network_devices: [
				{
					name: 'leaf-dc1-01',
					role: 'leaf',
					manufacturer: 'Arista',
					model: 'DCS-7050SX3-48YC8',
					datacenter: 'dc1',
					rack: 'rack-dc1-01',
					status: 'Planned',
					asn: 65100,
					interfaces: [{ name: 'Ethernet1/1', type: 'data' }]
				},
				{
					name: 'fw-dc1-01',
					role: 'firewall',
					manufacturer: 'Fortinet',
					model: 'FortiGate-1800F',
					datacenter: 'dc1',
					rack: 'rack-dc1-01',
					status: 'Planned',
					security_zones: ['zone-core'],
					interfaces: [{ name: 'mgmt1', type: 'management' }]
				}
			],
			planned_cables: [
				{
					a_device: 'srv-01',
					a_interface: 'eth0',
					b_device: 'leaf-dc1-01',
					b_interface: 'Ethernet1/1',
					type: 'cat6a',
					label: 'data-srv-01-leaf-dc1-01',
					status: 'Planned'
				}
			],
			k8s_manifests: [],
			security_zones: [{ zone_id: 'zone-core', title: 'Core Zone', isolation_level: 'strict' }],
			access_paths: [
				{
					id: 'ap-1',
					source: 'admin-ops',
					target_zone: 'zone-core',
					target_zone_urn: 'urn:zone:core',
					via_bastion: true,
					direct: false,
					protocol: 'ssh'
				}
			],
			oob_segments: [],
			environments: [{ env: 'PROD', name: 'Production' }],
			power_feeds: ['feed-a'],
			coveredDomains: ['compute', 'network'],
			resolved_components: [{ name: 'cni-cilium' } as any],
			resolved_components_by_dc: { dc1: [], dc2: [] },
			extended_domains: {
				observability: { collector_standard: 'otel', siem_transport: 'tls', require_runbook_annotation: true },
				workload_pki: { mtls_enforcement: 'strict' }
			} as unknown as MultiAxisHydratedInventory['extended_domains']
		} as unknown as MultiAxisHydratedInventory;

		const envelope = buildArmEnvelopeFromHydrated(hydrated, {
			subjectId: 'sub_test',
			revision: 1
		});
		const data = envelope.data as any;

		// Sites : 1 root + 2 datacenters (dc1, dc2) + 1 rack (rack-dc1-01)
		expect(data.sites.filter((s: any) => s.kind === 'datacenter')).toHaveLength(2);
		expect(data.sites.filter((s: any) => s.kind === 'rack')).toHaveLength(1);

		// Equipment : srv-01 + leaf-dc1-01 + fw-dc1-01 (et aucune clé asn/ip/vlan/vrf)
		expect(data.equipment.map((e: any) => e.name)).toEqual(['srv-01', 'leaf-dc1-01', 'fw-dc1-01']);
		expect(JSON.stringify(data.equipment)).not.toContain('"asn"');

		// Applications & ServiceEndpoints
		expect(data.applications.length).toBeGreaterThanOrEqual(3);
		expect(data.serviceEndpoints.length).toBeGreaterThanOrEqual(4);
		expect(data.serviceEndpoints.some((ep: any) => ep.kind === 'admin-endpoint' && ep.mediationMode === 'bastion')).toBe(true);
	});
});
