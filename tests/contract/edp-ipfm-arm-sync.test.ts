import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { loadOntologyCatalog } from '$lib/server/edp/ontologyClient';
import { composeMultiAxisHydration } from '$lib/server/edp/refinementCoverage';
import { checkIpFlowManagerHealth, computeArmChecksum, pushArmToIpFlowManager, buildArmEnvelopeFromHydrated, canonicalJson } from '$lib/server/edp/ipfmSync';
import { syncHydratedInventoryToNautobot } from '$lib/server/edp/nautobotSync';

const FORBIDDEN_NETWORK_KEYS = new Set([
  'ip',
  'ips',
  'ipaddress',
  'ipaddresses',
  'ipv4',
  'ipv6',
  'managementip',
  'cidr',
  'cidrs',
  'subnet',
  'subnets',
  'subnetmask',
  'netmask',
  'mask',
  'prefix',
  'prefixlength',
  'gateway',
  'defaultgateway',
  'nexthop',
  'macaddress',
  'mac',
  'fqdn',
  'vlan',
  'vlanid',
  'vlans',
  'vrf',
  'vrfid',
  'vrfname',
  'vrfs',
  'acl',
  'acls',
  'aclrule',
  'aclrules',
  'nat',
  'natrule',
  'natrules',
  'route',
  'routes',
  'routingentry',
  'routingentries',
  'routingtable',
  'firewallrule',
  'firewallrules',
  'interfacename',
  'networkinterface',
  'networkinterfaces',
  'asn',
  'peering'
]);

function collectKeys(obj: unknown, acc: string[] = []): string[] {
  if (Array.isArray(obj)) {
    for (const item of obj) collectKeys(item, acc);
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      acc.push(k.toLowerCase().replace(/[^a-z0-9]/g, ''));
      collectKeys(v, acc);
    }
  }
  return acc;
}

const sampleBindings: Parameters<typeof composeMultiAxisHydration>[1] = [
  {
    urn: 'urn:archinex:ontology:compute:cnf_sriov_dpdk',
    revision: 1
  },
  {
    urn: 'urn:archinex:ontology:security:zone:oam',
    revision: 1
  },
  {
    urn: 'urn:archinex:ontology:security:zone:user_plane',
    revision: 1
  }
];

describe('IP Flow Manager — Export ARM 1.6 & Supervision', () => {
  it('construit une enveloppe ARM 1.6 conforme au contrat IFM (checksum canonique, clause G2 sans clé réseau interdite, références uniques)', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_arm_test', sampleBindings, catalog);

    const envelope = buildArmEnvelopeFromHydrated(hydrated, {
      projectId: 'proj-1',
      subjectId: 'sub_arm_test',
      revision: 3
    });

    expect(envelope.sourceSystem).toBe('architecture-studio');
    expect(envelope.schemaVersion).toBe('1.6');
    expect(envelope.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(envelope.sensitivity).toBe('public');
    expect(envelope.data.sensitivity).toBe('public');

    const expectedSha = `sha256:${createHash('sha256').update(canonicalJson(envelope.data), 'utf8').digest('hex')}`;
    expect(envelope.checksum).toBe(expectedSha);
    expect(computeArmChecksum(envelope.data)).toBe(expectedSha);

    // Garde-fou G2 : aucune clé réseau opérationnelle interdite dans data
    const normalizedKeys = collectKeys(envelope.data);
    const forbiddenFound = normalizedKeys.filter((k) => FORBIDDEN_NETWORK_KEYS.has(k));
    expect(forbiddenFound).toEqual([]);

    // Vérifier la présence des datasets attendus par IFM
    const data = envelope.data as Record<string, any[]>;
    expect(data.environments.length).toBeGreaterThanOrEqual(1);
    expect(data.sites.length).toBeGreaterThanOrEqual(2);
    expect(data.equipment.length).toBeGreaterThanOrEqual(1);
    expect(data.zones.length).toBeGreaterThanOrEqual(1);

    // Vérifier l'unicité des architectureRef sur les datasets matérialisés
    const materializedRefs: string[] = [];
    for (const ds of ['environments', 'sites', 'equipment', 'applications', 'serviceEndpoints', 'zones']) {
      for (const item of data[ds] || []) {
        materializedRefs.push(item.architectureRef);
      }
    }
    expect(new Set(materializedRefs).size).toBe(materializedRefs.length);
  });

  it('pousse l’ARM vers POST /catalog/import-manifest et déclenche POST /netbox/sync de façon synchrone', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_arm_push', sampleBindings, catalog);
    const envelope = buildArmEnvelopeFromHydrated(hydrated, { subjectId: 'sub_arm_push' });

    const calls: Array<{ url: string; method: string; body?: any }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });

      if (url.endsWith('/catalog/import-manifest')) {
        return new Response(
          JSON.stringify({ created: 4, updated: 1, totalChanges: 5 }),
          { status: 200 }
        );
      }
      if (url.endsWith('/netbox/sync')) {
        return new Response(JSON.stringify({ status: 'SUCCESS' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const summary = await pushArmToIpFlowManager(envelope, {
      baseUrl: 'http://localhost:8001',
      fetchImpl: mockFetch,
      triggerNautobotSync: true
    });

    expect(summary.reachable).toBe(true);
    expect(summary.armImported).toBe(true);
    expect(summary.nautobotSyncTriggered).toBe(true);
    expect(summary.created).toBe(4);
    expect(summary.updated).toBe(1);
    expect(summary.totalChanges).toBe(5);
    expect(summary.errors).toEqual([]);
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /catalog/import-manifest',
      'POST /netbox/sync'
    ]);
  });

  it('émet la chaîne complète des flux de médiation (source_shadow_ref -> hops -> destination_core_ref)', async () => {
    const catalog = await loadOntologyCatalog();
    const hydrated = composeMultiAxisHydration('sub_arm_chain', sampleBindings, catalog);
    hydrated.reconciliation_graph = {
      pivot_tenant_id: 'org-test',
      standards_applied: ['3GPP TS 28.541'],
      partner_organizations: [],
      ip_underlay_links: [],
      ipsec_tunnels: [],
      sla_and_monitoring_contracts: [],
      external_shadow_nodes: [{ id: 'ext-peer-01', nrm_3gpp_class: 'ExternalMMEFunction', zone: 'ZONE-EXT' }],
      internal_mediation_nodes: [
        { id: 'gw-01', role: 'SecGW', zone: 'ZONE-DMZ' },
        { id: 'med-01', role: 'DEA', zone: 'ZONE-MED' },
        { id: 'core-01', role: 'HSS', zone: 'ZONE-CORE' }
      ],
      service_mediation_flows: [
        {
          id: 'flow-chain-01',
          source_shadow_ref: 'ext-peer-01',
          mandatory_mediation_hops: ['gw-01', 'med-01'],
          destination_core_ref: 'core-01'
        }
      ]
    };
    const envelope = buildArmEnvelopeFromHydrated(hydrated, { subjectId: 'sub_arm_chain' });
    const flows = (envelope.data as Record<string, any[]>).flows;
    expect(flows.map((f) => `${f.sourceRef}->${f.targetRef}`)).toEqual([
      'item:ext-peer-01->item:gw-01',
      'item:gw-01->item:med-01',
      'item:med-01->item:core-01'
    ]);
  });

  it('vérifie la disponibilité d’IP Flow Manager via checkIpFlowManagerHealth', async () => {
    const okFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ status: 'ok', version: '0.28.3' }), { status: 200 });
    const ok = await checkIpFlowManagerHealth(1000, okFetch, 'http://localhost:8001');
    expect(ok).toEqual({ available: true, url: 'http://localhost:8001', version: '0.28.3' });

    const failFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    const down = await checkIpFlowManagerHealth(1000, failFetch, 'http://localhost:8001');
    expect(down.available).toBe(false);
    expect(down.url).toBe('http://localhost:8001');
  });

  it('couvre l’ensemble des collections Nautobot 3.x attendues par IP-flow-mngt POST /netbox/sync (parité #454)', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_ifm_parity', sampleBindings, catalog);

    const writtenPaths = new Set<string>();
    const zoneTagNames: string[] = [];
    const mockNautobot3x: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (url.pathname === '/api/status/') {
        return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
      }
      if (url.pathname === '/api/extras/statuses/') {
        return new Response(
          JSON.stringify({
            results: [
              { id: 'st-planned', name: 'Planned', content_types: ['dcim.device'] },
              { id: 'st-active', name: 'Active', content_types: ['dcim.device'] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/dcim/locations/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'loc-site', name: 'pop-valmondois', location_type: { id: 'lt-site' } }]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/namespaces/') {
        return new Response(JSON.stringify({ results: [{ id: 'ns-global', name: 'Global' }] }), { status: 200 });
      }
      if (method === 'POST') {
        writtenPaths.add(url.pathname);
        if (url.pathname === '/api/extras/tags/' && typeof body?.name === 'string' && body.name.startsWith('zone-')) {
          zoneTagNames.push(body.name);
        }
        return new Response(JSON.stringify({ id: `id-${writtenPaths.size}`, ...(body || {}) }), { status: 201 });
      }
      if (method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'patched', ...(body || {}) }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    };

    const summary = await syncHydratedInventoryToNautobot(hydrated, {
      baseUrl: 'http://localhost:8080',
      token: 'mock-token',
      fetchImpl: mockNautobot3x
    });

    expect(summary.errors).toEqual([]);
    // Collections consommées par IP-flow-mngt `COLLECTIONS_NAUTOBOT` alimentées sans perte
    expect(writtenPaths.has('/api/extras/tags/')).toBe(true);
    expect(writtenPaths.has('/api/dcim/platforms/')).toBe(true);
    expect(writtenPaths.has('/api/ipam/vrfs/')).toBe(true);
    expect(writtenPaths.has('/api/dcim/devices/')).toBe(true);
    expect(writtenPaths.has('/api/dcim/interfaces/')).toBe(true);
    expect(writtenPaths.has('/api/ipam/prefixes/')).toBe(true);
    expect(writtenPaths.has('/api/ipam/ip-addresses/')).toBe(true);
    expect(zoneTagNames.length).toBeGreaterThanOrEqual(1);
  });
});
