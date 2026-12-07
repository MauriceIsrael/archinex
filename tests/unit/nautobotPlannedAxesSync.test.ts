import { describe, it, expect, vi } from 'vitest';
import {
	syncPlannedRacksToNautobot,
	syncPlannedNetworkCablesAndIpam
} from '$lib/server/edp/nautobotPlannedAxesSync';
import type { MultiAxisHydratedInventory } from '$lib/server/edp/refinementCoverageTypes';

describe('nautobotPlannedAxesSync', () => {
	it('synchronise racks, équipements réseau (sans écraser le fabricant), câbles et IPAM/BGP', async () => {
		const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
		let seq = 1;

		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input));
			const method = (init?.method || 'GET').toUpperCase();
			const body = init?.body ? JSON.parse(String(init.body)) : undefined;
			calls.push({ method, path: url.pathname + url.search, body });

			if (method === 'GET' && url.pathname === '/api/dcim/manufacturers/') {
				return new Response(
					JSON.stringify({ results: [{ id: 'mfr-dell', name: 'Dell', description: 'Dell Technologies' }] }),
					{ status: 200 }
				);
			}
			if (method === 'GET') {
				return new Response(JSON.stringify({ results: [] }), { status: 200 });
			}
			if (method === 'POST') {
				return new Response(JSON.stringify({ id: `nb-${seq++}`, ...body }), { status: 201 });
			}
			return new Response(JSON.stringify({}), { status: 200 });
		});

		const hydrated = {
			nautobot_planned_devices: [],
			planned_racks: [
				{ name: 'rack-dc1-01', datacenter: 'dc1', u_height: 42, role: 'compute', power_feeds: ['feed-a'], status: 'Planned' }
			],
			planned_network_devices: [
				{
					name: 'leaf-dc1-01',
					role: 'leaf',
					manufacturer: 'Dell',
					model: 'S5248F-ON',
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
					label: 'c-01',
					status: 'Planned'
				}
			],
			planned_ipam_plan: {
				rir_name: 'RFC1918',
				asns: [{ asn: 65100, datacenter: 'dc1', description: 'ASN DC1' }],
				prefixes: [{ prefix: '10.20.0.0/24', role: 'workload', datacenter: 'dc1', description: 'Pool' }]
			},
			k8s_manifests: [],
			security_zones: [],
			oob_segments: [],
			environments: [],
			power_feeds: [],
			coveredDomains: [],
			resolved_components_by_dc: {}
		} as unknown as MultiAxisHydratedInventory;

		const summary: Record<string, any> = { errors: [], devicesSynced: 0, prefixesSynced: 0 };
		const clientOpts = { baseUrl: 'http://nautobot.test', token: 'tok', fetchImpl: fetchMock as unknown as typeof fetch };
		const locationIdByDc = new Map([['dc1', 'loc-dc1']]);
		const rackIdMap = new Map<string, string>();
		const deviceIdMap = new Map<string, string>([['srv-01', 'dev-srv-01']]);
		const interfaceIdMap = new Map<string, string>([['srv-01::eth0', 'if-srv-01-eth0']]);
		const withProjectTags = (tags?: Array<{ name: string }>) => [...(tags || []), { name: 'archinex-project:p1' }];

		await syncPlannedRacksToNautobot({
			hydrated,
			clientOpts,
			summary: summary as any,
			scope: 'p1',
			statusPlanned: 'st-planned',
			defaultLocationId: 'loc-dc1',
			locationIdByDc,
			rackIdMap,
			withProjectTags
		});

		await syncPlannedNetworkCablesAndIpam({
			hydrated,
			clientOpts,
			summary: summary as any,
			scope: 'p1',
			statusPlanned: 'st-planned',
			defaultNamespaceId: 'ns-global',
			pivotTenantUuid: 'ten-1',
			defaultLocationId: 'loc-dc1',
			locationIdByDc,
			rackIdMap,
			deviceIdMap,
			interfaceIdMap,
			vrfIdMap: new Map(),
			syncedPrefixes: new Set(),
			clauseTags: [],
			withProjectTags,
			ensureZoneTag: async (z) => ({ name: z, id: 'tag-zone' }),
			ensurePlatform: async () => 'plat-1',
			syncDeviceInterfacesAndIps: async (devId, devName, ifaces, _z, _p, logicalDeviceName) => {
				for (const iface of ifaces) {
					interfaceIdMap.set(`${devName}::${iface.name}`, `if-${devId}-${iface.name}`);
					if (logicalDeviceName) {
						interfaceIdMap.set(`${logicalDeviceName}::${iface.name}`, `if-${devId}-${iface.name}`);
					}
				}
			}
		});

		expect(summary.errors).toEqual([]);
		expect(summary.racksSynced).toBe(1);
		expect(summary.networkDevicesSynced).toBe(1);
		expect(summary.cablesSynced).toBe(1);
		expect(summary.asnsSynced).toBe(1);
		expect(summary.prefixesSynced).toBe(1);
		expect(calls.some((c) => c.method === 'PATCH' && c.path.includes('/api/dcim/manufacturers/'))).toBe(false);
	});
});
