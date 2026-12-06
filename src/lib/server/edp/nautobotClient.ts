import { guardIntentPush, ownedTypeFromListPath } from '../../domain/edp/fieldOwnership.js';
import {
  REALIZATION_CUSTOM_FIELD_DEFINITIONS,
  TRACE_CONTENT_TYPES,
  TRACE_CUSTOM_FIELD_DEFINITIONS,
  buildTraceCustomFields,
  computeObjectIntentHash,
  planIntentWrite,
  readIntentHash,
  summarizeSyncPlan,
  type IntentWriteAction,
  type SyncPlanEntry,
  type TraceContext
} from './traceMarkers.js';
import type { MultiAxisHydratedInventory } from './refinementCoverage.js';
import type { DriftFindingDraft } from './driftTypes.js';

export const DEFAULT_NAUTOBOT_URL = process.env.NAUTOBOT_URL || 'http://localhost:8080';
export const DEFAULT_NAUTOBOT_TOKEN =
  process.env.NAUTOBOT_TOKEN || '0123456789abcdef0123456789abcdef01234567';

/**
 * URL publique de Nautobot destinée aux liens cliquables dans le navigateur.
 * Permet de dissocier l'URL interne Docker (`NAUTOBOT_URL=http://nautobot:8080`)
 * de l'URL exposée à l'utilisateur (`NAUTOBOT_PUBLIC_URL=http://localhost:18080`).
 */
export function getNautobotPublicUrl(overrideBaseUrl?: string): string {
  const candidate =
    overrideBaseUrl && !overrideBaseUrl.includes('://nautobot:')
      ? overrideBaseUrl
      : process.env.NAUTOBOT_PUBLIC_URL || overrideBaseUrl || DEFAULT_NAUTOBOT_URL;
  return candidate.replace(/\/+$/, '');
}

export interface NautobotSyncSummary {
  reachable: boolean;
  baseUrl?: string;
  projectScope?: string;
  tenantsSynced: number;
  circuitsSynced: number;
  prefixesSynced: number;
  vlansSynced: number;
  devicesSynced: number;
  locationsSynced?: number;
  racksSynced?: number;
  networkDevicesSynced?: number;
  cablesSynced?: number;
  asnsSynced?: number;
  vpnTunnelsSynced: number;
  tagsSynced: number;
  vrfsSynced: number;
  interfacesSynced: number;
  ipAddressesSynced: number;
  /** Niveau de granularité de planification appliqué (#447). */
  planningGranularity?: 'capacity_sizing' | 'lld_allocated';
  /** Libellé canonique du stade de planification (`Planned-Capacity` ou `Planned-Allocated`, #447). */
  planningStageLabel?: 'Planned-Capacity' | 'Planned-Allocated';
  /** Nombre d'allocations IP nominales différées au LLD en mode `capacity_sizing` (#447). */
  deferredIpAllocationsCount?: number;
  urls: {
    circuits: string;
    tenants: string;
    devices: string;
    locations?: string;
    prefixes: string;
    vpnTunnels: string;
    vrfs: string;
    ipAddresses: string;
  };
  errors: string[];
  /** Vrai si aucune écriture n'a été envoyée (simulation). */
  dryRun?: boolean;
  /** Plan de la synchronisation : actions sur les objets d'intention et écritures d'objets de support (#376). */
  plan?: SyncPlanEntry[];
  /** Résumé lisible du plan. */
  planSummary?: string;
}

export interface NautobotLivePullResult {
  reachable: boolean;
  source: 'nautobot_live' | 'local_fallback';
  projectScope?: string;
  inventory: MultiAxisHydratedInventory;
  observedCounts: {
    devices: number;
    circuits: number;
    tenants: number;
    vpnTunnels: number;
    vrfs?: number;
    interfaces?: number;
  };
  /** Écarts typés et structurés prêts à persister dans `drift_findings` (Issue #377). */
  findings: DriftFindingDraft[];
  /** Résumés textuels conservés pour rétrocompatibilité d'affichage. */
  detectedDrifts: string[];
  errors: string[];
}

export interface NautobotDriftContext {
  projectId?: string;
  subjectId?: string | null;
  decisionId?: string | null;
  clauseRefs?: string[];
  sourceEvent?: string;
}

export interface NautobotClientOptions {
  baseUrl?: string;
  token?: string;
  /** Scope logique d'isolation par projet (Namespace, Tag, préfixage réversible des noms) sur un Nautobot partagé. */
  projectScope?: string;
  /** Contexte de gouvernance optionnel pour qualifier les `DriftFindingDraft` produits lors du pull. */
  driftContext?: NautobotDriftContext;
  /** Marquage de traçabilité `archinex_*` écrit sur chaque objet de la tranche minimale (#376). */
  trace?: TraceContext;
  /** Simulation : aucune écriture n'est envoyée à Nautobot ; le plan est renvoyé dans le résumé (#376). */
  dryRun?: boolean;
  /** Adopte explicitement les objets existants NON marqués (sinon ils ne sont jamais modifiés) (#376). */
  adoptUnmarked?: boolean;
  /** Niveau de granularité de planification (`capacity_sizing` en avant-vente RFP vs `lld_allocated` en LLD, #447). */
  planningGranularity?: 'capacity_sizing' | 'lld_allocated';
  /** Collecteur interne du plan de synchronisation. */
  planSink?: SyncPlanEntry[];
  fetchImpl?: typeof fetch;
}

export function normalizeProjectScope(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '');
  return cleaned || 'default';
}

export function projectTagName(scope: string): string {
  return `project-${normalizeProjectScope(scope)}`;
}

export interface ResolvedProjectTagFilter {
  /** Nom du tag projet (`project-<scope>`) si un scope est actif. */
  tagName: string | null;
  /** Vrai si le tag existe dans Nautobot (`/api/extras/tags/`). */
  exists: boolean;
  /** Types de contenu autorisés par ce tag dans Nautobot (`null` si non renseigné par l'instance). */
  contentTypes: Set<string> | null;
  /**
   * Retourne le fragment de query string Nautobot 3.x (`&tags=<tagName>`) pour un `modelName` donné,
   * ou `''` si le tag n'existe pas encore ou ne couvre pas ce `content_type`.
   */
  forModel: (modelName: string) => string;
}

/**
 * Résout la disponibilité du tag d'isolation projet (`project-<scope>`) dans Nautobot 3.x.
 *
 * En Nautobot 3.x (`STRICT_FILTERING = True` par défaut) :
 *  - le paramètre de filtre sur les tags s'appelle `tags` (pluriel, et non `tag`) ;
 *  - filtrer par `?tags=<nom>` alors que le tag n'existe pas encore ou n'est pas autorisé
 *    pour le `content_type` de l'endpoint renvoie HTTP 400.
 */
export async function resolveProjectTagFilter(
  scope: string | undefined,
  clientOpts: NautobotClientOptions = {}
): Promise<ResolvedProjectTagFilter> {
  if (!scope) {
    return { tagName: null, exists: false, contentTypes: null, forModel: () => '' };
  }
  const tagName = projectTagName(scope);
  try {
    const res = await nbFetch(
      `/api/extras/tags/?name=${encodeURIComponent(tagName)}`,
      {},
      clientOpts
    );
    const results: any[] = Array.isArray(res?.results) ? res.results : [];
    const match = results.find(
      (t) => typeof t?.name === 'string' && t.name.toLowerCase() === tagName.toLowerCase()
    );
    if (!match) {
      return { tagName, exists: false, contentTypes: null, forModel: () => '' };
    }
    const rawTypes = Array.isArray(match.content_types) ? match.content_types : null;
    const contentTypes =
      rawTypes && rawTypes.length > 0
        ? new Set<string>(rawTypes.map((ct: unknown) => String(ct).trim().toLowerCase()))
        : null;
    const encoded = `&tags=${encodeURIComponent(tagName)}`;
    return {
      tagName,
      exists: true,
      contentTypes,
      forModel: (modelName: string) => {
        if (contentTypes && !contentTypes.has(modelName.toLowerCase())) {
          return '';
        }
        return encoded;
      }
    };
  } catch {
    return { tagName, exists: false, contentTypes: null, forModel: () => '' };
  }
}

export function scopedNautobotName(baseName: string, scope?: string, maxLen = 64): string {
  const raw = String(baseName || '').trim();
  if (!scope) return raw;
  const norm = normalizeProjectScope(scope);
  const prefix = `${norm}--`;
  if (raw.startsWith(prefix)) return raw.slice(0, maxLen);
  return `${prefix}${raw}`.slice(0, maxLen);
}

export function unscopeNautobotName(nautobotName: string, scope?: string): string {
  const raw = String(nautobotName || '').trim();
  if (!scope) return raw;
  const prefix = `${normalizeProjectScope(scope)}--`;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

export function belongsToProjectScope(nautobotName: string, scope?: string): boolean {
  if (!scope) return true;
  const prefix = `${normalizeProjectScope(scope)}--`;
  return String(nautobotName || '').trim().startsWith(prefix);
}

export function resolveProjectNautobotOptions(
  project?: {
    id?: string;
    shortName?: string | null;
    strategy?: string | Record<string, any> | null;
  } | null,
  overrideOpts: Partial<NautobotClientOptions> = {}
): NautobotClientOptions {
  let strategyObj: Record<string, any> = {};
  if (project?.strategy) {
    if (typeof project.strategy === 'string') {
      try {
        strategyObj = JSON.parse(project.strategy);
      } catch {
        strategyObj = {};
      }
    } else if (typeof project.strategy === 'object') {
      strategyObj = project.strategy;
    }
  }

  const nbCfg = (strategyObj.nautobot || {}) as {
    url?: string;
    token?: string;
    isolationPrefix?: string;
    isolateByProject?: boolean;
  };

  const baseUrl = overrideOpts.baseUrl || nbCfg.url?.trim() || undefined;
  const token = overrideOpts.token || nbCfg.token?.trim() || undefined;
  const hasDedicatedInstance = Boolean(baseUrl && baseUrl !== DEFAULT_NAUTOBOT_URL);
  const shouldIsolate =
    typeof nbCfg.isolateByProject === 'boolean' ? nbCfg.isolateByProject : !hasDedicatedInstance;

  let projectScope = overrideOpts.projectScope;
  if (!projectScope && shouldIsolate && (nbCfg.isolationPrefix || project?.shortName || project?.id)) {
    projectScope = normalizeProjectScope(
      nbCfg.isolationPrefix?.trim() || project?.shortName?.trim() || project?.id || 'default'
    );
  }

  return {
    ...(baseUrl ? { baseUrl } : {}),
    ...(token ? { token } : {}),
    ...(projectScope ? { projectScope } : {}),
    ...(overrideOpts.driftContext ? { driftContext: overrideOpts.driftContext } : {}),
    ...(overrideOpts.fetchImpl ? { fetchImpl: overrideOpts.fetchImpl } : {})
  };
}

export async function nbFetch(
  path: string,
  options: RequestInit = {},
  clientOpts: NautobotClientOptions = {},
  planOptions: { record?: boolean } = {}
): Promise<any> {
  // Simulation (#376) : toute écriture est interceptée et consignée au plan ; rien n'est envoyé à Nautobot.
  const method = String(options.method || 'GET').toUpperCase();
  if (clientOpts.dryRun && method !== 'GET') {
    if (planOptions.record !== false) clientOpts.planSink?.push({ kind: 'write', method, path });
    let body: Record<string, unknown> = {};
    try {
      body = options.body ? JSON.parse(String(options.body)) : {};
    } catch {
      body = {};
    }
    return { id: `dryrun-${path.replace(/\W+/g, '-')}-${String(body.name ?? body.cid ?? body.prefix ?? body.address ?? body.vid ?? '')}`, ...body };
  }
  const baseUrl = clientOpts.baseUrl || DEFAULT_NAUTOBOT_URL;
  const token = clientOpts.token || DEFAULT_NAUTOBOT_TOKEN;
  const fetchFn = clientOpts.fetchImpl || fetch;

  const url = `${baseUrl}${path}`;
  const res = await fetchFn(url, {
    ...options,
    headers: {
      Authorization: `Token ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(4000)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Nautobot ${options.method || 'GET'} ${path} -> ${res.status}: ${errText}`);
  }
  return res.json();
}

/**
 * Vrai si l'objet existant porte DÉJÀ toutes les valeurs du payload (aucune écriture nécessaire).
 * Prudent par construction : au moindre doute (forme inconnue), renvoie false et l'écriture a lieu.
 *  - clé de relation : l'objet imbriqué `{id}` doit avoir l'identifiant du payload ;
 *  - `tags` : comparaison sur les noms ; `custom_fields` : sous-ensemble ;
 *  - scalaires : égalité stricte (nombres et chaînes numériques tolérés).
 */
export function payloadAlreadyApplied(existing: Record<string, any>, payload: Record<string, unknown>): boolean {
  const scalarEq = (a: unknown, b: unknown) => a === b || (a !== null && b !== null && typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b));
  for (const [key, want] of Object.entries(payload)) {
    if (want === undefined) continue;
    const have = key === 'custom_fields' ? existing._custom_field_data ?? existing.custom_fields : existing[key];
    if (key === 'custom_fields') {
      if (!have || typeof have !== 'object') return false;
      for (const [ck, cv] of Object.entries(want as Record<string, unknown>)) {
        if (!scalarEq((have as Record<string, unknown>)[ck], cv)) return false;
      }
      continue;
    }
    if (key === 'tags') {
      if (!Array.isArray(want) || !Array.isArray(have)) return false;
      const names = new Set(have.map((t: any) => (t && typeof t === 'object' ? t.name : t)));
      if (!(want as any[]).every((t) => names.has(t && typeof t === 'object' ? t.name : t))) return false;
      continue;
    }
    if (have && typeof have === 'object' && !Array.isArray(have)) {
      const haveId = (have as Record<string, unknown>).id;
      if (typeof want === 'string' && haveId !== undefined && String(haveId) === want) continue;
      return false;
    }
    if (Array.isArray(want) || Array.isArray(have)) {
      if (JSON.stringify(want) !== JSON.stringify(have)) return false;
      continue;
    }
    if (!scalarEq(have, want)) return false;
  }
  return true;
}

/**
 * Écrit un objet de la tranche minimale avec marquage de traçabilité et push idempotent (#376, ADR-017).
 *  - absent → création (en Planned) avec marqueurs `archinex_*` ;
 *  - marqué, même empreinte d'intention → aucune écriture ;
 *  - marqué, empreinte différente → mise à jour des seuls champs d'intention (#398) ;
 *  - NON marqué → jamais modifié, sauf adoption explicite.
 */
/** Objets existants NON marqués que la synchronisation a laissés intacts : on ne leur rattache rien (#376). */
const skippedUnmarkedObjects = new WeakSet<object>();
export function isSkippedUnmarked(obj: unknown): boolean {
  return Boolean(obj) && typeof obj === 'object' && skippedUnmarkedObjects.has(obj as object);
}

export async function writeIntentObject(
  type: NonNullable<ReturnType<typeof ownedTypeFromListPath>>,
  listPath: string,
  existingItem: any | null,
  createPayload: Record<string, unknown>,
  patchOnExisting: boolean,
  clientOpts: NautobotClientOptions
): Promise<any> {
  const desiredHash = computeObjectIntentHash(type, createPayload);
  const markers = buildTraceCustomFields(
    clientOpts.trace,
    clientOpts.projectScope ? normalizeProjectScope(clientOpts.projectScope) : undefined,
    desiredHash
  );
  const payload: Record<string, unknown> = {
    ...createPayload,
    custom_fields: { ...((createPayload.custom_fields as Record<string, unknown>) || {}), ...markers }
  };
  const label = String(createPayload.name ?? createPayload.prefix ?? createPayload.address ?? createPayload.vid ?? '');
  const record = (action: IntentWriteAction, reason: string) =>
    clientOpts.planSink?.push({ kind: 'intent', action, type, name: label, reason });

  // Un appelant qui interdit la mise à jour (patchOnExisting = false) ne réécrit jamais un objet existant.
  const decision = planIntentWrite({
    exists: Boolean(existingItem),
    existingHash: readIntentHash(existingItem),
    desiredHash,
    adoptUnmarked: clientOpts.adoptUnmarked
  });
  if (existingItem && !patchOnExisting) {
    record('noop', 'Mise à jour non demandée par l\'appelant.');
    return existingItem;
  }
  record(decision.action, decision.reason);

  if (decision.action === 'create') {
    return nbFetch(listPath, { method: 'POST', body: JSON.stringify(payload) }, clientOpts, { record: false });
  }
  if (decision.action === 'skip_unmarked') {
    skippedUnmarkedObjects.add(existingItem);
    return existingItem;
  }
  if (decision.action === 'noop') return existingItem;

  // update | adopt : seuls les champs d'intention (et les marqueurs) sont réécrits (#398).
  const guarded = guardIntentPush(type, payload, true);
  if (!existingItem.id || Object.keys(guarded.payload).length === 0) return existingItem;
  try {
    return await nbFetch(
      `${listPath}${existingItem.id}/`,
      { method: 'PATCH', body: JSON.stringify(guarded.payload) },
      clientOpts,
      { record: false }
    );
  } catch {
    return existingItem;
  }
}

async function ensureCustomFieldDefinitions(
  definitions: ReadonlyArray<{ key: string; label: string; type: 'text' | 'integer' }>,
  clientOpts: NautobotClientOptions
): Promise<{ ensured: number; errors: string[] }> {
  let ensured = 0;
  const errors: string[] = [];
  const existingKeys = new Set<string>();
  try {
    // Nautobot 3.x (`STRICT_FILTERING = True`) n'expose pas le filtre `?key=` sur `/api/extras/custom-fields/`.
    const listed = await nbFetch('/api/extras/custom-fields/?limit=200', {}, clientOpts);
    for (const cf of Array.isArray(listed?.results) ? listed.results : []) {
      if (typeof cf?.key === 'string') existingKeys.add(cf.key);
    }
  } catch (e: any) {
    errors.push(`Lecture champs personnalisés : ${e.message}`);
    return { ensured, errors };
  }

  for (const def of definitions) {
    if (existingKeys.has(def.key)) continue;
    try {
      await nbFetch(
        '/api/extras/custom-fields/',
        {
          method: 'POST',
          body: JSON.stringify({
            key: def.key,
            label: def.label,
            type: def.type,
            required: false,
            content_types: TRACE_CONTENT_TYPES
          })
        },
        clientOpts
      );
      ensured++;
    } catch (e: any) {
      errors.push(`Champ personnalisé ${def.key}: ${e.message}`);
    }
  }
  return { ensured, errors };
}

/**
 * Crée (idempotent) les champs personnalisés de traçabilité `archinex_*` sur les types de la tranche minimale.
 * Prérequis Nautobot : droit d'écriture sur `extras.customfield` pour le jeton utilisé.
 */
export async function ensureTraceCustomFields(clientOpts: NautobotClientOptions): Promise<{ ensured: number; errors: string[] }> {
  return ensureCustomFieldDefinitions(TRACE_CUSTOM_FIELD_DEFINITIONS, clientOpts);
}

/**
 * Crée (idempotent) les champs personnalisés de write-back `realized_*` et `evidence_ref` (#399)
 * sur les types de la tranche minimale, pour que tout connecteur puisse y écrire ses preuves.
 */
export async function ensureRealizationCustomFields(
  clientOpts: NautobotClientOptions
): Promise<{ ensured: number; errors: string[] }> {
  return ensureCustomFieldDefinitions(REALIZATION_CUSTOM_FIELD_DEFINITIONS, clientOpts);
}

export async function getOrCreateByQuery(
  listPath: string,
  queryParam: string,
  createPayload: Record<string, unknown>,
  patchOnExisting = true,
  clientOpts: NautobotClientOptions = {}
): Promise<any> {
  const sep = listPath.includes('?') ? '&' : '?';
  const existing = await nbFetch(`${listPath}${sep}${queryParam}&depth=1`, {}, clientOpts);
  const ownedType = ownedTypeFromListPath(listPath);
  if (ownedType) {
    return writeIntentObject(ownedType, listPath, existing?.results?.[0] ?? null, createPayload, patchOnExisting, clientOpts);
  }
  if (existing.results && existing.results.length > 0) {
    const item = existing.results[0];
    if (patchOnExisting && item.id && payloadAlreadyApplied(item, createPayload)) return item;
    if (patchOnExisting && item.id) {
      // Propriété des champs (ADR-017, #398) : sur un objet existant, seuls les champs d'INTENTION sont réécrits.
      // Jamais de statut ni de champ réalisé : un nouveau push ne fait pas régresser ce qu'un connecteur a réalisé.
      const guarded = guardIntentPush(ownedTypeFromListPath(listPath), createPayload, true);
      if (Object.keys(guarded.payload).length === 0) return item;
      try {
        return await nbFetch(
          `${listPath}${item.id}/`,
          {
            method: 'PATCH',
            body: JSON.stringify(guarded.payload)
          },
          clientOpts
        );
      } catch {
        return item;
      }
    }
    return item;
  }
  return nbFetch(
    listPath,
    {
      method: 'POST',
      body: JSON.stringify(createPayload)
    },
    clientOpts
  );
}

/**
 * Normalise un identifiant de zone vers la convention `zone-<nom>` attendue par IP Flow Manager (`nautobot_adapter.py`).
 */
export function toZoneTagName(zoneId: string): string {
  const slug = zoneId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `zone-${slug || 'default'}`.slice(0, 100);
}

/**
 * Calcule le préfixe réseau IPv4 (ex. `10.20.0.10/24` -> `10.20.0.0/24`) pour alimenter IPAM.
 */
export function cidrToNetworkPrefix(cidr: string): string | null {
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

export function mapNautobotInterfaceType(ifaceType: string): string {
  const norm = ifaceType.trim().toLowerCase();
  if (norm === 'management' || norm === 'oob') return '1000base-t';
  if (norm.includes('sriov') || norm.includes('dpdk') || norm === 'data' || norm.includes('10g')) {
    return '10gbase-x-sfpp';
  }
  if (norm.includes('virtual') || norm.includes('loopback') || norm.includes('tunnel')) {
    return 'virtual';
  }
  return '1000base-t';
}

const NAUTOBOT_VPN_ENCRYPTION_CHOICES = [
  'AES-128-CBC',
  'AES-128-GCM',
  'AES-192-CBC',
  'AES-192-GCM',
  'AES-256-CBC',
  'AES-256-GCM',
  'DES',
  '3DES'
] as const;

const NAUTOBOT_VPN_DH_GROUP_CHOICES = new Set([
  '1', '2', '5', '14', '19', '20', '21', '22', '23', '24', '25',
  '26', '27', '28', '29', '30', '31', '32', '33', '34'
]);

const VPN_ENCRYPTION_TOKEN_REGEX =
  /(?<![A-Z0-9])(AES-256-GCM|AES-256-CBC|AES-192-GCM|AES-192-CBC|AES-128-GCM|AES-128-CBC|3DES-CBC|3DES|DES)(?![A-Z0-9])/g;

export function normalizeVpnEncryptionChoices(raw: string): string[] {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (!cleaned || cleaned === 'UNSPECIFIED') return [];
  const choices: string[] = [];
  const seen = new Set<string>();
  for (const match of cleaned.matchAll(VPN_ENCRYPTION_TOKEN_REGEX)) {
    const token = match[1] === '3DES-CBC' ? '3DES' : match[1];
    if (
      (NAUTOBOT_VPN_ENCRYPTION_CHOICES as readonly string[]).includes(token) &&
      !seen.has(token)
    ) {
      seen.add(token);
      choices.push(token);
    }
  }
  return choices;
}

export function normalizeVpnDhGroupChoices(raw: string): string[] {
  const groups: string[] = [];
  const seen = new Set<string>();
  for (const match of String(raw || '').matchAll(/(?<![0-9])(\d{1,2})(?![0-9])/g)) {
    const token = String(Number(match[1]));
    if (NAUTOBOT_VPN_DH_GROUP_CHOICES.has(token) && !seen.has(token)) {
      seen.add(token);
      groups.push(token);
    }
  }
  return groups.length > 0 ? groups : ['20'];
}

/**
 * Noms logiques (avant préfixage de projet) des objets VPN natifs Nautobot associés à un tunnel du graphe.
 * Dérivés de l'identifiant du tunnel : partagés par la synchronisation (écriture) et la détection de dérive (lecture),
 * sans aucun nom de scénario.
 */
export function vpnObjectLogicalNames(tunnelId: string): {
  ikeProposal: string;
  ipsecProposal: string;
  profile: string;
} {
  return {
    ikeProposal: `ike-prop-${tunnelId}`,
    ipsecProposal: `ipsec-prop-${tunnelId}`,
    profile: `vpn-prof-${tunnelId}`
  };
}
