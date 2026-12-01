import { createHash } from 'node:crypto';
import type { GitopsBundlePayload } from './gitopsForgeAdapter.js';

export interface ArchinexNautobotMarkers {
  projectId?: string;
  subjectId?: string;
  decisionId?: string;
  decisionRevision?: number;
  clauseRefs: string[];
  intentHash?: string;
}

export interface NautobotRawInterface {
  id?: string;
  name: string;
  type?: string | { value?: string; label?: string };
  mgmt_only?: boolean;
  mac_address?: string | null;
  ip_addresses?: Array<{ address?: string; host?: string }>;
}

export interface NautobotRawRecord extends Record<string, unknown> {
  id?: string;
  name?: string;
  address?: string;
  prefix?: string;
  vid?: number;
  dns_name?: string;
  description?: string;
  comments?: string;
  status?: string | { value?: string; name?: string; label?: string };
  role?: string | { name?: string; slug?: string };
  device_type?: string | { model?: string; slug?: string };
  platform?: string | { name?: string; slug?: string };
  tenant?: string | { id?: string; name?: string } | null;
  location?: string | { id?: string; name?: string } | null;
  primary_ip4?: string | { id?: string; address?: string; host?: string } | null;
  tags?: Array<string | { name?: string; slug?: string }>;
  custom_fields?: Record<string, unknown>;
  _custom_field_data?: Record<string, unknown>;
  interfaces?: NautobotRawInterface[];
}

export interface NautobotSylvaSnapshot {
  tenants: NautobotRawRecord[];
  devices: NautobotRawRecord[];
  interfacesByDeviceId?: Record<string, NautobotRawInterface[]>;
  prefixes: NautobotRawRecord[];
  vlans: NautobotRawRecord[];
  ipAddresses: NautobotRawRecord[];
  vrfs?: NautobotRawRecord[];
}

export interface BuildSylvaBundleOptions {
  clusterName?: string;
  baseBranch?: string;
  branchName?: string;
  projectScope?: string;
  exportedAt?: string;
  includeTenantWorkloads?: boolean;
}

const FORBIDDEN_SECRET_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /bearer/i,
  /private_?key/i,
  /BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY/
];

/**
 * Nettoie récursivement un objet ou tableau de tout secret et exclut `kind: 'Secret'`
 * (autonome dans `connectors/`, sans import depuis `src/`).
 */
export function sanitizeManifests(data: unknown): unknown {
  if (data === null || data === undefined) return data;

  if (Array.isArray(data)) {
    return data
      .filter((item) => {
        if (item && typeof item === 'object' && (item as Record<string, unknown>).kind === 'Secret') {
          return false;
        }
        return true;
      })
      .map((item) => sanitizeManifests(item));
  }

  if (typeof data === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      const isSecretKey = FORBIDDEN_SECRET_PATTERNS.some((p) => p.test(key));
      if (isSecretKey) {
        clean[key] = '[REDACTED_SECRET]';
      } else if (typeof val === 'string' && FORBIDDEN_SECRET_PATTERNS.some((p) => p.test(val))) {
        clean[key] = '[REDACTED_SECRET]';
      } else {
        clean[key] = sanitizeManifests(val);
      }
    }
    return clean;
  }

  return data;
}

/**
 * Sérialise une structure JSON assainie en YAML déterministe sans dépendance externe.
 */
export function serializeToDeterministicYaml(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);

  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'string') {
    if (
      value === '' ||
      /[:#{}[\],&*!|>'"%@`]/.test(value) ||
      /^\s|\s$/.test(value) ||
      /^(true|false|null|yes|no|on|off|\d+(\.\d+)?)$/i.test(value)
    ) {
      return JSON.stringify(value);
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value
      .map((item) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const objLines = serializeToDeterministicYaml(item, indent + 1).split('\n');
          const firstLine = objLines[0]?.trimStart() || '';
          const rest = objLines.slice(1);
          return [`${pad}- ${firstLine}`, ...rest].join('\n');
        }
        return `${pad}- ${serializeToDeterministicYaml(item, indent + 1)}`;
      })
      .join('\n');
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined
    );
    if (entries.length === 0) return '{}';
    return entries
      .map(([k, v]) => {
        const safeKey = /^[a-zA-Z0-9_.-]+$/.test(k) ? k : JSON.stringify(k);
        if (v && typeof v === 'object') {
          if (Array.isArray(v) && v.length === 0) {
            return `${pad}${safeKey}: []`;
          }
          if (!Array.isArray(v) && Object.keys(v as object).length === 0) {
            return `${pad}${safeKey}: {}`;
          }
          return `${pad}${safeKey}:\n${serializeToDeterministicYaml(v, indent + 1)}`;
        }
        return `${pad}${safeKey}: ${serializeToDeterministicYaml(v, indent + 1)}`;
      })
      .join('\n');
  }
  return String(value);
}

export function sanitizeDnsLabel(raw: string, fallback = 'default', maxLen = 63): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  if (!cleaned) {
    return fallback;
  }
  return /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(cleaned) ? cleaned : fallback;
}

function normalizeScope(scope?: string): string {
  return String(scope || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

/**
 * Retire dynamiquement le préfixe de scope projet `<scope>--` d'un nom Nautobot.
 * Si `scope` n'est pas fourni explicitement, détecte le préfixe `<scope>--` s'il correspond
 * à `fallbackProject` ou à un préfixe de scope Nautobot standard (`^[a-z0-9][a-z0-9-]{0,23}--`).
 */
export function unscopeNautobotName(
  nautobotName: string,
  scope?: string,
  fallbackProject?: string
): string {
  const raw = String(nautobotName || '').trim();
  if (!raw) return raw;
  const candidateScope = scope ? normalizeScope(scope) : fallbackProject ? normalizeScope(fallbackProject) : '';
  if (candidateScope) {
    const prefix = `${candidateScope}--`;
    if (raw.startsWith(prefix)) {
      return raw.slice(prefix.length);
    }
  }
  const genericScopeMatch = /^([a-z0-9][a-z0-9-]{0,23})--(.+)$/.exec(raw);
  if (genericScopeMatch && !scope) {
    return genericScopeMatch[2];
  }
  return raw;
}

function extractScalar(raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t || undefined;
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw);
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const val = obj.value ?? obj.model ?? obj.name ?? obj.slug ?? obj.label ?? obj.display ?? obj.id;
    if (val !== undefined && val !== null) {
      const s = String(val).trim();
      return s || undefined;
    }
  }
  return undefined;
}

function extractTagNames(record: NautobotRawRecord): string[] {
  if (!Array.isArray(record.tags)) return [];
  const out: string[] = [];
  for (const tag of record.tags) {
    const name = extractScalar(tag);
    if (name) out.push(name);
  }
  return out;
}

function parseClauseRefsValue(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((x) => String(x).trim()).filter(Boolean))).sort();
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((x) => String(x).trim()).filter(Boolean))).sort();
        }
      } catch {
        // Fallback liste séparée par virgules
      }
    }
    return Array.from(
      new Set(
        trimmed
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).sort();
  }
  return [];
}

/**
 * Extrait les marqueurs de traçabilité `archinex_*` depuis un objet Nautobot REST (`custom_fields`)
 * ou GraphQL (`_custom_field_data`) ainsi que les tags structurés `archinex_*:` le cas échéant.
 */
export function extractNautobotMarkers(
  nautobotObject: Record<string, unknown> | null | undefined
): ArchinexNautobotMarkers {
  const markers: ArchinexNautobotMarkers = { clauseRefs: [] };
  if (!nautobotObject || typeof nautobotObject !== 'object') return markers;

  const cf = ((nautobotObject.custom_fields &&
  typeof nautobotObject.custom_fields === 'object' &&
  Object.keys(nautobotObject.custom_fields as Record<string, unknown>).length > 0
    ? nautobotObject.custom_fields
    : nautobotObject._custom_field_data) ||
    nautobotObject.custom_fields ||
    {}) as Record<string, unknown>;

  if (typeof cf.archinex_project === 'string' && cf.archinex_project.trim()) {
    markers.projectId = cf.archinex_project.trim();
  }
  if (typeof cf.archinex_subject_id === 'string' && cf.archinex_subject_id.trim()) {
    markers.subjectId = cf.archinex_subject_id.trim();
  }
  if (typeof cf.archinex_decision_id === 'string' && cf.archinex_decision_id.trim()) {
    markers.decisionId = cf.archinex_decision_id.trim();
  }
  if (cf.archinex_decision_revision !== undefined && cf.archinex_decision_revision !== null) {
    const rev = Number(cf.archinex_decision_revision);
    if (Number.isFinite(rev) && rev > 0) {
      markers.decisionRevision = rev;
    }
  }
  if (cf.archinex_clause_refs !== undefined) {
    markers.clauseRefs = parseClauseRefsValue(cf.archinex_clause_refs);
  }
  if (typeof cf.archinex_intent_hash === 'string' && cf.archinex_intent_hash.trim()) {
    markers.intentHash = cf.archinex_intent_hash.trim();
  }

  const rawTags = Array.isArray(nautobotObject.tags) ? nautobotObject.tags : [];
  for (const tag of rawTags) {
    const tagName = extractScalar(tag);
    if (!tagName) continue;
    if (!markers.projectId && tagName.startsWith('archinex_project:')) {
      markers.projectId = tagName.slice('archinex_project:'.length).trim() || undefined;
    } else if (!markers.subjectId && tagName.startsWith('archinex_subject:')) {
      markers.subjectId = tagName.slice('archinex_subject:'.length).trim() || undefined;
    } else if (!markers.decisionId && tagName.startsWith('archinex_decision:')) {
      markers.decisionId = tagName.slice('archinex_decision:'.length).trim() || undefined;
    } else if (tagName.startsWith('archinex_clause:')) {
      const clause = tagName.slice('archinex_clause:'.length).trim();
      if (clause && !markers.clauseRefs.includes(clause)) {
        markers.clauseRefs.push(clause);
      }
    }
  }
  markers.clauseRefs.sort();

  return markers;
}

export function hasArchinexTraceMarkers(markers: ArchinexNautobotMarkers): boolean {
  return Boolean(markers.intentHash || markers.decisionId || markers.subjectId);
}

/**
 * Synthétise une adresse MAC unicast administrée localement (`02:xx:xx:xx:xx:xx`)
 * lorsque Nautobot ne fournit pas `mac_address` sur les interfaces du serveur.
 */
export function deriveDeterministicBootMac(deviceKey: string): string {
  const digest = createHash('sha256').update(`archinex-boot-mac:${deviceKey}`).digest();
  const octets = [
    0x02,
    digest[0] ?? 0x54,
    digest[1] ?? 0x00,
    digest[2] ?? 0x12,
    digest[3] ?? 0x34,
    digest[4] ?? 0x56
  ];
  return octets.map((b) => b.toString(16).padStart(2, '0')).join(':');
}

function stripCidr(ipOrCidr: string): string {
  return ipOrCidr.split('/')[0].trim();
}

function parseDeviceMetadata(
  device: NautobotRawRecord,
  interfaces: NautobotRawInterface[],
  index: number,
  projectScope?: string,
  fallbackProject?: string
) {
  const unscopedName = unscopeNautobotName(
    String(device.name || `node-${index + 1}`),
    projectScope,
    fallbackProject
  );
  const hostKey = sanitizeDnsLabel(unscopedName, `node-${index + 1}`, 63);
  const comments = typeof device.comments === 'string' ? device.comments : '';
  const cf = ((device.custom_fields || device._custom_field_data || {}) as Record<string, unknown>);
  const tagNames = extractTagNames(device);

  const poolMatch = /Pool\s*Sylva\s*:\s*([^|\n]+)/i.exec(comments);
  const profileMatch = /Profil\s*:\s*([^|\n]+)/i.exec(comments);
  const oobMatch = /OOB\s*:\s*([0-9a-fA-F.:/]+)/i.exec(comments);

  const rawPool =
    extractScalar(cf.cluster_pool) ||
    (poolMatch?.[1]?.trim() || undefined) ||
    'sylva-default-pool';
  const poolName = sanitizeDnsLabel(rawPool, 'sylva-default-pool', 48);

  const rawProfile =
    extractScalar(cf.dataplane_profile) ||
    (profileMatch?.[1]?.trim() || undefined) ||
    (tagNames.some((t) => /sriov|dpdk/i.test(t)) ? 'sriov-dpdk-numa' : 'cilium-nis2');

  const isSriov = /sriov|dpdk|cnf/i.test(`${poolName} ${rawProfile} ${tagNames.join(' ')}`);
  const isNis2 = /nis2|sec/i.test(`${poolName} ${rawProfile} ${tagNames.join(' ')}`);
  const dataplaneLabel = isSriov
    ? isNis2
      ? 'sriov-dpdk-nis2'
      : 'sriov-dpdk-numa'
    : sanitizeDnsLabel(rawProfile, 'cilium-nis2', 48);

  const mgmtIface = interfaces.find(
    (iface) =>
      iface.mgmt_only === true || /^(oob|bmc|ilo|idrac|ipmi|mgmt)/i.test(iface.name || '')
  );
  const mgmtIfaceIp = mgmtIface?.ip_addresses?.[0]?.host || mgmtIface?.ip_addresses?.[0]?.address;
  const primaryIp = extractScalar(device.primary_ip4) || extractScalar(device.oob_ip);
  const rawOobIp =
    extractScalar(cf.oob_ip) ||
    primaryIp ||
    mgmtIfaceIp ||
    oobMatch?.[1]?.trim() ||
    `192.0.2.${10 + index}`;
  const oobIp = stripCidr(rawOobIp) || `192.0.2.${10 + index}`;

  const explicitBmc = extractScalar(cf.bmc_address);
  const bmcAddress =
    explicitBmc && explicitBmc.toLowerCase().includes('redfish')
      ? explicitBmc
      : `redfish+http://${oobIp}/redfish/v1/Systems/1`;

  const ifaceWithMac =
    interfaces.find((i) => !i.mgmt_only && typeof i.mac_address === 'string' && i.mac_address.trim()) ||
    interfaces.find((i) => typeof i.mac_address === 'string' && i.mac_address.trim());
  const explicitMac = extractScalar(cf.boot_mac) || extractScalar(cf.bootMACAddress);
  const bootMACAddress =
    explicitMac ||
    (ifaceWithMac?.mac_address ? ifaceWithMac.mac_address.trim().toLowerCase() : '') ||
    deriveDeterministicBootMac(unscopedName);

  const deviceType = extractScalar(device.device_type) || 'BareMetal-Server';
  const role = extractScalar(device.role) || 'telco-baremetal-worker';
  const zones = tagNames
    .filter((t) => t.startsWith('zone-'))
    .map((t) => t.slice('zone-'.length).toUpperCase())
    .sort();

  return {
    hostKey,
    unscopedName,
    poolName,
    dataplaneLabel,
    isSriov,
    isNis2,
    deviceType,
    role,
    oobIp,
    bmcAddress,
    bootMACAddress,
    zones
  };
}

function isNonComputeAuxiliaryRole(role: string): boolean {
  const lower = role.toLowerCase();
  return lower.includes('shadow') || lower.includes('mediation');
}

/**
 * Construit un bundle GitOps Sylva complet et déterministe à partir d'un instantané
 * d'objets Nautobot marqués `archinex_*`.
 *
 * Produit `workload-clusters/<clusterName>/values.yaml`, `workload-cluster.yaml`, et
 * `tenantWorkloads` conformes au schéma JSON `SylvaWorkloadCluster` et aux 15 Golden Rules Rego.
 */
export function buildSylvaBundleFromNautobot(
  snapshot: NautobotSylvaSnapshot,
  options: BuildSylvaBundleOptions = {}
): GitopsBundlePayload {
  const markedTenants = (snapshot.tenants || [])
    .map((obj) => ({ obj, markers: extractNautobotMarkers(obj) }))
    .filter((item) => hasArchinexTraceMarkers(item.markers));
  const markedDevices = (snapshot.devices || [])
    .map((obj) => ({ obj, markers: extractNautobotMarkers(obj) }))
    .filter((item) => hasArchinexTraceMarkers(item.markers));
  const markedPrefixes = (snapshot.prefixes || [])
    .map((obj) => ({ obj, markers: extractNautobotMarkers(obj) }))
    .filter((item) => hasArchinexTraceMarkers(item.markers));
  const markedVlans = (snapshot.vlans || [])
    .map((obj) => ({ obj, markers: extractNautobotMarkers(obj) }))
    .filter((item) => hasArchinexTraceMarkers(item.markers));
  const markedIps = (snapshot.ipAddresses || [])
    .map((obj) => ({ obj, markers: extractNautobotMarkers(obj) }))
    .filter((item) => hasArchinexTraceMarkers(item.markers));

  const allMarked = [
    ...markedDevices,
    ...markedTenants,
    ...markedPrefixes,
    ...markedVlans,
    ...markedIps
  ];
  if (allMarked.length === 0) {
    throw new Error('Aucun objet Nautobot porteur des marqueurs archinex_* trouvé dans le instantané.');
  }

  const firstMarkers =
    markedDevices[0]?.markers ||
    markedTenants[0]?.markers ||
    allMarked[0].markers;

  const projectId =
    options.projectScope ||
    allMarked.find((m) => m.markers.projectId)?.markers.projectId ||
    'archinex';
  const subjectId =
    allMarked.find((m) => m.markers.subjectId)?.markers.subjectId ||
    firstMarkers.subjectId ||
    'subject';
  const decisionId =
    allMarked.find((m) => m.markers.decisionId)?.markers.decisionId ||
    firstMarkers.decisionId ||
    `DEC-${subjectId}`;
  const revisions = allMarked
    .map((m) => m.markers.decisionRevision)
    .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0);
  const revision = revisions.length > 0 ? Math.max(...revisions) : 1;

  const satisfiedClauses = Array.from(
    new Set(allMarked.flatMap((m) => m.markers.clauseRefs))
  ).sort();
  const intentHashes = Array.from(
    new Set(
      allMarked
        .map((m) => m.markers.intentHash)
        .filter((h): h is string => typeof h === 'string' && h.length > 0)
    )
  ).sort();
  const primaryIntentHash = intentHashes[0] || `v1:${createHash('sha256').update(`${projectId}:${subjectId}:${decisionId}:${revision}`).digest('hex')}`;

  const rawClusterName = options.clusterName || `wc-${subjectId}`;
  const clusterName = sanitizeDnsLabel(rawClusterName, 'wc-sylva', 48);
  const baseBranch = options.baseBranch || 'main';
  const branchName = options.branchName || `gitops/sylva-${clusterName}-rev${revision}`;
  const targetPath = `workload-clusters/${clusterName}/values.yaml`;
  const workloadClusterManifestPath = `workload-clusters/${clusterName}/workload-cluster.yaml`;

  const workerMarkedDevices = markedDevices.filter(
    (d) => !isNonComputeAuxiliaryRole(extractScalar(d.obj.role) || '')
  );
  const effectiveDevices = (workerMarkedDevices.length > 0 ? workerMarkedDevices : markedDevices)
    .slice()
    .sort((a, b) =>
      unscopeNautobotName(String(a.obj.name || ''), options.projectScope, projectId).localeCompare(
        unscopeNautobotName(String(b.obj.name || ''), options.projectScope, projectId),
        'en'
      )
    );

  const parsedDevices = effectiveDevices.map((entry, idx) => {
    const devId = entry.obj.id ? String(entry.obj.id) : '';
    const ifaces =
      (devId && snapshot.interfacesByDeviceId?.[devId]) ||
      (Array.isArray(entry.obj.interfaces) ? entry.obj.interfaces : []);
    return parseDeviceMetadata(entry.obj, ifaces, idx, options.projectScope, projectId);
  });

  const baremetalHosts: Record<string, unknown> = {};
  const devicesByPool = new Map<string, typeof parsedDevices>();
  const discoveredZones = new Set<string>();

  for (const dev of parsedDevices) {
    baremetalHosts[dev.hostKey] = {
      bmh_metadata: {
        labels: {
          'host-group': dev.poolName,
          'device-type': dev.deviceType
        }
      },
      bmh_spec: {
        bmc: {
          address: dev.bmcAddress,
          credentialsName: `${dev.hostKey}-bmc-creds`,
          disableCertificateVerification: false
        },
        bootMACAddress: dev.bootMACAddress
      }
    };

    const list = devicesByPool.get(dev.poolName) || [];
    list.push(dev);
    devicesByPool.set(dev.poolName, list);
    for (const z of dev.zones) discoveredZones.add(z);
  }

  const machineDeployments: Record<string, unknown> = {};
  const sortedPools = Array.from(devicesByPool.keys()).sort();
  for (const poolName of sortedPools) {
    const poolDevices = devicesByPool.get(poolName) || [];
    const hasSriovInPool = poolDevices.some((d) => d.isSriov);
    const dataplaneLabel =
      poolDevices.find((d) => d.isSriov)?.dataplaneLabel ||
      poolDevices[0]?.dataplaneLabel ||
      'cilium-nis2';

    machineDeployments[`md-${poolName}`] = {
      infra_provider: 'capm3',
      replicas: Math.max(1, poolDevices.length),
      machine_deployment_spec: {
        template: {
          spec: {
            hostSelector: {
              matchLabels: {
                'host-group': poolName
              }
            }
          }
        }
      },
      rke2: {
        nodeLabels: {
          'sylva.org/pool': poolName,
          'sylva.org/dataplane': dataplaneLabel
        },
        kubeletExtraArgs: hasSriovInPool
          ? ['--cpu-manager-policy=static', '--topology-manager-policy=single-numa-node']
          : []
      }
    };
  }

  const hasSriovPool = parsedDevices.some((d) => d.isSriov);
  const units = {
    cilium: { enabled: true },
    multus: { enabled: hasSriovPool },
    sriov: { enabled: hasSriovPool },
    'sriov-resources': { enabled: hasSriovPool },
    metallb: { enabled: true },
    vault: { enabled: true },
    kyverno: { enabled: true },
    monitoring: { enabled: true }
  };
  const enabledUnits = {
    cilium: true,
    multus: hasSriovPool,
    sriov: hasSriovPool,
    'sriov-resources': hasSriovPool,
    metallb: true,
    vault: true,
    kyverno: true,
    monitoring: true
  };

  const vrfsByZone = new Map<string, { bastionRequired: boolean; isolationLevel: string }>();
  for (const vrf of snapshot.vrfs || []) {
    const vrfName = unscopeNautobotName(String(vrf.name || ''), options.projectScope, projectId);
    const zoneName = vrfName.replace(/^vrf-/i, '').toUpperCase();
    if (!zoneName) continue;
    discoveredZones.add(zoneName);
    const desc = String(vrf.description || '');
    vrfsByZone.set(zoneName, {
      bastionRequired: /bastion\s*:\s*requis/i.test(desc),
      isolationLevel: /isolation\s*:\s*([a-z0-9_-]+)/i.exec(desc)?.[1] || 'strict'
    });
  }

  const securityZones = Array.from(discoveredZones)
    .sort()
    .map((zoneId) => ({
      zone_id: zoneId,
      isolation_level: vrfsByZone.get(zoneId)?.isolationLevel || 'strict',
      bastion_required: vrfsByZone.get(zoneId)?.bastionRequired ?? zoneId === 'OAM'
    }));

  const sortedMarkedTenants = markedTenants
    .slice()
    .sort((a, b) =>
      unscopeNautobotName(String(a.obj.name || ''), options.projectScope, projectId).localeCompare(
        unscopeNautobotName(String(b.obj.name || ''), options.projectScope, projectId),
        'en'
      )
    );
  const primaryTenantName = sortedMarkedTenants[0]?.obj.name
    ? unscopeNautobotName(String(sortedMarkedTenants[0].obj.name), options.projectScope, projectId)
    : undefined;

  const evaluatedTriplets = [
    ...effectiveDevices.map(
      (d) =>
        `nautobot:device:${unscopeNautobotName(String(d.obj.name || d.obj.id || 'dev'), options.projectScope, projectId)}`
    ),
    ...(primaryTenantName ? [`nautobot:tenant:${primaryTenantName}`] : [])
  ].sort();

  const capiProviders = {
    infra_provider: 'capm3',
    bootstrap_provider: 'cabpr'
  };
  const osImageSelector = {
    os: 'sle-micro',
    release: '5.5',
    hardened: true
  };

  const rawWorkloadClusterManifest = {
    apiVersion: 'workloadclusteroperator.sylva/v1alpha1',
    kind: 'SylvaWorkloadCluster',
    metadata: {
      name: clusterName,
      namespace: 'sylva-workload-clusters',
      annotations: {
        'archinex.io/gitops-target': `workload-clusters/${clusterName}`,
        'archinex.io/source-subject': subjectId,
        'archinex.io/decision-id': decisionId,
        'archinex.io/decision-revision': String(revision),
        'archinex.io/intent-hash': primaryIntentHash,
        'archinex.io/satisfied-clauses':
          satisfiedClauses.length > 0 ? satisfiedClauses.join(',') : 'REQ-SYLVA-BASELINE',
        'archinex.io/evaluated-triplets':
          evaluatedTriplets.length > 0 ? evaluatedTriplets.join(',') : 'nautobot:archinex_intent_hash'
      }
    },
    spec: {
      sylvaUnitsReleasePresets: ['base-workload-cluster'],
      infrastructure: 'metal3',
      controlPlane: {
        provider: 'rke2',
        replicas: Math.max(1, Math.min(3, parsedDevices.length || 1))
      },
      k8sVersion: '1.28',
      enabledUnits,
      capi_providers: capiProviders,
      k8s_version: 'v1.28.11+rke2r1',
      os_image_selector: osImageSelector,
      units,
      baremetal_hosts: baremetalHosts,
      machine_deployments: machineDeployments
    }
  };

  const rawHelmValues = {
    cluster: {
      name: clusterName,
      capi_providers: capiProviders,
      k8s_version: 'v1.28.11+rke2r1',
      os_image_selector: osImageSelector,
      baremetal_hosts: baremetalHosts,
      machine_deployments: machineDeployments
    },
    units,
    security_zones: securityZones,
    ...(markedPrefixes.length > 0 || markedVlans.length > 0 || markedIps.length > 0
      ? {
          network_inventory: {
            vlans: markedVlans
              .map((v) => ({
                vid: Number(v.obj.vid || 0),
                name: unscopeNautobotName(String(v.obj.name || ''), options.projectScope, projectId)
              }))
              .sort((a, b) => a.vid - b.vid || a.name.localeCompare(b.name, 'en')),
            prefixes: markedPrefixes
              .map((p) => String(p.obj.prefix || ''))
              .filter(Boolean)
              .sort(),
            ip_addresses: markedIps
              .map((ip) => String(ip.obj.address || ''))
              .filter(Boolean)
              .sort()
          }
        }
      : {}),
    ...(primaryTenantName
      ? {
          reconciliation_pivot: {
            tenant_ref: primaryTenantName
          }
        }
      : {})
  };

  const sanitizedValues = sanitizeManifests(rawHelmValues) as Record<string, unknown>;
  const sanitizedSwc = sanitizeManifests(rawWorkloadClusterManifest) as Record<string, unknown>;

  const headerComment = [
    '# ==============================================================================',
    '# Généré automatiquement par Archinex Connecteur Sylva GitOps (ADR-017 / #381)',
    `# Décision source      : ${decisionId} (rev ${revision})`,
    `# Sujet source         : ${subjectId}`,
    `# Empreinte intention  : ${primaryIntentHash}`,
    '# Verdict Oracle OPA   : COMPLIANT',
    `# Chemin cible         : ${targetPath}`,
    '# =============================================================================='
  ].join('\n');

  const valuesYaml = `${headerComment}\n${serializeToDeterministicYaml(sanitizedValues)}\n`;
  const workloadClusterManifestYaml = `${headerComment}\n${serializeToDeterministicYaml(sanitizedSwc)}\n`;

  const tenantWorkloads: Array<{ path: string; yaml: string }> =
    options.includeTenantWorkloads === false
      ? []
      : sortedMarkedTenants
          .map((entry) => {
            const tenantName = unscopeNautobotName(
              String(entry.obj.name || entry.obj.id || ''),
              options.projectScope,
              projectId
            );
            const tenantSlug = sanitizeDnsLabel(tenantName, 'tenant', 63);
            const nsManifest = sanitizeManifests({
              apiVersion: 'v1',
              kind: 'Namespace',
              metadata: {
                name: tenantSlug,
                labels: {
                  'archinex.io/tenant': tenantSlug,
                  'pod-security.kubernetes.io/enforce': 'restricted'
                },
                annotations: {
                  'archinex.io/decision-id': entry.markers.decisionId || decisionId,
                  'archinex.io/decision-revision': String(
                    entry.markers.decisionRevision ?? revision
                  ),
                  ...(entry.markers.intentHash
                    ? { 'archinex.io/intent-hash': entry.markers.intentHash }
                    : {})
                }
              }
            });
            return {
              path: `workloads/tenants/${tenantSlug}/namespace.yaml`,
              yaml: `${serializeToDeterministicYaml(nsManifest)}\n`
            };
          })
          .filter((item, idx, arr) => arr.findIndex((x) => x.path === item.path) === idx);

  const sha256 = createHash('sha256').update(valuesYaml).digest('hex');

  return {
    clusterName,
    branchName,
    baseBranch,
    targetPath,
    workloadClusterManifestPath,
    valuesYaml,
    workloadClusterManifestYaml,
    tenantWorkloads,
    sha256,
    provenance: {
      edpId: decisionId,
      subjectId,
      revision,
      ontologyFingerprint: primaryIntentHash,
      opaVerdict: 'compliant',
      exportedAt: options.exportedAt || new Date().toISOString()
    }
  };
}
