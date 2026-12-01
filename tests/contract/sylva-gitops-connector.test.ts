import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  SYLVA_GITOPS_CONNECTOR_NAME,
  SYLVA_GITOPS_CONNECTOR_VERSION,
  SylvaGitopsConnector
} from '../../connectors/sylvaGitopsConnector.js';
import {
  buildSylvaBundleFromNautobot,
  extractNautobotMarkers,
  sanitizeManifests,
  unscopeNautobotName,
  type NautobotSylvaSnapshot
} from '../../connectors/sylvaBundleBuilder.js';
import { GitopsForgeAdapter } from '../../connectors/gitopsForgeAdapter.js';
import {
  runConnectorComplianceKit,
  wrapSylvaGitopsConnectorForCompliance
} from '../../connectors/complianceKit.js';
import {
  evaluateSylvaGoldenRules,
  validateSylvaWorkloadClusterSchema
} from '../../src/lib/server/edp/sylvaValidation.js';

function parseScalar(raw: string): unknown {
  const t = raw.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t === 'null') return null;
  if (t === '[]') return [];
  if (t === '{}') return {};
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t.startsWith('"') && t.endsWith('"')) {
    return JSON.parse(t);
  }
  return t;
}

/**
 * Parseur YAML minimaliste pour valider dans les tests le contenu YAML réellement émis
 * par `serializeToDeterministicYaml` contre Ajv + OPA Rego.
 */
function parseDeterministicYamlForTest(yamlText: string): Record<string, unknown> {
  const lines = yamlText
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0 && !l.trimStart().startsWith('#'));

  function parseBlock(startIdx: number, baseIndent: number): [unknown, number] {
    if (startIdx >= lines.length) return [{}, startIdx];
    const firstTrimmed = lines[startIdx].trimStart();
    if (firstTrimmed.startsWith('- ')) {
      const arr: unknown[] = [];
      let i = startIdx;
      while (i < lines.length) {
        const line = lines[i];
        const indent = line.length - line.trimStart().length;
        if (indent < baseIndent) break;
        if (indent > baseIndent) break;
        const trimmed = line.trimStart();
        if (!trimmed.startsWith('- ')) break;
        const rest = trimmed.slice(2);
        const colonIdx = rest.indexOf(':');
        if (colonIdx !== -1 && !rest.startsWith('"')) {
          const obj: Record<string, unknown> = {};
          const k = rest.slice(0, colonIdx).trim();
          const vRaw = rest.slice(colonIdx + 1).trim();
          if (vRaw === '') {
            const [child, nextI] = parseBlock(i + 1, baseIndent + 4);
            obj[k] = child;
            i = nextI;
          } else {
            obj[k] = parseScalar(vRaw);
            i += 1;
          }
          if (i < lines.length) {
            const nextIndent = lines[i].length - lines[i].trimStart().length;
            if (nextIndent === baseIndent + 2 && !lines[i].trimStart().startsWith('- ')) {
              const [moreProps, nextI] = parseBlock(i, baseIndent + 2);
              Object.assign(obj, moreProps as Record<string, unknown>);
              i = nextI;
            }
          }
          arr.push(obj);
        } else {
          arr.push(parseScalar(rest));
          i += 1;
        }
      }
      return [arr, i];
    }

    const obj: Record<string, unknown> = {};
    let i = startIdx;
    while (i < lines.length) {
      const line = lines[i];
      const indent = line.length - line.trimStart().length;
      if (indent < baseIndent) break;
      if (indent > baseIndent) break;
      const trimmed = line.trimStart();
      if (trimmed.startsWith('- ')) break;
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) {
        i += 1;
        continue;
      }
      const rawKey = trimmed.slice(0, colonIdx).trim();
      const key =
        rawKey.startsWith('"') && rawKey.endsWith('"') ? (JSON.parse(rawKey) as string) : rawKey;
      const valRaw = trimmed.slice(colonIdx + 1).trim();
      if (valRaw === '') {
        const nextLine = lines[i + 1];
        const nextIndent = nextLine ? nextLine.length - nextLine.trimStart().length : -1;
        if (nextIndent > indent) {
          const [child, nextI] = parseBlock(i + 1, nextIndent);
          obj[key] = child;
          i = nextI;
        } else {
          obj[key] = {};
          i += 1;
        }
      } else {
        obj[key] = parseScalar(valRaw);
        i += 1;
      }
    }
    return [obj, i];
  }

  const [parsed] = parseBlock(0, 0);
  return parsed as Record<string, unknown>;
}

const VALID_TOKEN = 'sylva-connector-lp-token-2026';

function createMarkedMarkers(overrides: Record<string, unknown> = {}) {
  return {
    archinex_project: 'proj-alpha',
    archinex_subject_id: 'sub-core-ran',
    archinex_decision_id: 'dec-core-ran-01',
    archinex_decision_revision: 4,
    archinex_clause_refs: '["REQ-SEC-01","REQ-NET-02"]',
    archinex_intent_hash:
      'v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ...overrides
  };
}

describe('Connecteur de référence Sylva GitOps derrière Nautobot (#381)', () => {
  it('détermine les marqueurs REST & GraphQL, dés-scope <scope>-- dynamiquement et ignore les objets non marqués', async () => {
    const reqLog: string[] = [];
    const restMockFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      reqLog.push(url.pathname + url.search);

      if (url.pathname === '/api/tenancy/tenants/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'ten-1',
                name: 'proj-alpha--operator-core',
                tags: [{ name: 'project-proj-alpha' }],
                custom_fields: createMarkedMarkers()
              },
              {
                id: 'ten-unmarked',
                name: 'legacy-third-party-tenant',
                custom_fields: {}
              }
            ],
            next: null
          }),
          { status: 200 }
        );
      }

      if (url.pathname === '/api/dcim/devices/') {
        const page = url.searchParams.get('page');
        if (!page) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 'dev-1',
                  name: 'proj-alpha--srv-edge-01',
                  role: { name: 'telco-baremetal-worker' },
                  device_type: { model: 'PowerEdge R750' },
                  comments:
                    'Pool Sylva : cnf-sriov-pool | Profil : SR-IOV DPDK | OOB : 192.0.2.11 | PDU : PDU-A + PDU-B',
                  tags: [{ name: 'zone-oam' }, { name: 'project-proj-alpha' }],
                  primary_ip4: { address: '192.0.2.11/24' },
                  custom_fields: createMarkedMarkers()
                }
              ],
              next: 'http://nautobot.local/api/dcim/devices/?limit=200&page=2'
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'dev-unmarked',
                name: 'switch-manual-tor-01',
                role: { name: 'leaf-switch' },
                custom_fields: {}
              },
              {
                id: 'dev-2',
                name: 'proj-alpha--srv-edge-02',
                role: { name: 'telco-baremetal-worker' },
                device_type: { model: 'ProLiant DL380' },
                comments:
                  'Pool Sylva : control-nis2-pool | Profil : NIS2 Hardened | OOB : 192.0.2.12 | PDU : PDU-A + PDU-B',
                tags: [{ name: 'zone-user-plane' }, { name: 'project-proj-alpha' }],
                custom_fields: createMarkedMarkers()
              }
            ],
            next: null
          }),
          { status: 200 }
        );
      }

      if (url.pathname === '/api/dcim/interfaces/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'if-1',
                device: { id: 'dev-1' },
                name: 'eth0',
                mgmt_only: false,
                mac_address: '52:54:00:aa:bb:01'
              }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.pathname === '/api/ipam/prefixes/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'pfx-1',
                prefix: '192.0.2.0/24',
                custom_fields: createMarkedMarkers()
              }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.pathname === '/api/ipam/vlans/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'vlan-1',
                vid: 1403,
                name: 'proj-alpha--vlan-sriov',
                custom_fields: createMarkedMarkers()
              }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.pathname === '/api/ipam/ip-addresses/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'ip-1',
                address: '192.0.2.11/24',
                custom_fields: createMarkedMarkers()
              }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.pathname === '/api/ipam/vrfs/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'vrf-1',
                name: 'proj-alpha--vrf-oam',
                description: 'VRF Zone OAM | Isolation : strict | Bastion : requis'
              }
            ]
          }),
          { status: 200 }
        );
      }

      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    };

    const connector = new SylvaGitopsConnector({
      baseUrl: 'http://nautobot.local',
      nautobotToken: VALID_TOKEN,
      fetchImpl: restMockFetch
    });

    const restRead = await connector.readMarkedInventory({ projectId: 'proj-alpha' });
    expect(restRead.reachable).toBe(true);
    expect(restRead.mode).toBe('live');
    expect(restRead.ignoredUnmarkedCount).toBe(2);
    expect(restRead.snapshot.tenants).toHaveLength(1);
    expect(restRead.snapshot.devices).toHaveLength(2);
    expect(restRead.consumedObjects.map((o) => o.objectPath)).toEqual([
      '/api/tenancy/tenants/ten-1/',
      '/api/dcim/devices/dev-1/',
      '/api/dcim/devices/dev-2/',
      '/api/ipam/prefixes/pfx-1/',
      '/api/ipam/vlans/vlan-1/',
      '/api/ipam/ip-addresses/ip-1/'
    ]);
    expect(reqLog.some((p) => p.includes('page=2'))).toBe(true);
    expect(unscopeNautobotName('proj-alpha--srv-edge-01', 'proj-alpha')).toBe('srv-edge-01');

    // GraphQL mode avec _custom_field_data
    const gqlRead = await connector.readMarkedInventory({
      queryMode: 'graphql',
      projectId: 'proj-alpha',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: {
              tenants: [
                {
                  id: 'ten-gql-1',
                  name: 'proj-alpha--operator-core',
                  _custom_field_data: createMarkedMarkers({ archinex_decision_revision: 5 })
                }
              ],
              devices: [
                {
                  id: 'dev-gql-1',
                  name: 'proj-alpha--srv-gql-01',
                  role: { name: 'telco-baremetal-worker' },
                  device_type: { model: 'PowerEdge R750' },
                  comments: 'Pool Sylva : sylva-sriov | Profil : SR-IOV | OOB : 192.0.2.20',
                  _custom_field_data: createMarkedMarkers({ archinex_decision_revision: 5 }),
                  interfaces: [
                    {
                      id: 'if-gql-1',
                      name: 'eth0',
                      mgmt_only: false,
                      mac_address: '52:54:00:11:22:33'
                    }
                  ]
                },
                {
                  id: 'dev-gql-unmarked',
                  name: 'unmarked-switch',
                  _custom_field_data: {}
                }
              ],
              prefixes: [],
              vlans: [],
              ip_addresses: [],
              vrfs: []
            }
          }),
          { status: 200 }
        )
    });

    expect(gqlRead.reachable).toBe(true);
    expect(gqlRead.queryMode).toBe('graphql');
    expect(gqlRead.snapshot.devices).toHaveLength(1);
    expect(gqlRead.ignoredUnmarkedCount).toBe(1);
    expect(extractNautobotMarkers(gqlRead.snapshot.devices[0]).decisionRevision).toBe(5);
  });

  it('génère un bundle Sylva déterministe assaini (values.yaml + workload-cluster.yaml + tenantWorkloads) conforme au schéma JSON et aux 15 Golden Rules OPA', async () => {
    const snapshot: NautobotSylvaSnapshot = {
      tenants: [
        {
          id: 'ten-1',
          name: 'proj-alpha--operator-core',
          custom_fields: createMarkedMarkers()
        }
      ],
      devices: [
        {
          id: 'dev-2',
          name: 'proj-alpha--srv-nis2-02',
          role: { name: 'telco-baremetal-worker' },
          device_type: { model: 'ProLiant DL380' },
          comments: 'Pool Sylva : pool-nis2 | Profil : cilium-nis2 | OOB : 192.0.2.22',
          tags: [{ name: 'zone-oam' }],
          custom_fields: createMarkedMarkers()
        },
        {
          id: 'dev-1',
          name: 'proj-alpha--srv-sriov-01',
          role: { name: 'telco-baremetal-worker' },
          device_type: { model: 'PowerEdge R750' },
          comments: 'Pool Sylva : pool-sriov | Profil : sriov-dpdk | OOB : 192.0.2.21',
          tags: [{ name: 'zone-user-plane' }],
          custom_fields: createMarkedMarkers()
        }
      ],
      interfacesByDeviceId: {
        'dev-1': [
          {
            name: 'eth0',
            mgmt_only: false,
            mac_address: '52:54:00:cc:dd:01'
          }
        ]
      },
      prefixes: [{ id: 'p-1', prefix: '192.0.2.0/24', custom_fields: createMarkedMarkers() }],
      vlans: [{ id: 'v-1', vid: 1403, name: 'proj-alpha--vlan-sriov', custom_fields: createMarkedMarkers() }],
      ipAddresses: [{ id: 'ip-1', address: '192.0.2.21/24', custom_fields: createMarkedMarkers() }],
      vrfs: [{ id: 'vrf-1', name: 'proj-alpha--vrf-oam', description: 'VRF Zone OAM | Isolation : strict | Bastion : requis' }]
    };

    const bundleA = buildSylvaBundleFromNautobot(snapshot, {
      projectScope: 'proj-alpha',
      exportedAt: '2026-11-29T08:00:00.000Z'
    });
    const bundleB = buildSylvaBundleFromNautobot(
      {
        ...snapshot,
        devices: [...snapshot.devices].reverse()
      },
      {
        projectScope: 'proj-alpha',
        exportedAt: '2026-11-29T09:00:00.000Z'
      }
    );

    expect(bundleA.valuesYaml).toBe(bundleB.valuesYaml);
    expect(bundleA.workloadClusterManifestYaml).toBe(bundleB.workloadClusterManifestYaml);
    expect(bundleA.sha256).toBe(bundleB.sha256);
    expect(bundleA.targetPath).toBe(`workload-clusters/${bundleA.clusterName}/values.yaml`);
    expect(bundleA.workloadClusterManifestPath).toBe(
      `workload-clusters/${bundleA.clusterName}/workload-cluster.yaml`
    );
    expect(bundleA.tenantWorkloads).toHaveLength(1);
    expect(bundleA.tenantWorkloads[0].path).toBe('workloads/tenants/operator-core/namespace.yaml');

    // Validation anti-secrets de sanitizeManifests
    const dirty = sanitizeManifests([
      { kind: 'Secret', metadata: { name: 'leaked' } },
      { kind: 'ConfigMap', bmc_password: 'raw-secret-password', token: 'ghp_xxx', ok: 'value' }
    ]) as Array<Record<string, unknown>>;
    expect(dirty).toHaveLength(1);
    expect(dirty[0].bmc_password).toBe('[REDACTED_SECRET]');
    expect(dirty[0].token).toBe('[REDACTED_SECRET]');
    expect(dirty[0].ok).toBe('value');

    // Validation réelle du workload-cluster.yaml généré contre le schéma JSON + OPA 15/15
    const parsedManifest = parseDeterministicYamlForTest(bundleA.workloadClusterManifestYaml);
    const schemaCheck = validateSylvaWorkloadClusterSchema(parsedManifest);
    expect(schemaCheck.errors).toEqual([]);
    expect(schemaCheck.valid).toBe(true);

    const opaCheck = await evaluateSylvaGoldenRules(parsedManifest);
    expect(opaCheck.violations).toEqual([]);
    expect(opaCheck.verdict).toBe('compliant');
    expect(opaCheck.passedRulesCount).toBe(15);
  });

  it('supporte Forgejo, GitHub et GitLab dans GitopsForgeAdapter et exécute le write-back #399 (Tenant sans status, Device/Prefix/VLAN/IP avec status)', async () => {
    const sampleBundle = buildSylvaBundleFromNautobot({
      tenants: [{ id: 'ten-1', name: 'operator-core', custom_fields: createMarkedMarkers() }],
      devices: [
        {
          id: 'dev-1',
          name: 'srv-01',
          comments: 'Pool Sylva : worker-pool | Profil : cilium-nis2 | OOB : 192.0.2.10',
          custom_fields: createMarkedMarkers()
        }
      ],
      prefixes: [],
      vlans: [],
      ipAddresses: []
    });

    // 1. GitHub parity
    const ghRequests: Array<{ url: string; method: string; auth: string | null }> = [];
    const ghAdapter = new GitopsForgeAdapter({
      provider: 'github',
      baseUrl: 'http://github-mock.local',
      token: 'ghp-test-token',
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        ghRequests.push({
          url,
          method,
          auth: new Headers(init?.headers).get('Authorization')
        });
        if (url.endsWith('/git/ref/heads/main')) {
          return new Response(JSON.stringify({ object: { sha: 'base-sha-123' } }), { status: 200 });
        }
        if (url.endsWith('/git/refs') && method === 'POST') {
          return new Response(JSON.stringify({ ref: 'refs/heads/x' }), { status: 201 });
        }
        if (url.includes('/contents/') && method === 'GET') {
          return new Response('{}', { status: 404 });
        }
        if (url.includes('/contents/') && method === 'PUT') {
          return new Response(JSON.stringify({ content: { sha: 'new' } }), { status: 201 });
        }
        if (url.endsWith('/pulls') && method === 'POST') {
          return new Response(
            JSON.stringify({ number: 88, html_url: 'https://github.com/org/repo/pull/88' }),
            { status: 201 }
          );
        }
        return new Response('{}', { status: 404 });
      }
    });
    const ghRes = await ghAdapter.pushSylvaExportAndOpenPr({
      owner: 'org',
      repo: 'repo',
      bundle: sampleBundle
    });
    expect(ghRes.mode).toBe('github_pr');
    expect(ghRes.pullRequestNumber).toBe(88);
    expect(ghRes.pullRequestUrl).toBe('https://github.com/org/repo/pull/88');
    expect(ghRequests.every((r) => r.auth === 'Bearer ghp-test-token')).toBe(true);
    expect(ghAdapter.buildWriteBackPayload(ghRes, 4).evidence_ref).toBe(
      'https://github.com/org/repo/pull/88'
    );

    // 2. GitLab parity
    const glRequests: Array<{ url: string; method: string; token: string | null }> = [];
    const glAdapter = new GitopsForgeAdapter({
      provider: 'gitlab',
      baseUrl: 'http://gitlab-mock.local',
      token: 'glpat-test-token',
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        glRequests.push({
          url,
          method,
          token: new Headers(init?.headers).get('PRIVATE-TOKEN')
        });
        if (url.includes('/repository/branches/') || url.includes('/repository/files/')) {
          return new Response('{}', { status: 404 });
        }
        if (url.endsWith('/repository/commits') && method === 'POST') {
          return new Response(JSON.stringify({ id: 'commit-sha' }), { status: 201 });
        }
        if (url.endsWith('/merge_requests') && method === 'POST') {
          return new Response(
            JSON.stringify({ iid: 19, web_url: 'https://gitlab.com/org/repo/-/merge_requests/19' }),
            { status: 201 }
          );
        }
        return new Response('{}', { status: 404 });
      }
    });
    const glRes = await glAdapter.pushSylvaExportAndOpenPr({
      owner: 'org',
      repo: 'repo',
      bundle: sampleBundle
    });
    expect(glRes.mode).toBe('gitlab_mr');
    expect(glRes.pullRequestNumber).toBe(19);
    expect(glRes.pullRequestUrl).toBe('https://gitlab.com/org/repo/-/merge_requests/19');
    expect(glRequests.every((r) => r.token === 'glpat-test-token')).toBe(true);
    expect(glAdapter.buildWriteBackPayload(glRes, 4).evidence_ref).toBe(
      'https://gitlab.com/org/repo/-/merge_requests/19'
    );

    // 3. End-to-end SylvaGitopsConnector: Nautobot -> Forgejo PR -> Write-back #399 sur les 5 types
    const patches: Array<{ path: string; body: Record<string, any> }> = [];
    const nautobotFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method || 'GET';
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body || '{}'));
        patches.push({ path: url.pathname, body });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.pathname === '/api/tenancy/tenants/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'ten-1', name: 'operator-core', custom_fields: createMarkedMarkers() }]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/dcim/devices/') {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'dev-1',
                name: 'srv-01',
                comments: 'Pool Sylva : worker-pool | Profil : cilium-nis2 | OOB : 192.0.2.10',
                custom_fields: createMarkedMarkers()
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/prefixes/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'pfx-1', prefix: '192.0.2.0/24', custom_fields: createMarkedMarkers() }]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/vlans/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'vlan-1', vid: 1403, name: 'vlan-sriov', custom_fields: createMarkedMarkers() }]
          }),
          { status: 200 }
        );
      }
      if (url.pathname === '/api/ipam/ip-addresses/') {
        return new Response(
          JSON.stringify({
            results: [{ id: 'ip-1', address: '192.0.2.10/24', custom_fields: createMarkedMarkers() }]
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    };

    const forgejoFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || 'GET';
      if (url.includes('/api/v1/repos/') && method === 'GET' && !url.includes('/contents/')) {
        return new Response(JSON.stringify({ html_url: 'http://forgejo.local/org/sylva' }), {
          status: 200
        });
      }
      if (url.endsWith('/branches') && method === 'POST') {
        return new Response(JSON.stringify({ name: 'ok' }), { status: 201 });
      }
      if (url.includes('/contents/') && method === 'GET') {
        return new Response('{}', { status: 404 });
      }
      if (url.includes('/contents/') && method === 'POST') {
        return new Response(JSON.stringify({ content: { sha: 's' } }), { status: 201 });
      }
      if (url.endsWith('/pulls') && method === 'POST') {
        return new Response(
          JSON.stringify({ number: 55, html_url: 'http://forgejo.local/org/sylva/pulls/55' }),
          { status: 201 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const connector = new SylvaGitopsConnector({
      baseUrl: 'http://nautobot.local',
      env: { NAUTOBOT_TOKEN_SYLVA_GITOPS_CONNECTOR: VALID_TOKEN },
      fetchImpl: nautobotFetch,
      forge: {
        provider: 'forgejo',
        baseUrl: 'http://forgejo.local',
        token: 'forgejo-tok',
        fetchImpl: forgejoFetch
      }
    });

    // Dry-run ne touche ni à la forge ni à Nautobot en PATCH
    const dryRes = await connector.syncNautobotToSylvaGitops({
      owner: 'org',
      repo: 'sylva',
      dryRun: true
    });
    expect(dryRes.mode).toBe('dry_run');
    expect(dryRes.applied).toBe(false);
    expect(dryRes.bundle).toBeDefined();
    expect(patches).toHaveLength(0);

    // Sync réel -> PR Forgejo + write-back sur les 5 objets
    const syncRes = await connector.syncNautobotToSylvaGitops({
      owner: 'org',
      repo: 'sylva'
    });
    expect(syncRes.reachable).toBe(true);
    expect(syncRes.mode).toBe('live');
    expect(syncRes.applied).toBe(true);
    expect(syncRes.forgeResult?.pullRequestUrl).toBe('http://forgejo.local/org/sylva/pulls/55');
    expect(patches).toHaveLength(5);

    const tenantPatch = patches.find((p) => p.path === '/api/tenancy/tenants/ten-1/');
    expect(tenantPatch).toBeDefined();
    expect(tenantPatch?.body.status).toBeUndefined();
    expect(tenantPatch?.body.custom_fields).toMatchObject({
      realized_status: 'staged',
      realized_revision: '4',
      realized_by: `${SYLVA_GITOPS_CONNECTOR_NAME}@${SYLVA_GITOPS_CONNECTOR_VERSION}`,
      evidence_ref: 'http://forgejo.local/org/sylva/pulls/55'
    });

    for (const nonTenantPath of [
      '/api/dcim/devices/dev-1/',
      '/api/ipam/prefixes/pfx-1/',
      '/api/ipam/vlans/vlan-1/',
      '/api/ipam/ip-addresses/ip-1/'
    ]) {
      const p = patches.find((x) => x.path === nonTenantPath);
      expect(p?.body.status).toBe('Staged');
      expect(Object.keys(p?.body.custom_fields || {}).some((k) => k.startsWith('archinex_'))).toBe(
        false
      );
    }
  });

  it('applique le moindre privilège sur le jeton et dégrade proprement si Nautobot ou la forge sont hors-ligne', async () => {
    // Rejet du jeton partagé NAUTOBOT_TOKEN et du jeton admin de dev
    const sharedRejected = new SylvaGitopsConnector({
      env: {
        NAUTOBOT_TOKEN: 'shared-admin-secret',
        NAUTOBOT_TOKEN_SYLVA_GITOPS_CONNECTOR: 'shared-admin-secret'
      },
      fetchImpl: async () => {
        throw new Error('Should not be called');
      }
    });
    const sharedRes = await sharedRejected.syncNautobotToSylvaGitops({
      owner: 'org',
      repo: 'sylva'
    });
    expect(sharedRes.applied).toBe(false);
    expect(sharedRes.mode).toBe('degraded');
    expect(sharedRes.errors[0]).toMatch(/moindre privilège/i);

    const devAdminRejected = new SylvaGitopsConnector({
      nautobotToken: '0123456789abcdef0123456789abcdef01234567',
      fetchImpl: async () => {
        throw new Error('Should not be called');
      }
    });
    const devRes = await devAdminRejected.readMarkedInventory();
    expect(devRes.mode).toBe('degraded');
    expect(devRes.errors[0]).toMatch(/moindre privilège/i);

    // Nautobot hors-ligne -> dégradation propre
    const offlineNautobot = new SylvaGitopsConnector({
      nautobotToken: VALID_TOKEN,
      fetchImpl: async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:8080');
      }
    });
    const offlineRes = await offlineNautobot.syncNautobotToSylvaGitops({
      owner: 'org',
      repo: 'sylva'
    });
    expect(offlineRes.reachable).toBe(false);
    expect(offlineRes.mode).toBe('degraded');
    expect(offlineRes.applied).toBe(false);

    // Forge hors-ligne -> dégradation propre sans write-back falsifié
    const writeAttempts: string[] = [];
    const offlineForgeConnector = new SylvaGitopsConnector({
      nautobotToken: VALID_TOKEN,
      fetchImpl: async (input, init) => {
        const url = new URL(String(input));
        if (init?.method === 'PATCH') writeAttempts.push(url.pathname);
        if (url.pathname === '/api/dcim/devices/') {
          return new Response(
            JSON.stringify({
              results: [{ id: 'dev-1', name: 'srv-01', custom_fields: createMarkedMarkers() }]
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      },
      forge: {
        provider: 'forgejo',
        baseUrl: 'http://forgejo.local',
        token: 'forge-tok',
        fetchImpl: async () => {
          throw new Error('connect ECONNREFUSED 127.0.0.1:3001');
        }
      }
    });
    const forgeFailRes = await offlineForgeConnector.syncNautobotToSylvaGitops({
      owner: 'org',
      repo: 'sylva'
    });
    expect(forgeFailRes.reachable).toBe(false);
    expect(forgeFailRes.mode).toBe('degraded');
    expect(forgeFailRes.applied).toBe(false);
    expect(writeAttempts).toHaveLength(0);
  });

  it('passe 7/7 vérifications du kit de conformité #399 et respecte le découplage strict connectors/ ↔ src/', async () => {
    const report = await runConnectorComplianceKit(wrapSylvaGitopsConnectorForCompliance());
    expect(report.passed).toBe(true);
    expect(report.passedCount).toBe(7);
    expect(report.totalCount).toBe(7);

    const root = process.cwd();
    const walk = (dir: string, exts: RegExp): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          return entry.name === 'generated' ? [] : walk(full, exts);
        }
        return entry.isFile() && exts.test(entry.name) ? [full] : [];
      });

    const connectorFiles = walk(resolve(root, 'connectors'), /\.(ts|js)$/);
    const connectorOffenders = connectorFiles.filter((file) => {
      const content = readFileSync(file, 'utf-8');
      return /from\s+['"][^'"]*\/src\//m.test(content) || /from\s+['"]\$lib\//m.test(content);
    });
    expect(connectorOffenders).toEqual([]);

    const srcFiles = walk(resolve(root, 'src'), /\.(ts|js|svelte)$/);
    const srcOffenders = srcFiles.filter((file) => {
      const content = readFileSync(file, 'utf-8');
      return /from\s+['"][^'"]*(?:edp\/adapters|\/adapters\/|connectors\/)/m.test(content);
    });
    expect(srcOffenders).toEqual([]);
  });
});
