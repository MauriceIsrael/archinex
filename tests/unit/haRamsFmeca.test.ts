import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluateHaRamsFmeca } from '$lib/domain/edp/haRamsFmeca';
import { buildPlannedDcimAndIpamAxes } from '$lib/server/edp/plannedDcimIpamBuilder';
import { buildArmEnvelopeFromHydrated } from '$lib/server/edp/ipfmSync';
import type { MultiAxisHydratedInventory } from '$lib/server/edp/refinementCoverage';

describe('evaluateHaRamsFmeca — Étude RAMS / FMECA & Haute Disponibilité', () => {
	it('valide une topologie multi-DC sans SPOF (2N, ToR pair, FW HA, HAProxy, GLB, Hot-Spare, Quorum RF=3)', () => {
		const axes = buildPlannedDcimAndIpamAxes({
			datacenters: ['dc1', 'dc2'],
			powerFeeds: ['feed-a', 'feed-b'],
			nautobotDevices: [{ name: 'srv-01', interfaces: [{ name: 'eth0', type: 'data' }] }],
			resolvedComponentsByDc: { dc1: [], dc2: [] },
			securityZones: [{ zone_id: 'zone-core' }],
			torUplinksPerRack: 2,
			underlayProtocol: 'ebgp',
			overlayProtocol: 'evpn-vxlan',
			isCapacitySizing: false
		});

		const report = evaluateHaRamsFmeca({
			datacenters: ['dc1', 'dc2'],
			powerFeeds: ['feed-a', 'feed-b'],
			torUplinksPerRack: 2,
			plannedNetworkDevices: axes.planned_network_devices,
			computeDevicesCount: 1,
			securityZonesCount: 1,
			storageReplicationFactor: 3,
			drpWitnessSitePresent: true,
			slaTargetPercent: 99.99
		});

		expect(report.spof_count).toBe(0);
		expect(report.sla_met).toBe(true);
		expect(report.estimated_availability_percent).toBeGreaterThanOrEqual(99.99);
		expect(report.topology.local_redundancy.haproxy_local_lb).toBe(true);
		expect(report.topology.local_redundancy.firewall_ha_pair).toBe(true);
		expect(report.topology.local_redundancy.hot_spares_per_dc).toBe(1);
		expect(report.topology.geo_redundancy.glb_enabled).toBe(true);
		expect(report.fmeca_matrix.every((m) => m.status === 'mitigated')).toBe(true);
	});

	it('détecte tous les SPOF critiques HW / Réseau / LB / GLB / MDW quand la redondance est absente', () => {
		const report = evaluateHaRamsFmeca({
			datacenters: ['dc1', 'dc2'],
			powerFeeds: ['feed-a'],
			torUplinksPerRack: 1,
			plannedNetworkDevices: [
				{ name: 'fw-dc1-01', role: 'firewall', datacenter: 'dc1' }
			],
			computeDevicesCount: 2,
			securityZonesCount: 1,
			storageReplicationFactor: 1,
			drpWitnessSitePresent: false,
			slaTargetPercent: 99.99
		});

		expect(report.sla_met).toBe(false);
		expect(report.spof_count).toBe(7);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-HW-PSU'))).toBe(true);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-HW-SPARE'))).toBe(true);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-NET-TOR'))).toBe(true);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-NET-FW'))).toBe(true);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-NET-HAPROXY'))).toBe(true);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-NET-GLB'))).toBe(true);
		expect(report.critical_spofs.some((s) => s.includes('FMECA-MDW-QUORUM'))).toBe(true);
	});

	it('projette les paires HA (HAProxy, Firewall, GLB) dans les RedundancyGroups et serviceEndpoints IPFM', () => {
		const axes = buildPlannedDcimAndIpamAxes({
			datacenters: ['dc1', 'dc2'],
			powerFeeds: ['feed-a', 'feed-b'],
			nautobotDevices: [{ name: 'srv-01', interfaces: [{ name: 'eth0', type: 'data' }] }],
			resolvedComponentsByDc: { dc1: [], dc2: [] },
			securityZones: [{ zone_id: 'zone-core' }],
			torUplinksPerRack: 2,
			underlayProtocol: 'ebgp',
			overlayProtocol: 'evpn-vxlan',
			isCapacitySizing: false
		});

		const hydrated = {
			nautobot_planned_devices: [{ name: 'srv-01', datacenter: 'dc1', rack: 'rack-dc1-01' }],
			planned_racks: axes.planned_racks,
			planned_network_devices: axes.planned_network_devices,
			planned_cables: axes.planned_cables,
			k8s_manifests: [],
			security_zones: [{ zone_id: 'zone-core' }],
			oob_segments: [],
			environments: [{ env: 'PROD', name: 'Production' }],
			power_feeds: ['feed-a', 'feed-b'],
			coveredDomains: ['compute', 'network', 'security'],
			resolved_components_by_dc: { dc1: [], dc2: [] }
		} as unknown as MultiAxisHydratedInventory;

		const data = buildArmEnvelopeFromHydrated(hydrated, { subjectId: 'sub_ha' }).data as any;
		expect(data.redundancyGroups.some((rg: any) => rg.architectureRef.includes('rg-haproxy-dc1'))).toBe(true);
		expect(data.redundancyGroups.some((rg: any) => rg.architectureRef.includes('rg-firewall-dc1') && rg.mode === 'active-standby')).toBe(true);
		expect(data.redundancyGroups.some((rg: any) => rg.architectureRef.includes('rg-glb-'))).toBe(true);
		expect(data.serviceEndpoints.some((ep: any) => ep.kind === 'vip-load-balancer')).toBe(true);
		expect(data.serviceEndpoints.some((ep: any) => ep.kind === 'geo-load-balancer')).toBe(true);
	});

	it('expose la vue RAMS / FMECA en Phase 4 (compact) et en Phase 5 (complète)', () => {
		const p4 = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/Phase4RefinementHub.svelte'),
			'utf-8'
		);
		const p5 = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/Phase5ConsolidationHub.svelte'),
			'utf-8'
		);
		expect(p4).toContain('<HaRamsFmecaView');
		expect(p5).toContain('<HaRamsFmecaView');
		expect(p5).toContain('data-testid="phase5-jump-ha-rams-btn"');
	});
});
