import { describe, it, expect } from 'vitest';
import { buildPlannedDcimAndIpamAxes } from '$lib/server/edp/plannedDcimIpamBuilder';
import type { ResolvedComponentInstance } from '$lib/domain/edp/componentCatalog';

describe('buildPlannedDcimAndIpamAxes', () => {
	it('génère les 3 axes planifiés (racks + câbles, équipements réseau/sécurité, IPAM/BGP) avec status Planned', () => {
		const servers: Array<Record<string, unknown>> = [
			{
				name: 'srv-01',
				interfaces: [
					{ name: 'oob0', type: 'management' },
					{ name: 'eth0', type: 'data' },
					{ name: 'eth1', type: 'data' }
				]
			},
			{
				name: 'srv-02',
				interfaces: [
					{ name: 'oob0', type: 'management' },
					{ name: 'eth0', type: 'data' },
					{ name: 'eth1', type: 'data' }
				]
			}
		];

		const resolvedByDc: Record<string, ResolvedComponentInstance[]> = {
			dc1: [{ name: 'hsm-kms' } as ResolvedComponentInstance],
			dc2: [{ name: 'bastion-admin' } as ResolvedComponentInstance]
		};

		const result = buildPlannedDcimAndIpamAxes({
			datacenters: ['dc1', 'dc2'],
			powerFeeds: ['feed-a', 'feed-b'],
			nautobotDevices: servers,
			resolvedComponentsByDc: resolvedByDc,
			securityZones: [{ zone_id: 'zone-core' }],
			torUplinksPerRack: 2,
			underlayProtocol: 'ebgp',
			overlayProtocol: 'evpn-vxlan',
			isCapacitySizing: false
		});

		// Racks
		expect(result.planned_racks).toHaveLength(2);
		expect(result.planned_racks.every((r) => r.status === 'Planned')).toBe(true);
		expect(servers[0].datacenter).toBe('dc1');
		expect(servers[1].datacenter).toBe('dc2');
		expect(servers[0].rack).toBe('rack-dc1-01');
		expect(servers[1].rack).toBe('rack-dc2-01');

		// Équipements réseau & sécurité (par DC : 1 spine + 2 leaf + 1 oob-sw + 1 fw + 1 composant transverse)
		expect(result.planned_network_devices.length).toBeGreaterThanOrEqual(12);
		expect(result.planned_network_devices.every((d) => d.status === 'Planned')).toBe(true);
		expect(result.planned_network_devices.some((d) => d.role === 'firewall')).toBe(true);
		expect(result.planned_network_devices.some((d) => d.role === 'hsm')).toBe(true);
		expect(result.planned_network_devices.some((d) => d.role === 'bastion')).toBe(true);

		// Câbles (4 leaf-spine + 2 oob + 4 data = 10 câbles)
		expect(result.planned_cables).toHaveLength(10);
		expect(result.planned_cables.every((c) => c.status === 'Planned')).toBe(true);

		// IPAM & BGP/ASN
		expect(result.planned_ipam_plan.rir_name).toBe('RFC1918-Private');
		expect(result.planned_ipam_plan.asns.map((a) => a.asn)).toEqual([65100, 65101]);
		expect(result.planned_ipam_plan.prefixes.length).toBe(10);
	});

	it('diffère les IPs nominales sur les équipements réseau en mode capacity_sizing', () => {
		const result = buildPlannedDcimAndIpamAxes({
			datacenters: ['dc1'],
			powerFeeds: ['feed-a'],
			nautobotDevices: [],
			resolvedComponentsByDc: { dc1: [] },
			securityZones: [],
			torUplinksPerRack: 1,
			underlayProtocol: 'ebgp',
			overlayProtocol: 'evpn-vxlan',
			isCapacitySizing: true
		});

		const allIfaces = result.planned_network_devices.flatMap((d) => d.interfaces);
		expect(allIfaces.every((i) => i.ip === undefined)).toBe(true);
	});
});
