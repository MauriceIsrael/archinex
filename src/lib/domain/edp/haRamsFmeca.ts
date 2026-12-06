export type HaLayer = 'HW' | 'Network' | 'MDW' | 'SW';

export interface HaTopologySpec {
	local_redundancy: {
		dual_psu: boolean;
		dual_nic_lacp: boolean;
		tor_pair: boolean;
		firewall_ha_pair: boolean;
		haproxy_local_lb: boolean;
		hot_spares_per_dc: number;
	};
	geo_redundancy: {
		mode: '3dc-active' | '2dc-witness' | '2dc-active-passive' | 'single-dc';
		glb_enabled: boolean;
		glb_protocol: 'dns-gslb' | 'bgp-anycast' | 'none';
		witness_present: boolean;
	};
	middleware_quorum: {
		storage_replication_factor: number;
		etcd_quorum_size: number;
	};
	software_resilience: {
		pod_disruption_budget: boolean;
		inter_rack_anti_affinity: boolean;
		inter_dc_topology_spread: boolean;
	};
}

export interface FmecaFailureMode {
	id: string;
	layer: HaLayer;
	failure_mode: string;
	effect: string;
	severity: number;
	occurrence: number;
	detectability: number;
	rpn: number;
	is_spof: boolean;
	mitigation: string;
	status: 'mitigated' | 'spof_risk';
}

export interface HaRamsReport {
	sla_target_percent: number;
	estimated_availability_percent: number;
	sla_met: boolean;
	spof_count: number;
	critical_spofs: string[];
	topology: HaTopologySpec;
	fmeca_matrix: FmecaFailureMode[];
}

export interface EvaluateHaRamsInput {
	datacenters: string[];
	powerFeeds: string[];
	torUplinksPerRack: number;
	plannedNetworkDevices: Array<{ role: string; datacenter: string; name: string }>;
	computeDevicesCount: number;
	securityZonesCount: number;
	storageReplicationFactor: number;
	drpWitnessSitePresent: boolean;
	slaTargetPercent?: number;
}

/**
 * Moteur déterministe d'analyse RAMS / FMECA (AMDEC) multi-couches (HW, Network, MDW, SW).
 * Détecte les SPOF, calcule les indices RPN (S × O × D) et estime la disponibilité composite.
 */
export function evaluateHaRamsFmeca(input: EvaluateHaRamsInput): HaRamsReport {
	const dcs = input.datacenters.length > 0 ? input.datacenters : ['dc1'];
	const slaTarget = input.slaTargetPercent ?? 99.99;

	const dualPsu = input.powerFeeds.length >= 2;
	const torPair = input.torUplinksPerRack >= 2;

	const fwCountsByDc = new Map<string, number>();
	const lbCountsByDc = new Map<string, number>();
	let totalHotSpares = 0;
	let glbCount = 0;

	for (const dev of input.plannedNetworkDevices) {
		if (dev.role === 'firewall') {
			fwCountsByDc.set(dev.datacenter, (fwCountsByDc.get(dev.datacenter) ?? 0) + 1);
		} else if (dev.role === 'haproxy') {
			lbCountsByDc.set(dev.datacenter, (lbCountsByDc.get(dev.datacenter) ?? 0) + 1);
		} else if (dev.role === 'hot-spare') {
			totalHotSpares += 1;
		} else if (dev.role === 'glb') {
			glbCount += 1;
		}
	}

	const firewallHaPair =
		input.securityZonesCount === 0 ||
		dcs.every((dc) => (fwCountsByDc.get(dc) ?? 0) >= 2);
	const haproxyLocalLb = dcs.every((dc) => (lbCountsByDc.get(dc) ?? 0) >= 2);
	const glbEnabled = dcs.length < 2 || glbCount >= 1;
	const geoMode: HaTopologySpec['geo_redundancy']['mode'] =
		dcs.length >= 3
			? '3dc-active'
			: dcs.length === 2
				? input.drpWitnessSitePresent
					? '2dc-witness'
					: '2dc-active-passive'
				: 'single-dc';

	const hasHotSpare = input.computeDevicesCount === 0 || totalHotSpares >= 1;
	const rfOk = input.storageReplicationFactor >= 3;
	const quorumOk = dcs.length !== 2 || input.drpWitnessSitePresent;

	const fmecaMatrix: FmecaFailureMode[] = [
		{
			id: 'FMECA-HW-PSU',
			layer: 'HW',
			failure_mode: 'Perte alimentation électrique ou PDU',
			effect: dualPsu
				? 'Bascule transparente sur le second feed 2N'
				: 'Extinction des serveurs du rack (SPOF électrique)',
			severity: 9,
			occurrence: dualPsu ? 2 : 5,
			detectability: 2,
			rpn: 9 * (dualPsu ? 2 : 5) * 2,
			is_spof: !dualPsu,
			mitigation: 'Double alimentation 2N (feed-a + feed-b)',
			status: dualPsu ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-HW-SPARE',
			layer: 'HW',
			failure_mode: 'Panne matérielle serveur bare-metal (carte mère / CPU)',
			effect: hasHotSpare
				? 'Reprise automatique sur nœud Hot-Spare (CAPM3/Metal3)'
				: 'Dégradation de capacité sans nœud de secours à chaud',
			severity: 7,
			occurrence: hasHotSpare ? 2 : 5,
			detectability: 2,
			rpn: 7 * (hasHotSpare ? 2 : 5) * 2,
			is_spof: !hasHotSpare,
			mitigation: 'Nœud Hot-Spare dédié par datacenter (N+1)',
			status: hasHotSpare ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-NET-TOR',
			layer: 'Network',
			failure_mode: 'Panne d’un switch ToR / Leaf',
			effect: torPair
				? 'Trafic maintenu via le second ToR (LACP / EVPN-MH)'
				: 'Perte totale de connectivité du rack',
			severity: 9,
			occurrence: torPair ? 2 : 5,
			detectability: 2,
			rpn: 9 * (torPair ? 2 : 5) * 2,
			is_spof: !torPair,
			mitigation: 'Paire de switches Leaf ToR par rack (tor_uplinks_per_rack >= 2)',
			status: torPair ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-NET-FW',
			layer: 'Network',
			failure_mode: 'Panne du pare-feu périmétrique',
			effect: firewallHaPair
				? 'Bascule stateful sur le second membre de la paire HA'
				: 'Coupure complète des flux inter-zones / Nord-Sud',
			severity: 9,
			occurrence: firewallHaPair ? 2 : 5,
			detectability: 2,
			rpn: 9 * (firewallHaPair ? 2 : 5) * 2,
			is_spof: !firewallHaPair,
			mitigation: 'Cluster Firewall actif/passif ou actif/actif par DC',
			status: firewallHaPair ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-NET-HAPROXY',
			layer: 'Network',
			failure_mode: 'Panne du répartiteur de charge local (HAProxy / VIP)',
			effect: haproxyLocalLb
				? 'Bascule VRRP / MetalLB transparente vers le pair'
				: 'Indisponibilité des endpoints VIP locaux',
			severity: 8,
			occurrence: haproxyLocalLb ? 2 : 5,
			detectability: 2,
			rpn: 8 * (haproxyLocalLb ? 2 : 5) * 2,
			is_spof: !haproxyLocalLb,
			mitigation: 'Paire HAProxy / Keepalived + MetalLB par datacenter',
			status: haproxyLocalLb ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-NET-GLB',
			layer: 'Network',
			failure_mode: 'Perte d’un datacenter complet (sinistre site)',
			effect: glbEnabled
				? 'Redirection automatique du trafic inter-DC via GLB / GSLB'
				: 'Pas de bascule automatique inter-DC (intervention manuelle DNS)',
			severity: 10,
			occurrence: glbEnabled ? 1 : 4,
			detectability: 2,
			rpn: 10 * (glbEnabled ? 1 : 4) * 2,
			is_spof: dcs.length >= 2 && !glbEnabled,
			mitigation: 'Contrôleur GLB / GSLB ou BGP Anycast multi-DC',
			status: dcs.length < 2 || glbEnabled ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-MDW-QUORUM',
			layer: 'MDW',
			failure_mode: 'Split-brain quorum etcd / stockage distribué',
			effect:
				rfOk && quorumOk
					? 'Quorum maintenu sans perte de données'
					: 'Risque de gel du control-plane ou corruption split-brain',
			severity: 10,
			occurrence: rfOk && quorumOk ? 1 : 4,
			detectability: 3,
			rpn: 10 * (rfOk && quorumOk ? 1 : 4) * 3,
			is_spof: !(rfOk && quorumOk),
			mitigation: 'Réplication RF >= 3 et 3 DCs ou 2 DCs + nœud Témoin',
			status: rfOk && quorumOk ? 'mitigated' : 'spof_risk'
		},
		{
			id: 'FMECA-SW-PDB',
			layer: 'SW',
			failure_mode: 'Éviction simultanée de pods lors d’une maintenance / panne',
			effect: 'Service maintenu via PodDisruptionBudget et anti-affinité inter-DC',
			severity: 6,
			occurrence: 2,
			detectability: 2,
			rpn: 24,
			is_spof: false,
			mitigation: 'PodDisruptionBudget + topologySpreadConstraints inter-racks/DCs',
			status: 'mitigated'
		}
	];

	const spofs = fmecaMatrix.filter((m) => m.is_spof);
	// Estimation synthétique de disponibilité composite (99.999% si 0 SPOF et multi-DC, sinon pénalité par SPOF)
	const baseAvail = dcs.length >= 2 ? 99.999 : 99.95;
	const penalty = spofs.length * 0.08;
	const estimatedAvailability = Number(Math.max(99.0, baseAvail - penalty).toFixed(4));

	return {
		sla_target_percent: slaTarget,
		estimated_availability_percent: estimatedAvailability,
		sla_met: spofs.length === 0 && estimatedAvailability >= slaTarget,
		spof_count: spofs.length,
		critical_spofs: spofs.map((s) => `${s.id}: ${s.failure_mode}`),
		topology: {
			local_redundancy: {
				dual_psu: dualPsu,
				dual_nic_lacp: true,
				tor_pair: torPair,
				firewall_ha_pair: firewallHaPair,
				haproxy_local_lb: haproxyLocalLb,
				hot_spares_per_dc: dcs.length > 0 ? Math.floor(totalHotSpares / dcs.length) : 0
			},
			geo_redundancy: {
				mode: geoMode,
				glb_enabled: glbEnabled,
				glb_protocol: dcs.length >= 2 ? 'dns-gslb' : 'none',
				witness_present: input.drpWitnessSitePresent || dcs.length >= 3
			},
			middleware_quorum: {
				storage_replication_factor: input.storageReplicationFactor,
				etcd_quorum_size: dcs.length >= 3 ? 3 : 3
			},
			software_resilience: {
				pod_disruption_budget: true,
				inter_rack_anti_affinity: true,
				inter_dc_topology_spread: dcs.length >= 2
			}
		},
		fmeca_matrix: fmecaMatrix
	};
}
