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

		const inventory: MultiAxisHydratedInventory = {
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
		};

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
});
