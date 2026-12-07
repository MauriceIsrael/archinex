import { describe, it, expect, vi, afterEach } from 'vitest';
import { syncHydratedInventoryToNautobot } from '$lib/server/edp/nautobotSync';
import type { MultiAxisHydratedInventory } from '$lib/server/edp/refinementCoverage';

describe('syncHydratedInventoryToNautobot — Datacenters (dcim.location)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('crée les LocationType et Locations des datacenters sur un Nautobot vierge et y rattache chaque serveur', async () => {
		const createdObjects: Array<{ url: string; body: any }> = [];
		let idSeq = 1;

		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = (init?.method || 'GET').toUpperCase();

			if (url.includes('/api/status/')) {
				return new Response(JSON.stringify({ nautobot_version: '3.0.0' }), { status: 200 });
			}
			if (url.includes('/api/extras/statuses/')) {
				return new Response(
					JSON.stringify({
						results: [
							{ id: 'status-planned', name: 'Planned', content_types: ['dcim.device'] },
							{ id: 'status-active', name: 'Active', content_types: ['dcim.device'] }
						]
					}),
					{ status: 200 }
				);
			}
			// Nautobot vierge : aucune Location existante initialement
			if (url.includes('/api/dcim/locations/?limit=10')) {
				return new Response(JSON.stringify({ results: [] }), { status: 200 });
			}

			if (method === 'GET') {
				return new Response(JSON.stringify({ results: [] }), { status: 200 });
			}

			if (method === 'POST') {
				const body = init?.body ? JSON.parse(String(init.body)) : {};
				createdObjects.push({ url, body });
				const newId = `nb-${idSeq++}-${body.name || body.model || 'obj'}`;
				return new Response(JSON.stringify({ id: newId, ...body }), { status: 201 });
			}

			return new Response(JSON.stringify({}), { status: 200 });
		});

		vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

		const inventory = {
			nautobot_planned_devices: [
				{
					name: 'srv-compute-01',
					device_type: 'PowerEdge R750',
					datacenter: 'dc1',
					security_zones: ['zone-core']
				},
				{
					name: 'srv-compute-02',
					device_type: 'PowerEdge R750',
					datacenter: 'dc2',
					security_zones: ['zone-core']
				}
			],
			k8s_manifests: [],
			security_zones: [],
			oob_segments: [],
			environments: [],
			power_feeds: [],
			coveredDomains: ['compute'],
			resolved_components_by_dc: {
				dc1: [],
				dc2: []
			}
		} as unknown as MultiAxisHydratedInventory;

		const summary = await syncHydratedInventoryToNautobot(inventory, {
			baseUrl: 'http://nautobot.test',
			token: 'test-token',
			projectScope: 'proj-dc'
		});

		expect(summary.reachable).toBe(true);
		expect(summary.locationsSynced).toBe(2);
		expect(summary.devicesSynced).toBe(2);

		const locationPosts = createdObjects.filter((c) => c.url.endsWith('/api/dcim/locations/'));
		expect(locationPosts.map((l) => l.body.name)).toEqual(['proj-dc--dc1', 'proj-dc--dc2']);

		const devicePosts = createdObjects.filter((c) => c.url.endsWith('/api/dcim/devices/'));
		expect(devicePosts).toHaveLength(2);
		expect(devicePosts[0].body.location).toContain('proj-dc--dc1');
		expect(devicePosts[1].body.location).toContain('proj-dc--dc2');
	});

	it('synchronise les racks, équipements réseau, câbles et plan IPAM/ASN en statut Planned', async () => {
		const createdObjects: Array<{ url: string; body: any }> = [];
		let idSeq = 1;

		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = (init?.method || 'GET').toUpperCase();

			if (url.includes('/api/status/')) {
				return new Response(JSON.stringify({ nautobot_version: '3.0.0' }), { status: 200 });
			}
			if (url.includes('/api/extras/statuses/')) {
				return new Response(
					JSON.stringify({
						results: [
							{ id: 'status-planned', name: 'Planned', content_types: ['dcim.device'] },
							{ id: 'status-active', name: 'Active', content_types: ['dcim.device'] }
						]
					}),
					{ status: 200 }
				);
			}
			if (method === 'GET') {
				return new Response(JSON.stringify({ results: [] }), { status: 200 });
			}
			if (method === 'POST') {
				const body = init?.body ? JSON.parse(String(init.body)) : {};
				createdObjects.push({ url, body });
				const newId = `nb-${idSeq++}-${body.name || body.asn || body.prefix || body.label || 'obj'}`;
				return new Response(JSON.stringify({ id: newId, ...body }), { status: 201 });
			}
			return new Response(JSON.stringify({}), { status: 200 });
		});

		const inventory = {
			nautobot_planned_devices: [
				{
					name: 'srv-01',
					device_type: 'PowerEdge R750',
					datacenter: 'dc1',
					rack: 'rack-dc1-01',
					interfaces: [
						{ name: 'oob0', type: 'management' },
						{ name: 'eth0', type: 'data' }
					]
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
			planned_ipam_plan: {
				rir_name: 'RFC1918-Private',
				asns: [{ asn: 65100, datacenter: 'dc1', description: 'ASN DC1' }],
				prefixes: [
					{
						prefix: '10.16.20.0/24',
						role: 'compute-workload',
						datacenter: 'dc1',
						description: 'Pool Compute DC1'
					}
				]
			},
			k8s_manifests: [],
			security_zones: [],
			oob_segments: [],
			environments: [],
			power_feeds: ['feed-a'],
			coveredDomains: ['compute', 'network'],
			resolved_components_by_dc: { dc1: [] }
		} as unknown as MultiAxisHydratedInventory;

		const summary = await syncHydratedInventoryToNautobot(inventory, {
			baseUrl: 'http://nautobot.test',
			token: 'test-token',
			projectScope: 'proj-axes',
			fetchImpl: fetchMock as unknown as typeof fetch
		});

		expect(summary.racksSynced).toBe(1);
		expect(summary.networkDevicesSynced).toBe(1);
		expect(summary.cablesSynced).toBe(1);
		expect(summary.asnsSynced).toBe(1);
		expect(summary.prefixesSynced).toBe(1);

		const rackPost = createdObjects.find((c) => c.url.endsWith('/api/dcim/racks/'));
		expect(rackPost?.body.status).toBe('status-planned');

		const cablePost = createdObjects.find((c) => c.url.endsWith('/api/dcim/cables/'));
		expect(cablePost?.body.status).toBe('status-planned');
		expect(cablePost?.body.a_terminations[0].object_type).toBe('dcim.interface');
		expect(cablePost?.body.b_terminations[0].object_type).toBe('dcim.interface');

		const prefixPost = createdObjects.find((c) => c.url.endsWith('/api/ipam/prefixes/'));
		expect(prefixPost?.body.status).toBe('status-planned');
		expect(prefixPost?.body.prefix).toBe('10.16.20.0/24');
		expect(summary.errors).toEqual([]);
	});

	it('attribue un RD déterministe et distinct par VRF de zone pour éviter les collisions (namespace, rd) dans Nautobot', async () => {
		const { deterministicVrfRd } = await import('$lib/server/edp/oobVrfReconciliation');
		const rd1 = deterministicVrfRd(65001, 'proj-a--vrf-wallix_pam');
		const rd2 = deterministicVrfRd(65001, 'proj-a--vrf-core');
		expect(rd1).toMatch(/^65001:\d+$/);
		expect(rd2).toMatch(/^65001:\d+$/);
		expect(rd1).not.toBe(rd2);
		expect(deterministicVrfRd(65001, 'proj-a--vrf-wallix_pam')).toBe(rd1);
	});
});
