/**
 * Réconciliation et preuve en dérive de la VRF OOB dédiée (#417).
 *
 * Modèle Nautobot (vérifié sur Nautobot 2.2 et 3.x) :
 *  - `ipam.vrf` : porte `name`, `rd`, `namespace`, `tenant`, `tags`, et `status` uniquement lorsque
 *    le statut `Planned` autorise `ipam.vrf` dans `content_types` (Nautobot 3.x) ;
 *  - `dcim.interface` : porte la clé étrangère directe `vrf` ;
 *  - `ipam.prefix` ↔ `ipam.vrf` : relation M2M via `/api/ipam/vrf-prefix-assignments/` (`{ vrf, prefix }`).
 *
 * Isolé dans ce module pour minimiser les conflits avec `nautobotSync.ts` et `reconciliationJob.ts`.
 */

import { evaluateStatusObservation } from '../../domain/edp/fieldOwnership.js';
import type { MultiAxisHydratedInventory } from './refinementCoverage.js';
import type { DriftFindingDraft } from './driftTypes.js';

export interface PlannedOobVrfSpec {
  logicalName: string;
  description: string;
  rd: string;
  isPrimary: boolean;
}

export interface PlannedInterfaceRef {
  name: string;
  type: string;
  ip?: string;
  vrf?: string;
}

export interface OobVrfDriftBase {
  projectId: string;
  subjectId: string | null;
  decisionId: string | null;
  clauseRefs: string[];
  outOfDecision: boolean;
  sourceEvent: string;
}

export interface OobVrfDriftEvaluationInput {
  baselineHydrated: MultiAxisHydratedInventory;
  scope?: string;
  liveVrfs: Array<Record<string, any>>;
  liveInterfaces: Array<Record<string, any>>;
  livePrefixes?: Array<Record<string, any>>;
  vrfPrefixAssignments?: Array<Record<string, any>>;
  vrfPrefixAssignmentsSupported?: boolean;
  liveDevices?: Array<Record<string, any>>;
  expectedTenantName?: string | null;
  expectedStatus?: string;
  driftBase: OobVrfDriftBase;
  mutateBaseline?: boolean;
}

export interface OobVrfDriftResult {
  findings: DriftFindingDraft[];
  detectedDrifts: string[];
  observedCount: number;
  observedVrfsCount: number;
  missingOobVrfs: string[];
  observedInterfaceVrfs: Array<{
    deviceName: string;
    interfaceName: string;
    type: string;
    vrf: string;
  }>;
}

export interface PullOobVrfDriftParams {
  baselineHydrated: MultiAxisHydratedInventory;
  scope?: string;
  tagFilterForVrf?: string;
  tagFilterForPrefix?: string;
  liveDevices: Array<Record<string, any>>;
  livePrefixes?: Array<Record<string, any>>;
  expectedTenantName?: string | null;
  expectedStatus?: string;
  driftBase: OobVrfDriftBase;
  fetchJson: (path: string) => Promise<any>;
  mutateBaseline?: boolean;
}

function normalizeScope(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '');
  return cleaned || 'default';
}

function scopeName(baseName: string, scope: string | undefined, maxLen = 100): string {
  const raw = String(baseName || '').trim();
  if (!scope) return raw.slice(0, maxLen);
  const prefix = `${normalizeScope(scope)}--`;
  if (raw.startsWith(prefix)) return raw.slice(0, maxLen);
  return `${prefix}${raw}`.slice(0, maxLen);
}

function unscopeName(nautobotName: string, scope: string | undefined): string {
  const raw = String(nautobotName || '').trim();
  if (!scope) return raw;
  const prefix = `${normalizeScope(scope)}--`;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

function inScope(nautobotName: string, scope: string | undefined): boolean {
  if (!scope) return true;
  const prefix = `${normalizeScope(scope)}--`;
  return String(nautobotName || '').trim().startsWith(prefix);
}

export function cidrToIpv4NetworkPrefix(cidr: string): string | null {
  const match = cidr.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!match) return null;
  const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
  const prefixLen = Number(match[5]);
  if (octets.some((o) => o < 0 || o > 255) || prefixLen < 0 || prefixLen > 32) return null;

  const ipInt = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  const netInt = (ipInt & mask) >>> 0;

  return `${(netInt >>> 24) & 255}.${(netInt >>> 16) & 255}.${(netInt >>> 8) & 255}.${netInt & 255}/${prefixLen}`;
}

function extractRefId(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw).trim();
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (obj.id !== undefined && obj.id !== null) return String(obj.id).trim();
  }
  return '';
}

function extractRefName(raw: unknown, scope?: string): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return unscopeName(raw, scope);
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const val = obj.name ?? obj.display ?? obj.slug ?? obj.prefix;
    if (val !== undefined && val !== null) return unscopeName(String(val), scope);
  }
  return '';
}

/**
 * Dérive les spécifications de VRF OOB planifiées à partir de `hydrated.oob_segments`.
 */
export function deterministicVrfRd(asnPrefix: number, uniqueKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < uniqueKey.length; i++) {
    hash ^= uniqueKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const nn = 1000 + (hash % 64000);
  return `${asnPrefix}:${nn}`;
}

export function planOobVrfEntries(hydrated: MultiAxisHydratedInventory): PlannedOobVrfSpec[] {
  const segments = Array.isArray(hydrated.oob_segments) ? hydrated.oob_segments : [];
  const seen = new Set<string>();
  const specs: PlannedOobVrfSpec[] = [];

  for (const seg of segments) {
    const vrfName = String(seg?.vrf || seg?.name || '').trim();
    if (!vrfName || seen.has(vrfName)) continue;
    seen.add(vrfName);
    const idx = specs.length;
    specs.push({
      logicalName: vrfName,
      description: `VRF OOB dédiée (${String(seg.name || vrfName)}) | DHCP isolé : ${seg.dhcp_isolated ? 'oui' : 'non'}`,
      rd: deterministicVrfRd(65002, vrfName),
      isPrimary: idx === 0
    });
  }

  return specs;
}

/**
 * Construit le payload `/api/ipam/vrfs/` pour une VRF OOB planifiée.
 * `status` n'est envoyé que si l'instance Nautobot autorise `ipam.vrf` sur le statut `Planned` (Nautobot 3.x).
 */
export function buildOobVrfPayload(
  spec: PlannedOobVrfSpec,
  opts: {
    scope?: string;
    defaultNamespaceId?: string;
    pivotTenantUuid?: string | null;
    tags?: Array<{ name: string }>;
    statusPlanned?: string;
    supportsVrfStatus?: boolean;
  }
): { vrfName: string; payload: Record<string, unknown> } {
  const vrfName = scopeName(spec.logicalName, opts.scope, 100);
  const payload: Record<string, unknown> = {
    name: vrfName,
    rd: spec.rd,
    description: spec.description
  };
  if (opts.defaultNamespaceId) payload.namespace = opts.defaultNamespaceId;
  if (opts.pivotTenantUuid) payload.tenant = opts.pivotTenantUuid;
  if (opts.tags && opts.tags.length > 0) payload.tags = opts.tags;
  if (opts.supportsVrfStatus && opts.statusPlanned) payload.status = opts.statusPlanned;
  return { vrfName, payload };
}

/**
 * Résout l'UUID de VRF Nautobot à attacher à une interface planifiée (`dcim.Interface.vrf`).
 */
export function resolvePlannedInterfaceVrfId(
  iface: PlannedInterfaceRef,
  oobVrfIdMap: ReadonlyMap<string, string>,
  zoneVrfId?: string
): string | undefined {
  const ifaceType = String(iface.type || 'data').trim().toLowerCase();
  const isMgmt = ifaceType === 'management' || ifaceType === 'oob';
  const declaredVrf = typeof iface.vrf === 'string' ? iface.vrf.trim() : '';

  if (isMgmt) {
    if (declaredVrf.toLowerCase() === 'default') return undefined;
    if (declaredVrf && oobVrfIdMap.has(declaredVrf)) {
      return oobVrfIdMap.get(declaredVrf);
    }
    if (oobVrfIdMap.size > 0) {
      return oobVrfIdMap.values().next().value;
    }
    return undefined;
  }

  if (declaredVrf && oobVrfIdMap.has(declaredVrf)) {
    return oobVrfIdMap.get(declaredVrf);
  }
  if (zoneVrfId && declaredVrf.toLowerCase() !== 'default') {
    return zoneVrfId;
  }
  return undefined;
}

/**
 * Analyse pure de dérive VRF OOB (VRFs, interfaces `dcim.interface`, préfixes `vrf-prefix-assignments`).
 */
export function evaluateOobVrfDrift(input: OobVrfDriftEvaluationInput): OobVrfDriftResult {
  const oobSegments = Array.isArray(input.baselineHydrated.oob_segments)
    ? input.baselineHydrated.oob_segments
    : [];
  if (oobSegments.length === 0) {
    return {
      findings: [],
      detectedDrifts: [],
      observedCount: 0,
      observedVrfsCount: 0,
      missingOobVrfs: [],
      observedInterfaceVrfs: []
    };
  }

  const findings: DriftFindingDraft[] = [];
  const detectedDrifts: string[] = [];
  const missingOobVrfs: string[] = [];
  const observedInterfaceVrfs: OobVrfDriftResult['observedInterfaceVrfs'] = [];

  const scopedVrfs = input.scope
    ? input.liveVrfs.filter((v) => inScope(String(v?.name || ''), input.scope))
    : input.liveVrfs;

  const vrfById = new Map<string, { raw: Record<string, any>; logicalName: string }>();
  const vrfByLogicalName = new Map<string, Record<string, any>>();
  for (const v of scopedVrfs) {
    const logicalName = unscopeName(String(v?.name || ''), input.scope);
    if (!logicalName) continue;
    vrfByLogicalName.set(logicalName, v);
    if (v?.id !== undefined && v?.id !== null) {
      vrfById.set(String(v.id), { raw: v, logicalName });
    }
  }

  const deviceIdToName = new Map<string, string>();
  for (const d of input.liveDevices || []) {
    if (d?.id !== undefined && d?.id !== null && d?.name) {
      deviceIdToName.set(String(d.id), unscopeName(String(d.name), input.scope));
    }
  }

  const expectedOobVrfNames = new Set(
    oobSegments.map((s) => String(s.vrf || s.name || '').trim()).filter(Boolean)
  );

  // 1. Vérification d'existence, statut et tenant des VRF OOB attendues
  for (const expectedName of expectedOobVrfNames) {
    const liveVrf = vrfByLogicalName.get(expectedName);
    if (!liveVrf) {
      missingOobVrfs.push(expectedName);
      detectedDrifts.push(
        `VRF OOB dédiée '${expectedName}' absente de Nautobot (/api/ipam/vrfs/)`
      );
      findings.push({
        ...input.driftBase,
        objectRef: { type: 'ipam.vrf', id: expectedName, name: expectedName },
        kind: 'missing',
        attributeKey: 'oob_vrf_missing',
        expected: { name: expectedName, dedicated_oob: true },
        observed: null,
        severity: 'high',
        summary: `VRF OOB dédiée '${expectedName}' absente de Nautobot.`
      });
      continue;
    }

    const vrfRef = {
      type: 'ipam.vrf',
      id: String(liveVrf.id || expectedName),
      name: expectedName
    };

    if (liveVrf.status !== undefined && liveVrf.status !== null) {
      const obs = evaluateStatusObservation(input.expectedStatus || 'planned', liveVrf.status);
      if (obs.verdict !== 'unchanged' && obs.verdict !== 'progress') {
        const isRegression = obs.verdict === 'regression';
        detectedDrifts.push(
          `VRF OOB '${expectedName}' modifiée dans Nautobot : status='${obs.observed}' (attendu: '${obs.expected}')`
        );
        findings.push({
          ...input.driftBase,
          objectRef: vrfRef,
          kind: isRegression ? 'status_regression' : 'attribute_mismatch',
          attributeKey: 'vrf_status',
          expected: obs.expected,
          observed: obs.observed,
          severity: isRegression ? 'high' : 'medium',
          summary: `Statut de la VRF OOB '${expectedName}' dérivé ('${obs.observed}' au lieu de '${obs.expected}').`
        });
      }
    }

    if (input.expectedTenantName && liveVrf.tenant !== undefined) {
      const tenantName = extractRefName(liveVrf.tenant, input.scope);
      const isDetached = liveVrf.tenant === null;
      const hasComparableName =
        Boolean(tenantName) &&
        typeof liveVrf.tenant === 'object' &&
        (liveVrf.tenant.name !== undefined || liveVrf.tenant.display !== undefined);
      if (isDetached || (hasComparableName && tenantName.toLowerCase() !== input.expectedTenantName.toLowerCase())) {
        detectedDrifts.push(
          `VRF OOB '${expectedName}' : tenant='${isDetached ? 'none' : tenantName}' (attendu: '${input.expectedTenantName}')`
        );
        findings.push({
          ...input.driftBase,
          objectRef: vrfRef,
          kind: 'attribute_mismatch',
          attributeKey: 'vrf_tenant',
          expected: input.expectedTenantName,
          observed: isDetached ? null : tenantName,
          severity: 'medium',
          summary: `Tenant de la VRF OOB '${expectedName}' non conforme à l'intention.`
        });
      }
    }
  }

  // Index des équipements et interfaces planifiés
  const plannedDevices = Array.isArray(input.baselineHydrated.nautobot_planned_devices)
    ? input.baselineHydrated.nautobot_planned_devices
    : [];
  const plannedDeviceByName = new Map<string, Record<string, any>>();
  for (const dev of plannedDevices) {
    if (dev?.name) plannedDeviceByName.set(String(dev.name), dev);
  }

  // 2. Vérification du rattachement VRF des interfaces (`dcim.Interface.vrf`)
  const hasScopedDeviceFilter = (input.liveDevices || []).length > 0;
  for (const liveIface of input.liveInterfaces) {
    const devId = extractRefId(liveIface.device);
    const devName = deviceIdToName.get(devId) || extractRefName(liveIface.device, input.scope);
    if (hasScopedDeviceFilter && !deviceIdToName.has(devId)) {
      continue;
    }
    if (!hasScopedDeviceFilter && input.scope && (!devName || !plannedDeviceByName.has(devName))) {
      continue;
    }

    const ifaceName = String(liveIface.name || '').trim();
    if (!ifaceName) continue;

    const plannedDev = plannedDeviceByName.get(devName);
    const plannedIfaces = Array.isArray(plannedDev?.interfaces)
      ? (plannedDev.interfaces as Array<Record<string, any>>)
      : [];
    const plannedIface = plannedIfaces.find((i) => String(i.name || '') === ifaceName);

    const plannedType = plannedIface ? String(plannedIface.type || '').toLowerCase() : '';
    const isMgmt = plannedType
      ? plannedType === 'management' || plannedType === 'oob'
      : liveIface.mgmt_only === true ||
        ifaceName === 'oob0' ||
        String(liveIface.type || '').toLowerCase() === 'management';
    const logicalType = isMgmt ? 'management' : 'data';

    const rawVrf = liveIface.vrf;
    let observedVrfName = 'default';
    if (rawVrf !== null && rawVrf !== undefined) {
      const vrfId = extractRefId(rawVrf);
      if (vrfId && vrfById.has(vrfId)) {
        observedVrfName = vrfById.get(vrfId)!.logicalName;
      } else {
        const candidateName = extractRefName(rawVrf, input.scope);
        if (candidateName) observedVrfName = candidateName;
      }
    }

    observedInterfaceVrfs.push({
      deviceName: devName,
      interfaceName: ifaceName,
      type: logicalType,
      vrf: observedVrfName
    });

    if (input.mutateBaseline && plannedIface) {
      plannedIface.vrf = observedVrfName;
    }

    const ifaceRef = {
      type: 'dcim.interface',
      id: String(liveIface.id || `${devName}:${ifaceName}`),
      name: `${devName}:${ifaceName}`
    };

    if (isMgmt && !expectedOobVrfNames.has(observedVrfName)) {
      const expectedList = Array.from(expectedOobVrfNames);
      detectedDrifts.push(
        `Interface de gestion '${devName}:${ifaceName}' hors VRF OOB dédiée : vrf='${observedVrfName}' (attendu: '${expectedList.join(', ')}')`
      );
      findings.push({
        ...input.driftBase,
        objectRef: ifaceRef,
        kind: 'attribute_mismatch',
        attributeKey: 'oob_interface_vrf',
        expected: expectedList.length === 1 ? expectedList[0] : expectedList,
        observed: observedVrfName,
        severity: 'high',
        summary: `Interface de gestion '${devName}:${ifaceName}' rattachée à '${observedVrfName}' hors de la VRF OOB dédiée.`
      });
    } else if (!isMgmt && expectedOobVrfNames.has(observedVrfName)) {
      detectedDrifts.push(
        `Interface de données '${devName}:${ifaceName}' rattachée à la VRF OOB dédiée '${observedVrfName}' (partage OOB/Data interdit)`
      );
      findings.push({
        ...input.driftBase,
        objectRef: ifaceRef,
        kind: 'attribute_mismatch',
        attributeKey: 'oob_vrf_shared_with_data',
        expected: 'non-oob-vrf',
        observed: observedVrfName,
        severity: 'critical',
        summary: `La VRF OOB '${observedVrfName}' porte l'interface de données '${devName}:${ifaceName}'.`
      });
    }
  }

  // Si toutes les VRF OOB attendues manquent dans Nautobot, refléter cette absence dans `oob_segments`
  // pour que l'oracle OPA `deny_shared_oob_network` reste cohérent avec la réalité Nautobot.
  if (input.mutateBaseline && missingOobVrfs.length > 0) {
    const missingSet = new Set(missingOobVrfs);
    input.baselineHydrated.oob_segments = oobSegments.filter(
      (s) => !missingSet.has(String(s.vrf || s.name || '').trim())
    );
  }

  // 3. Vérification des préfixes OOB via `VRFPrefixAssignment` (et éventuel champ `vrf`/`vrfs`/`prefixes`)
  const prefixIdToVrfNames = new Map<string, Set<string>>();
  const addPrefixVrf = (pfxKey: string, vrfName: string) => {
    if (!pfxKey || !vrfName) return;
    const set = prefixIdToVrfNames.get(pfxKey) ?? new Set<string>();
    set.add(vrfName);
    prefixIdToVrfNames.set(pfxKey, set);
  };

  for (const link of input.vrfPrefixAssignments || []) {
    const vrfId = extractRefId(link?.vrf);
    const pfxId = extractRefId(link?.prefix);
    const vrfName =
      (vrfId && vrfById.get(vrfId)?.logicalName) || extractRefName(link?.vrf, input.scope);
    if (pfxId && vrfName) {
      addPrefixVrf(pfxId, vrfName);
    }
  }

  for (const liveVrf of scopedVrfs) {
    const vrfName = unscopeName(String(liveVrf?.name || ''), input.scope);
    if (!vrfName || !Array.isArray(liveVrf.prefixes)) continue;
    for (const p of liveVrf.prefixes) {
      const pKey = extractRefId(p) || String(p?.prefix || p || '').trim();
      if (pKey) addPrefixVrf(pKey, vrfName);
    }
  }

  for (const livePfx of input.livePrefixes || []) {
    const pfxKey = String(livePfx.id || livePfx.prefix || '').trim();
    if (!pfxKey) continue;
    if (livePfx.vrf) {
      const vId = extractRefId(livePfx.vrf);
      const vName = (vId && vrfById.get(vId)?.logicalName) || extractRefName(livePfx.vrf, input.scope);
      if (vName) addPrefixVrf(pfxKey, vName);
    }
    if (Array.isArray(livePfx.vrfs)) {
      for (const v of livePfx.vrfs) {
        const vId = extractRefId(v);
        const vName = (vId && vrfById.get(vId)?.logicalName) || extractRefName(v, input.scope);
        if (vName) addPrefixVrf(pfxKey, vName);
      }
    }
  }

  const mgmtNetPrefixes = new Set<string>();
  const dataNetPrefixes = new Set<string>();
  for (const dev of plannedDevices) {
    const ifaces = Array.isArray(dev?.interfaces) ? (dev.interfaces as PlannedInterfaceRef[]) : [];
    for (const iface of ifaces) {
      if (!iface?.ip) continue;
      const net = cidrToIpv4NetworkPrefix(String(iface.ip));
      if (!net) continue;
      const t = String(iface.type || 'data').toLowerCase();
      if (t === 'management' || t === 'oob') {
        mgmtNetPrefixes.add(net);
      } else {
        dataNetPrefixes.add(net);
      }
    }
  }

  const canEvaluatePrefixBindings =
    Boolean(input.vrfPrefixAssignmentsSupported) || prefixIdToVrfNames.size > 0;
  if (canEvaluatePrefixBindings) {
    for (const livePfx of input.livePrefixes || []) {
      const cidr = String(livePfx.prefix || '').trim();
      const pfxId = String(livePfx.id || '').trim();
      if (!cidr) continue;

      const attachedVrfs = new Set<string>([
        ...(pfxId ? Array.from(prefixIdToVrfNames.get(pfxId) || []) : []),
        ...Array.from(prefixIdToVrfNames.get(cidr) || [])
      ]);

      const pfxRef = {
        type: 'ipam.prefix',
        id: pfxId || cidr,
        name: cidr
      };

      if (mgmtNetPrefixes.has(cidr) && !dataNetPrefixes.has(cidr)) {
        const inOobVrf = Array.from(attachedVrfs).some((v) => expectedOobVrfNames.has(v));
        if (!inOobVrf && (attachedVrfs.size > 0 || input.vrfPrefixAssignmentsSupported)) {
          const observedList = Array.from(attachedVrfs);
          detectedDrifts.push(
            `Préfixe OOB '${cidr}' non rattaché à la VRF OOB dédiée (observé: '${observedList.join(', ') || 'aucune'}')`
          );
          findings.push({
            ...input.driftBase,
            objectRef: pfxRef,
            kind: 'attribute_mismatch',
            attributeKey: 'oob_prefix_vrf_binding',
            expected: Array.from(expectedOobVrfNames),
            observed: observedList,
            severity: 'high',
            summary: `Le préfixe OOB '${cidr}' n'est pas associé à la VRF OOB dédiée dans Nautobot.`
          });
        }
      } else if (dataNetPrefixes.has(cidr) && !mgmtNetPrefixes.has(cidr)) {
        const leakedOob = Array.from(attachedVrfs).filter((v) => expectedOobVrfNames.has(v));
        if (leakedOob.length > 0) {
          detectedDrifts.push(
            `Préfixe de données '${cidr}' associé à tort à la VRF OOB '${leakedOob.join(', ')}'`
          );
          findings.push({
            ...input.driftBase,
            objectRef: pfxRef,
            kind: 'attribute_mismatch',
            attributeKey: 'oob_prefix_vrf_binding',
            expected: 'non-oob-vrf',
            observed: leakedOob,
            severity: 'critical',
            summary: `Le préfixe de données '${cidr}' est rattaché à la VRF OOB '${leakedOob.join(', ')}'.`
          });
        }
      }
    }
  }

  return {
    findings,
    detectedDrifts,
    observedCount: scopedVrfs.length + observedInterfaceVrfs.length,
    observedVrfsCount: scopedVrfs.length,
    missingOobVrfs,
    observedInterfaceVrfs
  };
}

/**
 * Collecte en direct VRFs, interfaces et associations VRF↔Préfixe dans Nautobot
 * et exécute `evaluateOobVrfDrift` avec isolation stricte par projet.
 */
export async function pullAndEvaluateOobVrfDrift(
  params: PullOobVrfDriftParams
): Promise<OobVrfDriftResult> {
  const oobSegments = Array.isArray(params.baselineHydrated.oob_segments)
    ? params.baselineHydrated.oob_segments
    : [];
  if (oobSegments.length === 0) {
    return {
      findings: [],
      detectedDrifts: [],
      observedCount: 0,
      observedVrfsCount: 0,
      missingOobVrfs: [],
      observedInterfaceVrfs: []
    };
  }

  const vrfQuery = `/api/ipam/vrfs/?limit=200${params.tagFilterForVrf || ''}`;
  const vrfsRes = await params.fetchJson(vrfQuery).catch(() => null);
  const liveVrfs: Array<Record<string, any>> = Array.isArray(vrfsRes?.results)
    ? vrfsRes.results
    : [];

  const ifacesRes = await params.fetchJson('/api/dcim/interfaces/?limit=500').catch(() => null);
  const liveInterfaces: Array<Record<string, any>> = Array.isArray(ifacesRes?.results)
    ? ifacesRes.results
    : [];

  let livePrefixes = params.livePrefixes;
  if (!livePrefixes) {
    const pfxQuery = `/api/ipam/prefixes/?limit=200${params.tagFilterForPrefix || ''}`;
    const pfxRes = await params.fetchJson(pfxQuery).catch(() => null);
    const rawPfx: Array<Record<string, any>> = Array.isArray(pfxRes?.results) ? pfxRes.results : [];
    livePrefixes = params.scope
      ? rawPfx.filter((p) => {
          const nsName = String(p?.namespace?.name || p?.namespace?.display || '').toLowerCase();
          const expectedNs = `archinex-${normalizeScope(params.scope!)}`.toLowerCase();
          const hasTag =
            Array.isArray(p?.tags) &&
            p.tags.some(
              (t: any) => String(t?.name ?? t ?? '').toLowerCase() === `project-${normalizeScope(params.scope!)}`
            );
          return nsName === expectedNs || hasTag || rawPfx.length === 0;
        })
      : rawPfx;
  }

  let vrfPrefixAssignments: Array<Record<string, any>> = [];
  let vrfPrefixAssignmentsSupported = false;
  try {
    const assignRes = await params.fetchJson('/api/ipam/vrf-prefix-assignments/?limit=500');
    if (assignRes && Array.isArray(assignRes.results)) {
      vrfPrefixAssignments = assignRes.results;
      vrfPrefixAssignmentsSupported =
        assignRes.results.length > 0 || typeof assignRes.count === 'number';
    }
  } catch {
    vrfPrefixAssignmentsSupported = false;
  }

  return evaluateOobVrfDrift({
    baselineHydrated: params.baselineHydrated,
    scope: params.scope,
    liveVrfs,
    liveInterfaces,
    livePrefixes,
    vrfPrefixAssignments,
    vrfPrefixAssignmentsSupported,
    liveDevices: params.liveDevices,
    expectedTenantName: params.expectedTenantName,
    expectedStatus: params.expectedStatus,
    driftBase: params.driftBase,
    mutateBaseline: params.mutateBaseline
  });
}
