import { describe, it, expect, beforeEach } from 'vitest';
import { loadOntologyCatalog, resetRuntimeOntologyOverlay } from '../../src/lib/server/edp/ontologyClient.js';
import {
  composeMultiAxisHydration,
  evaluateMultiAxisOracle
} from '../../src/lib/server/edp/refinementCoverage.js';
import { exportSylvaWorkloadClusterGitops } from '../../src/lib/server/edp/sylvaGitopsExport.js';
import {
  syncHydratedInventoryToNautobot,
  pullLiveInventoryFromNautobot,
  normalizeVpnEncryptionChoices,
  normalizeVpnDhGroupChoices
} from '../../src/lib/server/edp/nautobotSync.js';

describe('EDP Horizon 1 (#241) : GitOps Sylva Natif (#238), Collecte Live Nautobot -> OPA (#239) & Module VPN 2.2+ (#240)', () => {
  beforeEach(() => {
    resetRuntimeOntologyOverlay();
  });

  const fullBindings = [
    { urn: 'urn:archinex:ontology:infrastructure:server:baremetal', revision: 1 },
    { urn: 'urn:archinex:ontology:infrastructure:compute:suse_telco_cloud_sylva', revision: 1 },
    { urn: 'urn:archinex:ontology:telecom:network:oob', revision: 1 },
    { urn: 'urn:archinex:ontology:security:crypto:ipsec_ikev2_aes256', revision: 1 },
    { urn: 'urn:archinex:ontology:security:zone:oam', revision: 2 },
    { urn: 'urn:archinex:ontology:platform:env:iso_prod_3tiers', revision: 1 },
    { urn: 'urn:archinex:ontology:facilities:power:dual_feed_2n', revision: 1 }
  ];

  it('#238/#381 — bloque par défaut l’écriture directe PR/MR (retourne local_bundle + deprecationWarning sans appel réseau) et préserve le mode déprécié sur opt-in explicite', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_lot1_sylva', fullBindings, catalog);

    // Injecter un secret factice dans sylva_workload_cluster_values pour vérifier que sanitizeManifests le filtre
    (hydrated.sylva_workload_cluster_values as any).spec.bmc_password = 'super-secret-password-123';

    const recordedRequests: Array<{ url: string; method: string; body?: any }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      recordedRequests.push({ url, method, body });

      if (url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'abc1234567890def' } }), {
          status: 200
        });
      }
      if (url.includes('/git/refs') && method === 'POST') {
        return new Response(JSON.stringify({ ref: body.ref }), { status: 201 });
      }
      if (url.includes('/contents/workload-clusters/') && method === 'PUT') {
        return new Response(JSON.stringify({ content: { path: body.branch } }), { status: 201 });
      }
      if (url.includes('/pulls') && method === 'POST') {
        return new Response(
          JSON.stringify({
            number: 42,
            html_url: 'https://github.com/sylva-projects/sylva-core/pull/42'
          }),
          { status: 201 }
        );
      }
      return new Response('{}', { status: 200 });
    };

    // 1. Par défaut (sans allowDeprecatedDirectGitops) : 0 appel réseau et retour en local_bundle
    const blockedRes = await exportSylvaWorkloadClusterGitops({
      edpId: 'EDP-SUB_LOT1_SYLVA',
      subjectId: 'sub_lot1_sylva',
      revision: 3,
      ontologyFingerprint: 'sha256:ontology-fp-test',
      opaVerdict: 'compliant',
      hydratedInventory: hydrated,
      repoUrl: 'https://github.com/sylva-projects/sylva-core.git',
      baseBranch: 'main',
      gitToken: 'ghp_mock_token',
      fetchImpl: mockFetch
    });

    expect(blockedRes.mode).toBe('local_bundle');
    expect(blockedRes.deprecatedDirectPushBlocked).toBe(true);
    expect(blockedRes.deprecationWarning).toMatch(/DEPRECATED.*ADR-017/i);
    expect(blockedRes.pullRequestUrl).toBeUndefined();
    expect(recordedRequests).toHaveLength(0);
    expect(blockedRes.targetPath).toMatch(/^workload-clusters\/wc-.*\/values\.yaml$/);
    expect(blockedRes.valuesYaml).toContain('capi_providers:');
    expect(blockedRes.valuesYaml).not.toContain('super-secret-password-123');
    expect(blockedRes.workloadClusterManifestYaml).toContain('[REDACTED_SECRET]');

    // 2. Opt-in explicite (allowDeprecatedDirectGitops: true) : exécute le flux déprécié github_pr
    const res = await exportSylvaWorkloadClusterGitops({
      edpId: 'EDP-SUB_LOT1_SYLVA',
      subjectId: 'sub_lot1_sylva',
      revision: 3,
      ontologyFingerprint: 'sha256:ontology-fp-test',
      opaVerdict: 'compliant',
      hydratedInventory: hydrated,
      repoUrl: 'https://github.com/sylva-projects/sylva-core.git',
      baseBranch: 'main',
      gitToken: 'ghp_mock_token',
      allowDeprecatedDirectGitops: true,
      fetchImpl: mockFetch
    });

    expect(res.mode).toBe('github_pr');
    expect(res.deprecatedDirectPushBlocked).toBeUndefined();
    expect(res.deprecationWarning).toMatch(/DEPRECATED.*ADR-017/i);
    expect(res.pullRequestNumber).toBe(42);
    expect(res.pullRequestUrl).toBe('https://github.com/sylva-projects/sylva-core/pull/42');
    expect(res.targetPath).toMatch(/^workload-clusters\/wc-.*\/values\.yaml$/);
    expect(res.valuesYaml).toContain('capi_providers:');
    expect(res.valuesYaml).toContain('infra_provider: capm3');
    expect(res.valuesYaml).toContain('bootstrap_provider: cabpr');
    expect(res.valuesYaml).toContain('baremetal_hosts:');
    expect(res.valuesYaml).toContain('machine_deployments:');
    expect(res.valuesYaml).not.toContain('super-secret-password-123');
    expect(res.workloadClusterManifestYaml).toContain('[REDACTED_SECRET]');
    expect(recordedRequests.some((r) => r.url.includes('/pulls') && r.method === 'POST')).toBe(
      true
    );
  });

  it('#238 — refuse formellement (HTTP 409) l’export GitOps Sylva si le verdict de l’Oracle OPA est violated', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_lot1_sylva', fullBindings, catalog);

    await expect(
      exportSylvaWorkloadClusterGitops({
        edpId: 'EDP-SUB_LOT1_SYLVA',
        subjectId: 'sub_lot1_sylva',
        revision: 1,
        ontologyFingerprint: 'sha256:ontology-fp-test',
        opaVerdict: 'violated',
        hydratedInventory: hydrated
      })
    ).rejects.toThrow(/Export GitOps Sylva refusé/);
  });

  it('#240 — instancie de manière idempotente les objets natifs du module VPN Nautobot 3.x (VPNPhase1Policy, VPNPhase2Policy, VPNProfile + assignments, VPNTunnel)', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_lot3_interco', fullBindings, catalog);

    const calledEndpoints: Array<{ path: string; method: string; body?: any }> = [];
    const mockNautobotFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname + url.search;
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calledEndpoints.push({ path, method, body });

      if (url.pathname === '/api/status/') {
        return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
      }
      if (url.pathname === '/api/extras/statuses/') {
        return new Response(
          JSON.stringify({
            results: [
              { id: 'uuid-status-planned', name: 'Planned' },
              { id: 'uuid-status-active', name: 'Active' }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/dcim/locations/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'uuid-loc-valmondois',
                name: 'pop-valmondois',
                location_type: { id: 'uuid-loctype-site' }
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/namespaces/') {
        return new Response(JSON.stringify({ results: [{ id: 'uuid-ns-global' }] }), {
          status: 200
        });
      }
      if (method === 'GET') {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (method === 'POST' || method === 'PATCH') {
        return new Response(
          JSON.stringify({
            id: `uuid-${url.pathname.replace(/\W+/g, '-')}`,
            ...(body || {})
          }),
          { status: method === 'POST' ? 201 : 200 }
        );
      }
      return new Response('{}', { status: 200 });
    };

    const summary = await syncHydratedInventoryToNautobot(hydrated, {
      baseUrl: 'http://localhost:8080',
      token: 'mock-token',
      fetchImpl: mockNautobotFetch
    });

    expect(summary.reachable).toBe(true);
    expect(summary.errors).toEqual([]);
    expect(summary.circuitsSynced).toBe(1);
    expect(summary.vpnTunnelsSynced).toBe(1);
    expect(summary.urls.vpnTunnels).toBe('http://localhost:8080/vpn/vpn-tunnels/');

    const phase1Post = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-phase-1-policies/' && c.method === 'POST'
    );
    expect(phase1Post).toBeDefined();
    expect(phase1Post?.body.name).toBe('ike-prop-tun-ipsec-esp-lot3-secgw1');
    expect(phase1Post?.body.ike_version).toBe('IKEv2');
    expect(phase1Post?.body.encryption_algorithm).toEqual(['AES-256-GCM']);
    expect(phase1Post?.body.integrity_algorithm).toEqual(['SHA384']);
    expect(phase1Post?.body.dh_group).toEqual(['20']);

    const phase2Post = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-phase-2-policies/' && c.method === 'POST'
    );
    expect(phase2Post).toBeDefined();
    expect(phase2Post?.body.name).toBe('ipsec-prop-tun-ipsec-esp-lot3-secgw1');
    expect(phase2Post?.body.encryption_algorithm).toEqual(['AES-256-GCM']);
    expect(phase2Post?.body.integrity_algorithm).toEqual(['SHA384']);
    expect(phase2Post?.body.pfs_group).toEqual(['20']);
    expect(phase2Post?.body.lifetime).toBe(3600);

    const profilePost = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-profiles/' && c.method === 'POST'
    );
    expect(profilePost).toBeDefined();
    expect(profilePost?.body.name).toBe('vpn-prof-tun-ipsec-esp-lot3-secgw1');

    const p1Assign = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-profile-phase-1-policy-assignments/' && c.method === 'POST'
    );
    expect(p1Assign).toBeDefined();
    const p2Assign = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-profile-phase-2-policy-assignments/' && c.method === 'POST'
    );
    expect(p2Assign).toBeDefined();

    const tunnelPost = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-tunnels/' && c.method === 'POST'
    );
    expect(tunnelPost).toBeDefined();
    expect(tunnelPost?.body.name).toBe('tun-ipsec-esp-lot3-secgw1');
    expect(tunnelPost?.body.tunnel_id).toBe('tun-ipsec-esp-lot3-secgw1');
  });

  it('#239 & #240 — collecte en direct (Pull SSoT) l’état courant de Nautobot 3.x (depth=1) et déclenche immédiatement VIOLATED dans l’Oracle OPA sur dérive manuelle opérateur (Device, Tenant, Circuit ou Cipher VPN)', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const baseline = composeMultiAxisHydration('sub_lot3_live', fullBindings, catalog);
    const primaryDeviceName = String(baseline.nautobot_planned_devices[0].name);

    const capturedGetUrls: string[] = [];
    // Simuler une instance Nautobot 3.x dans laquelle un opérateur a effectué 3 modifications sauvages :
    // 1. Remplacement du serveur Dell PowerEdge R750 par un serveur Whitebox non homologué
    // 2. Suppression du tenant partenaire 'org-lot3-mno' (seul 'org-lot2-ran' subsiste)
    // 3. Dégradation de la politique Phase 2 'ipsec-prop-tun-ipsec-esp-lot3-secgw1' vers ['3DES']
    const mockDriftedNautobotFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      capturedGetUrls.push(url.pathname + url.search);
      const isDepth1 = url.searchParams.get('depth') === '1';

      if (url.pathname === '/api/status/') {
        return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
      }
      if (url.pathname === '/api/tenancy/tenants/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'uuid-lot2', name: 'org-lot2-ran' }]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/dcim/devices/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                name: primaryDeviceName,
                device_type: isDepth1
                  ? { id: 'dt-1', model: 'Supermicro-Whitebox-ManualEdit' }
                  : { id: 'dt-1', object_type: 'dcim.devicetype', url: 'http://localhost:8080/api/dcim/device-types/dt-1/' },
                status: isDepth1
                  ? { id: 'st-1', name: 'Planned' }
                  : { id: 'st-1', object_type: 'extras.status', url: 'http://localhost:8080/api/extras/statuses/st-1/' }
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/circuits/circuits/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                cid: 'link-ip-lot3-secgw1',
                tenant: null
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/vpn/vpn-phase-2-policies/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                name: 'ipsec-prop-tun-ipsec-esp-lot3-secgw1',
                encryption_algorithm: ['3DES']
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/vpn/vpn-tunnels/') {
        return new Response(
          JSON.stringify({
            results: [{ name: 'tun-ipsec-esp-lot3-secgw1' }]
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    };

    const livePull = await pullLiveInventoryFromNautobot(baseline, {
      baseUrl: 'http://localhost:8080',
      token: 'mock-token',
      fetchImpl: mockDriftedNautobotFetch
    });

    expect(livePull.reachable).toBe(true);
    expect(livePull.source).toBe('nautobot_live');
    expect(livePull.detectedDrifts.length).toBeGreaterThanOrEqual(3);
    expect(capturedGetUrls.some((u) => u.startsWith('/api/dcim/devices/') && u.includes('depth=1'))).toBe(true);
    expect(capturedGetUrls.some((u) => u.startsWith('/api/circuits/circuits/') && u.includes('depth=1'))).toBe(true);
    expect(capturedGetUrls.some((u) => u.startsWith('/api/vpn/vpn-phase-2-policies/') && u.includes('depth=1'))).toBe(true);

    // Évaluation réelle par le binaire OPA sur l'inventaire collecté depuis Nautobot
    const opaResult = await evaluateMultiAxisOracle(livePull.inventory, fullBindings, catalog);
    expect(opaResult.verdict).toBe('violated');

    const triggeredRules = opaResult.violations.map((v) => v.rule);
    expect(triggeredRules).toEqual(
      expect.arrayContaining([
        'data.archinex.edp.multiaxis.deny_unapproved_hardware_profile',
        'data.archinex.edp.multiaxis.deny_unreconciled_partner_objects',
        'data.archinex.edp.multiaxis.deny_weak_wan_cipher'
      ])
    );
  });

  it('pousse les tags zone-<nom>, plateformes, VRF par zone, interfaces, préfixes et IP (exploitables par IP Flow Manager) dans Nautobot', async () => {
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_ifm_sync', fullBindings, catalog);

    const calledEndpoints: Array<{ path: string; method: string; body: any }> = [];

    const mockNautobotFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calledEndpoints.push({ path: url.pathname, method, body });

      if (url.pathname === '/api/status/') {
        return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
      }
      if (url.pathname === '/api/extras/statuses/') {
        return new Response(
          JSON.stringify({
            results: [
              { id: 'uuid-status-planned', name: 'Planned' },
              { id: 'uuid-status-active', name: 'Active' }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/dcim/locations/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'uuid-loc-valmondois',
                name: 'pop-valmondois',
                location_type: { id: 'uuid-loctype-site' }
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/namespaces/') {
        return new Response(JSON.stringify({ results: [{ id: 'uuid-ns-global' }] }), {
          status: 200
        });
      }
      if (method === 'GET') {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (method === 'POST' || method === 'PATCH') {
        return new Response(
          JSON.stringify({
            id: `uuid-${url.pathname.replace(/\W+/g, '-')}-${calledEndpoints.length}`,
            ...(body || {})
          }),
          { status: method === 'POST' ? 201 : 200 }
        );
      }
      return new Response('{}', { status: 200 });
    };

    const summary = await syncHydratedInventoryToNautobot(hydrated, {
      baseUrl: 'http://localhost:8080',
      token: 'mock-token',
      fetchImpl: mockNautobotFetch
    });

    expect(summary.reachable).toBe(true);
    expect(summary.errors).toEqual([]);
    expect(summary.tagsSynced).toBeGreaterThanOrEqual(1);
    expect(summary.vrfsSynced).toBeGreaterThanOrEqual(1);
    expect(summary.interfacesSynced).toBeGreaterThanOrEqual(2);
    expect(summary.ipAddressesSynced).toBeGreaterThanOrEqual(2);
    expect(summary.prefixesSynced).toBeGreaterThanOrEqual(2);

    const tagPosts = calledEndpoints.filter(
      (c) => c.path === '/api/extras/tags/' && c.method === 'POST'
    );
    expect(tagPosts.some((t) => String(t.body.name).startsWith('zone-'))).toBe(true);

    const vrfPosts = calledEndpoints.filter(
      (c) => c.path === '/api/ipam/vrfs/' && c.method === 'POST'
    );
    expect(vrfPosts.some((v) => String(v.body.name).startsWith('vrf-'))).toBe(true);

    const platformPosts = calledEndpoints.filter(
      (c) => c.path === '/api/dcim/platforms/' && c.method === 'POST'
    );
    expect(platformPosts.some((p) => p.body.name === 'sylva-capm3-rke2')).toBe(true);

    const ifacePosts = calledEndpoints.filter(
      (c) => c.path === '/api/dcim/interfaces/' && c.method === 'POST'
    );
    expect(ifacePosts.some((i) => i.body.name === 'oob0' && i.body.mgmt_only === true)).toBe(true);
    expect(ifacePosts.some((i) => i.body.name === 'eth0')).toBe(true);

    const ipPosts = calledEndpoints.filter(
      (c) => c.path === '/api/ipam/ip-addresses/' && c.method === 'POST'
    );
    expect(ipPosts.some((ip) => ip.body.address === '192.0.2.10/24')).toBe(true);
    expect(ipPosts.some((ip) => ip.body.address === '10.20.0.10/24')).toBe(true);

    const prefixPosts = calledEndpoints.filter(
      (c) => c.path === '/api/ipam/prefixes/' && c.method === 'POST'
    );
    expect(prefixPosts.some((p) => p.body.prefix === '192.0.2.0/24')).toBe(true);
    expect(prefixPosts.some((p) => p.body.prefix === '10.20.0.0/24')).toBe(true);

    const ipToIfacePosts = calledEndpoints.filter(
      (c) => c.path === '/api/ipam/ip-address-to-interface/' && c.method === 'POST'
    );
    expect(ipToIfacePosts.length).toBeGreaterThanOrEqual(2);

    const primaryIpPatch = calledEndpoints.find(
      (c) => c.path.startsWith('/api/dcim/devices/') && c.method === 'PATCH' && c.body?.primary_ip4
    );
    expect(primaryIpPatch).toBeDefined();
  });

  it('#454 — normalise les chaînes VPN compactes et composées (`DH14/20`, `AES-256-GCM / SHA384`) sans perte ni repli erroné', async () => {
    expect(normalizeVpnDhGroupChoices('DH14')).toEqual(['14']);
    expect(normalizeVpnDhGroupChoices('DH14/20')).toEqual(['14', '20']);
    expect(normalizeVpnDhGroupChoices('DH-20-ECP384')).toEqual(['20']);
    expect(normalizeVpnDhGroupChoices('DH14 / DH14 / 99 / 5')).toEqual(['14', '5']);
    expect(normalizeVpnDhGroupChoices('X25519')).toEqual(['20']);
    expect(normalizeVpnDhGroupChoices('unspecified')).toEqual(['20']);

    expect(normalizeVpnEncryptionChoices('AES-256-GCM / SHA384')).toEqual(['AES-256-GCM']);
    expect(normalizeVpnEncryptionChoices('AES-256-GCM / 3DES-CBC')).toEqual(['AES-256-GCM', '3DES']);
    expect(normalizeVpnEncryptionChoices('3DES-CBC')).toEqual(['3DES']);
    expect(normalizeVpnEncryptionChoices('DES')).toEqual(['DES']);
    expect(normalizeVpnEncryptionChoices('DESCRIBED')).toEqual([]);
    expect(normalizeVpnEncryptionChoices('unspecified')).toEqual([]);

    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const hydrated = composeMultiAxisHydration('sub_vpn_compound', fullBindings, catalog);
    hydrated.reconciliation_graph!.ipsec_tunnels = [
      {
        ...hydrated.reconciliation_graph!.ipsec_tunnels![0],
        id: 'tun-multi',
        cipher_suite: 'AES-256-GCM / SHA384',
        pfs_dh_group: 'DH14/20'
      }
    ];

    const calledEndpoints: Array<{ path: string; method: string; body?: any }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method || 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calledEndpoints.push({ path: url.pathname, method, body });

      if (url.pathname === '/api/status/') {
        return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
      }
      if (url.pathname === '/api/extras/statuses/') {
        return new Response(
          JSON.stringify({
            results: [
              { id: 'uuid-status-planned', name: 'Planned' },
              { id: 'uuid-status-active', name: 'Active' }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/dcim/locations/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'uuid-loc', name: 'pop-valmondois', location_type: { id: 'uuid-lt' } }]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/namespaces/') {
        return new Response(JSON.stringify({ results: [{ id: 'uuid-ns-global' }] }), { status: 200 });
      }
      if (method === 'GET') {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ id: `uuid-${calledEndpoints.length}`, ...(body || {}) }),
        { status: method === 'POST' ? 201 : 200 }
      );
    };

    const summary = await syncHydratedInventoryToNautobot(hydrated, {
      baseUrl: 'http://localhost:8080',
      token: 'mock-token',
      fetchImpl: mockFetch
    });

    expect(summary.errors).toEqual([]);
    const phase1Post = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-phase-1-policies/' && c.method === 'POST'
    );
    const phase2Post = calledEndpoints.find(
      (c) => c.path === '/api/vpn/vpn-phase-2-policies/' && c.method === 'POST'
    );
    expect(phase1Post?.body.encryption_algorithm).toEqual(['AES-256-GCM']);
    expect(phase1Post?.body.dh_group).toEqual(['14', '20']);
    expect(phase2Post?.body.encryption_algorithm).toEqual(['AES-256-GCM']);
    expect(phase2Post?.body.pfs_group).toEqual(['14', '20']);

    // Pull avec la politique Phase 2 normalisée (`['AES-256-GCM']`) vs `cipher_suite: 'AES-256-GCM / SHA384'` -> aucune fausse dérive
    const pullNoFalseDrift = await pullLiveInventoryFromNautobot(
      {
        subject_id: 'sub_vpn_compound',
        nautobot_planned_devices: [],
        reconciliation_graph: {
          ipsec_tunnels: [
            {
              id: 'tun-multi',
              cipher_suite: 'AES-256-GCM / SHA384',
              pfs_dh_group: 'DH14/20'
            }
          ]
        }
      } as any,
      {
        baseUrl: 'http://localhost:8080',
        token: 'mock-token',
        fetchImpl: async (input) => {
          const url = new URL(String(input));
          if (url.pathname === '/api/status/') {
            return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
          }
          if (url.pathname === '/api/vpn/vpn-phase-2-policies/') {
            return new Response(
              JSON.stringify({
                results: [
                  {
                    name: 'ipsec-prop-tun-multi',
                    encryption_algorithm: ['AES-256-GCM']
                  }
                ]
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ results: [] }), { status: 200 });
        }
      }
    );
    expect(pullNoFalseDrift.detectedDrifts).toEqual([]);
  });

  it('#454 — respecte les frontières de jeton r750/dl380 lors du pull live pour ne pas masquer de dérive entre Cisco-ASR-R7500 et PowerEdge R750', async () => {
    const buildMockFetch = (liveModel: string, deviceName: string): typeof fetch => async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/status/') {
        return new Response(JSON.stringify({ 'nautobot-version': '3.2.10' }), { status: 200 });
      }
      if (url.pathname === '/api/dcim/devices/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'dev-1',
                name: deviceName,
                device_type: { id: 'dt-1', model: liveModel },
                status: { id: 'st-1', name: 'Planned' }
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    };

    // Cas 1 : prévu `Cisco-ASR-R7500` vs live `PowerEdge R750` -> dérive OBLIGATOIRE (pas de faux match r750)
    const pullMismatch = await pullLiveInventoryFromNautobot(
      {
        subject_id: 'sub_r7500',
        nautobot_planned_devices: [
          { name: 'router-core-01', device_type: 'Cisco-ASR-R7500', status: 'Planned' }
        ]
      } as any,
      {
        baseUrl: 'http://localhost:8080',
        token: 'mock-token',
        fetchImpl: buildMockFetch('PowerEdge R750', 'router-core-01')
      }
    );
    expect(pullMismatch.detectedDrifts.some((d) => d.includes('device_type'))).toBe(true);
    expect(pullMismatch.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'attribute_mismatch',
          attributeKey: 'device_type',
          expected: 'Cisco-ASR-R7500',
          observed: 'Dell-PowerEdge-R750-Telco'
        })
      ])
    );

    // Cas 2 : prévu `Dell-PowerEdge-R750-Telco` vs live `Cisco-ASR-R7500` -> dérive OBLIGATOIRE
    const pullReverseMismatch = await pullLiveInventoryFromNautobot(
      {
        subject_id: 'sub_r750',
        nautobot_planned_devices: [
          { name: 'srv-bm-01', device_type: 'Dell-PowerEdge-R750-Telco', status: 'Planned' }
        ]
      } as any,
      {
        baseUrl: 'http://localhost:8080',
        token: 'mock-token',
        fetchImpl: buildMockFetch('Cisco-ASR-R7500', 'srv-bm-01')
      }
    );
    expect(pullReverseMismatch.detectedDrifts.some((d) => d.includes('device_type'))).toBe(true);
    expect(pullReverseMismatch.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'attribute_mismatch',
          attributeKey: 'device_type',
          expected: 'Dell-PowerEdge-R750-Telco',
          observed: 'Cisco-ASR-R7500'
        })
      ])
    );

    // Cas 3 : prévu `Cisco-DL3800` vs live `ProLiant DL380` -> dérive OBLIGATOIRE (pas de faux match dl380)
    const pullDl3800Mismatch = await pullLiveInventoryFromNautobot(
      {
        subject_id: 'sub_dl3800',
        nautobot_planned_devices: [
          { name: 'srv-dl-01', device_type: 'Cisco-DL3800', status: 'Planned' }
        ]
      } as any,
      {
        baseUrl: 'http://localhost:8080',
        token: 'mock-token',
        fetchImpl: buildMockFetch('ProLiant DL380', 'srv-dl-01')
      }
    );
    expect(pullDl3800Mismatch.detectedDrifts.some((d) => d.includes('device_type'))).toBe(true);

    // Cas 4 : famille légitime `Dell-PowerEdge-R750-Telco` vs `PowerEdge R750` -> aucune dérive
    const pullFamilyOk = await pullLiveInventoryFromNautobot(
      {
        subject_id: 'sub_r750_ok',
        nautobot_planned_devices: [
          { name: 'srv-bm-01', device_type: 'Dell-PowerEdge-R750-Telco', status: 'Planned' }
        ]
      } as any,
      {
        baseUrl: 'http://localhost:8080',
        token: 'mock-token',
        fetchImpl: buildMockFetch('PowerEdge R750', 'srv-bm-01')
      }
    );
    expect(pullFamilyOk.detectedDrifts).toEqual([]);
  });
});
