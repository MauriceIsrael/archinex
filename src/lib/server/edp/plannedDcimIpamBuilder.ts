import type {
  PlannedCableSpec,
  PlannedIpamPlanSpec,
  PlannedNetworkDeviceSpec,
  PlannedRackSpec
} from './refinementCoverageTypes.js';
import type { ResolvedComponentInstance } from '../../domain/edp/componentCatalog.js';

export interface BuildPlannedDcimIpamInput {
  datacenters: string[];
  powerFeeds: string[];
  nautobotDevices: Array<Record<string, unknown>>;
  resolvedComponentsByDc: Record<string, ResolvedComponentInstance[]>;
  securityZones: Array<Record<string, unknown>>;
  torUplinksPerRack: number;
  underlayProtocol: string;
  overlayProtocol: string;
  isCapacitySizing: boolean;
}

export interface BuildPlannedDcimIpamResult {
  planned_racks: PlannedRackSpec[];
  planned_network_devices: PlannedNetworkDeviceSpec[];
  planned_cables: PlannedCableSpec[];
  planned_ipam_plan: PlannedIpamPlanSpec;
}

/**
 * Construit les 3 axes complémentaires de planification DCIM / Réseau / IPAM :
 * 1. Topologie physique (Racks par DC + Câblage serveurs ↔ ToR / OOB)
 * 2. Équipements réseau actifs & sécurité (Spine, Leaf ToR, OOB Switch, Firewall, composants transverses)
 * 3. Plan d'adressage IPAM & BGP/ASN (RIR privé, ASNs par DC, préfixes par rôle)
 * Tous les objets sont marqués `status: 'Planned'`.
 */
export function buildPlannedDcimAndIpamAxes(
  input: BuildPlannedDcimIpamInput
): BuildPlannedDcimIpamResult {
  const dcs = input.datacenters.length > 0 ? input.datacenters : ['dc1'];
  const uplinksPerRack = Math.max(1, Math.min(2, input.torUplinksPerRack || 2));
  const zoneIds = input.securityZones.map((z) => String(z.zone_id || '')).filter(Boolean);

  const plannedRacks: PlannedRackSpec[] = [];
  const plannedNetworkDevices: PlannedNetworkDeviceSpec[] = [];
  const plannedCables: PlannedCableSpec[] = [];
  const asns: PlannedIpamPlanSpec['asns'] = [];
  const prefixes: PlannedIpamPlanSpec['prefixes'] = [];

  // 1. Racks, ASNs, préfixes IPAM et équipements réseau par datacenter
  dcs.forEach((dc, dcIdx) => {
    const dcSlug = dc.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const rackName = `rack-${dcSlug}-01`;
    const dcAsn = 65100 + dcIdx;

    plannedRacks.push({
      name: rackName,
      datacenter: dc,
      u_height: 42,
      role: 'compute-network-rack',
      power_feeds: input.powerFeeds,
      status: 'Planned'
    });

    asns.push({
      asn: dcAsn,
      datacenter: dc,
      description: `ASN BGP Fabric ${input.underlayProtocol}/${input.overlayProtocol} (${dc})`
    });

    // Préfixes IPAM planifiés par DC et par rôle
    const octetBase = 16 + dcIdx;
    prefixes.push(
      {
        prefix: `10.${octetBase}.0.0/16`,
        role: 'datacenter-aggregate',
        datacenter: dc,
        description: `Agrégat IPAM planifié (${dc})`
      },
      {
        prefix: `10.${octetBase}.10.0/24`,
        role: 'oob-management',
        datacenter: dc,
        vrf: 'vrf-oob-mgmt',
        description: `Plan hors-bande OOB (${dc})`
      },
      {
        prefix: `10.${octetBase}.20.0/24`,
        role: 'compute-workload',
        datacenter: dc,
        ...(zoneIds[0] ? { security_zone: zoneIds[0] } : {}),
        description: `Pool Compute & Bare-Metal (${dc})`
      },
      {
        prefix: `10.${octetBase}.30.0/24`,
        role: 'storage-replication',
        datacenter: dc,
        description: `Réseau Stockage & Réplication (${dc})`
      },
      {
        prefix: `100.${64 + dcIdx}.0.0/16`,
        role: 'k8s-pods',
        datacenter: dc,
        description: `CIDR Pods Kubernetes (${dc})`
      }
    );

    // Équipements réseau actifs : Spine + Leaf ToR(s) + OOB Switch
    const spineName = `spine-${dcSlug}-01`;
    plannedNetworkDevices.push({
      name: spineName,
      role: 'spine',
      manufacturer: 'Arista',
      model: 'DCS-7060CX-32S',
      datacenter: dc,
      rack: rackName,
      status: 'Planned',
      asn: dcAsn,
      interfaces: [
        {
          name: 'Loopback0',
          type: 'virtual',
          ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.255.1/32` })
        },
        { name: 'Ethernet1/1', type: 'data' },
        { name: 'Ethernet1/2', type: 'data' }
      ]
    });

    for (let u = 1; u <= uplinksPerRack; u++) {
      const leafName = `leaf-${dcSlug}-0${u}`;
      const leafIfaces: PlannedNetworkDeviceSpec['interfaces'] = [
        {
          name: 'Loopback0',
          type: 'virtual',
          ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.255.${10 + u}/32` })
        },
        { name: 'Ethernet1/49', type: 'data' }
      ];
      for (let p = 1; p <= 8; p++) {
        leafIfaces.push({ name: `Ethernet1/${p}`, type: 'data' });
      }
      plannedNetworkDevices.push({
        name: leafName,
        role: 'leaf',
        manufacturer: 'Arista',
        model: 'DCS-7050SX3-48YC8',
        datacenter: dc,
        rack: rackName,
        status: 'Planned',
        asn: dcAsn,
        interfaces: leafIfaces
      });

      // Câble Leaf ↔ Spine
      plannedCables.push({
        a_device: leafName,
        a_interface: 'Ethernet1/49',
        b_device: spineName,
        b_interface: `Ethernet1/${u}`,
        type: 'smf-single-mode',
        label: `uplink-${leafName}-to-${spineName}`,
        status: 'Planned'
      });
    }

    const oobSwitchName = `oob-sw-${dcSlug}-01`;
    const oobIfaces: PlannedNetworkDeviceSpec['interfaces'] = [
      {
        name: 'Management0',
        type: 'management',
        vrf: 'vrf-oob-mgmt',
        ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.10.2/24` })
      }
    ];
    for (let p = 1; p <= 8; p++) {
      oobIfaces.push({ name: `Ethernet1/${p}`, type: 'management', vrf: 'vrf-oob-mgmt' });
    }
    plannedNetworkDevices.push({
      name: oobSwitchName,
      role: 'oob-switch',
      manufacturer: 'Arista',
      model: 'DCS-7010T-48',
      datacenter: dc,
      rack: rackName,
      status: 'Planned',
      interfaces: oobIfaces
    });

    // Pare-feu périmétrique en paire HA si des zones de sécurité sont définies
    if (zoneIds.length > 0) {
      for (const idx of [1, 2]) {
        plannedNetworkDevices.push({
          name: `fw-${dcSlug}-0${idx}`,
          role: 'firewall',
          manufacturer: 'Fortinet',
          model: 'FortiGate-1800F',
          datacenter: dc,
          rack: rackName,
          status: 'Planned',
          security_zones: zoneIds,
          interfaces: [
            {
              name: 'mgmt1',
              type: 'management',
              vrf: 'vrf-oob-mgmt',
              ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.10.${2 + idx}/24` })
            },
            { name: 'port1', type: 'data' },
            { name: 'port2', type: 'data' }
          ]
        });
      }
    }

    // Paire HAProxy locale (VIP / répartiteur de charge intra-DC)
    for (const idx of [1, 2]) {
      plannedNetworkDevices.push({
        name: `lb-${dcSlug}-0${idx}`,
        role: 'haproxy',
        manufacturer: 'HAProxy-Technologies',
        model: 'ALOHA-ALB-VA',
        datacenter: dc,
        rack: rackName,
        status: 'Planned',
        ...(zoneIds.length > 0 ? { security_zones: [zoneIds[0]] } : {}),
        interfaces: [
          {
            name: 'mgmt0',
            type: 'management',
            vrf: 'vrf-oob-mgmt',
            ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.10.${10 + idx}/24` })
          },
          { name: 'eth0', type: 'data' }
        ]
      });
    }

    // Contrôleur GLB / GSLB pour bascule géo-redondante inter-DC
    if (dcs.length >= 2) {
      plannedNetworkDevices.push({
        name: `glb-${dcSlug}-01`,
        role: 'glb',
        manufacturer: 'F5-GSLB',
        model: 'BIG-IP-DNS-VE',
        datacenter: dc,
        rack: rackName,
        status: 'Planned',
        interfaces: [
          {
            name: 'mgmt0',
            type: 'management',
            vrf: 'vrf-oob-mgmt',
            ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.10.20/24` })
          },
          { name: 'eth0', type: 'data' }
        ]
      });
    }

    // Nœud Hot-Spare bare-metal (N+1) si le DC héberge des serveurs compute
    if (input.nautobotDevices.length > 0) {
      plannedNetworkDevices.push({
        name: `spare-${dcSlug}-01`,
        role: 'hot-spare',
        manufacturer: 'Dell',
        model: 'PowerEdge R750',
        datacenter: dc,
        rack: rackName,
        status: 'Planned',
        interfaces: [
          {
            name: 'oob0',
            type: 'management',
            vrf: 'vrf-oob-mgmt',
            ...(input.isCapacitySizing ? {} : { ip: `10.${octetBase}.10.30/24` })
          },
          { name: 'eth0', type: 'data' }
        ]
      });
    }

    // Projection générique des composants transverses de sécurité/infra résolus dans le DC
    const dcComponents = input.resolvedComponentsByDc[dc] || [];
    for (const comp of dcComponents) {
      const compNameLower = comp.name.toLowerCase();
      let mappedRole: PlannedNetworkDeviceSpec['role'] | null = null;
      let mfr = 'Generic-Infra';
      let model = 'Virtual-Appliance';
      if (compNameLower.includes('hsm')) {
        mappedRole = 'hsm';
        mfr = 'Thales';
        model = 'Luna-Network-HSM-7';
      } else if (compNameLower.includes('bastion')) {
        mappedRole = 'bastion';
        mfr = 'Dell';
        model = 'PowerEdge R650';
      } else if (compNameLower.includes('storage') || compNameLower.includes('ceph')) {
        mappedRole = 'storage';
        mfr = 'Dell';
        model = 'PowerScale-F600';
      }
      if (!mappedRole) continue;
      plannedNetworkDevices.push({
        name: `${compNameLower}-${dcSlug}`,
        role: mappedRole,
        manufacturer: mfr,
        model,
        datacenter: dc,
        rack: rackName,
        status: 'Planned',
        ...(zoneIds.length > 0 ? { security_zones: [zoneIds[0]] } : {}),
        interfaces: [{ name: 'mgmt0', type: 'management', vrf: 'vrf-oob-mgmt' }]
      });
    }
  });

  // 2. Affecter datacenter + rack aux serveurs compute et générer le câblage serveur ↔ ToR / OOB
  const portCounters = new Map<string, number>();
  const nextPort = (devName: string): number => {
    const next = (portCounters.get(devName) ?? 0) + 1;
    portCounters.set(devName, next);
    return next;
  };

  input.nautobotDevices.forEach((dev, idx) => {
    const assignedDc =
      String(dev.datacenter || dev.site || '').trim() || dcs[idx % dcs.length];
    const dcSlug = assignedDc.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const assignedRack = String(dev.rack || '').trim() || `rack-${dcSlug}-01`;
    dev.datacenter = assignedDc;
    dev.rack = assignedRack;

    const devName = String(dev.name || `srv-${idx + 1}`);
    const ifaces = Array.isArray(dev.interfaces)
      ? (dev.interfaces as Array<{ name: string; type: string }>)
      : [];

    // Câble OOB -> oob-sw-<dc>-01
    const oobSwitch = `oob-sw-${dcSlug}-01`;
    const oobPort = nextPort(oobSwitch);
    if (oobPort <= 8) {
      plannedCables.push({
        a_device: devName,
        a_interface: 'oob0',
        b_device: oobSwitch,
        b_interface: `Ethernet1/${oobPort}`,
        type: 'cat6a',
        label: `oob-${devName}`,
        status: 'Planned'
      });
    }

    // Câbles Data -> leaf-<dc>-01 / leaf-<dc>-02
    const dataIfaces = ifaces.filter(
      (i) => i.type !== 'management' && i.type !== 'oob' && i.name !== 'oob0'
    );
    const firstDataName = dataIfaces[0]?.name || 'eth0';
    for (let u = 1; u <= uplinksPerRack; u++) {
      const leafName = `leaf-${dcSlug}-0${u}`;
      const port = nextPort(leafName);
      if (port <= 8) {
        const srvIface = dataIfaces[u - 1]?.name || (u === 1 ? firstDataName : 'eth1');
        plannedCables.push({
          a_device: devName,
          a_interface: srvIface,
          b_device: leafName,
          b_interface: `Ethernet1/${port}`,
          type: 'cat6a',
          label: `data-${devName}-${leafName}`,
          status: 'Planned'
        });
      }
    }
  });

  return {
    planned_racks: plannedRacks,
    planned_network_devices: plannedNetworkDevices,
    planned_cables: plannedCables,
    planned_ipam_plan: {
      rir_name: 'RFC1918-Private',
      asns,
      prefixes
    }
  };
}
