import {
  fetchWithTimeout,
  sanitizeBaseUrl,
  type AdapterMode,
  type BaseAdapterOptions
} from './adapterTypes.js';
import { resolveConnectorNautobotToken } from './connectorAuth.js';
import {
  GitopsForgeAdapter,
  type ForgejoClientOptions,
  type ForgejoPushExportResult
} from './gitopsForgeAdapter.js';
import {
  buildSylvaBundleFromNautobot,
  extractNautobotMarkers,
  hasArchinexTraceMarkers,
  type ArchinexNautobotMarkers,
  type BuildSylvaBundleOptions,
  type NautobotRawInterface,
  type NautobotRawRecord,
  type NautobotSylvaSnapshot
} from './sylvaBundleBuilder.js';
import {
  buildConnectorWriteBackPayload,
  writeBackToNautobot,
  type NautobotWriteBackResult,
  type RealizedStatus
} from './writeBackContract.js';

export const SYLVA_GITOPS_CONNECTOR_NAME = 'sylva-gitops-connector';
export const SYLVA_GITOPS_CONNECTOR_VERSION = '1.0.0';

export type NautobotOwnedSliceType =
  | 'tenancy.tenant'
  | 'dcim.device'
  | 'ipam.prefix'
  | 'ipam.vlan'
  | 'ipam.ipaddress';

export interface MarkedNautobotObjectRef {
  objectType: NautobotOwnedSliceType;
  objectPath: string;
  id: string;
  name: string;
  markers: ArchinexNautobotMarkers;
}

export interface SylvaGitopsConnectorOptions extends BaseAdapterOptions {
  nautobotToken?: string;
  env?: Record<string, string | undefined>;
  forge?: ForgejoClientOptions;
}

export interface ReadMarkedInventoryOptions extends SylvaGitopsConnectorOptions {
  queryMode?: 'rest' | 'graphql';
  projectId?: string;
  subjectId?: string;
  decisionId?: string;
  siteSlugs?: string[];
  maxPages?: number;
}

export interface MarkedInventoryReadResult {
  reachable: boolean;
  mode: AdapterMode;
  baseUrl: string;
  queryMode: 'rest' | 'graphql';
  snapshot: NautobotSylvaSnapshot;
  consumedObjects: MarkedNautobotObjectRef[];
  ignoredUnmarkedCount: number;
  checkedAt: string;
  errors: string[];
}

export interface SyncNautobotToSylvaGitopsOptions extends ReadMarkedInventoryOptions {
  owner: string;
  repo: string;
  bundleOptions?: BuildSylvaBundleOptions;
  createRepoIfMissing?: boolean;
  includeTenantWorkloads?: boolean;
  dryRun?: boolean;
  forgeFetchImpl?: typeof fetch;
  failureEvidenceRef?: string;
}

export interface SylvaGitopsSyncResult {
  reachable: boolean;
  mode: AdapterMode | 'dry_run';
  applied: boolean;
  consumedObjects: MarkedNautobotObjectRef[];
  bundle?: ReturnType<typeof buildSylvaBundleFromNautobot>;
  forgeResult?: ForgejoPushExportResult;
  writeBackResults: NautobotWriteBackResult[];
  checkedAt: string;
  errors: string[];
}

export interface SylvaComplianceWriteBackContext {
  baseUrl: string;
  nautobotToken: string;
  objectPath: string;
  revision: string | number;
  evidenceRef: string;
  realizedStatus?: RealizedStatus;
  realizedAt?: string;
  fetchImpl: typeof fetch;
}

const SLICE_ENDPOINTS: ReadonlyArray<{
  objectType: NautobotOwnedSliceType;
  listPath: string;
  snapshotKey: keyof Pick<
    NautobotSylvaSnapshot,
    'tenants' | 'devices' | 'prefixes' | 'vlans' | 'ipAddresses'
  >;
}> = [
  { objectType: 'tenancy.tenant', listPath: '/api/tenancy/tenants/', snapshotKey: 'tenants' },
  { objectType: 'dcim.device', listPath: '/api/dcim/devices/', snapshotKey: 'devices' },
  { objectType: 'ipam.prefix', listPath: '/api/ipam/prefixes/', snapshotKey: 'prefixes' },
  { objectType: 'ipam.vlan', listPath: '/api/ipam/vlans/', snapshotKey: 'vlans' },
  { objectType: 'ipam.ipaddress', listPath: '/api/ipam/ip-addresses/', snapshotKey: 'ipAddresses' }
];

const GRAPHQL_MARKED_INVENTORY_QUERY = `query ReadArchinexMarkedSylvaInventory($site_slug: [String]) {
  tenants {
    id
    name
    description
    tags { name }
    _custom_field_data
  }
  devices(location: $site_slug) {
    id
    name
    comments
    status { name value }
    role { name }
    device_type { model }
    platform { name }
    primary_ip4 { address host }
    tags { name }
    _custom_field_data
    interfaces {
      id
      name
      type
      mgmt_only
      mac_address
      ip_addresses { address host }
    }
  }
  prefixes {
    id
    prefix
    status { name value }
    tags { name }
    _custom_field_data
  }
  vlans {
    id
    vid
    name
    status { name value }
    tags { name }
    _custom_field_data
  }
  ip_addresses {
    id
    address
    dns_name
    status { name value }
    tags { name }
    _custom_field_data
  }
  vrfs {
    id
    name
    description
  }
}`;

function normalizeScopePrefix(projectId?: string): string {
  return String(projectId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

function matchesReadFilters(
  record: NautobotRawRecord,
  markers: ArchinexNautobotMarkers,
  filters: Pick<ReadMarkedInventoryOptions, 'projectId' | 'subjectId' | 'decisionId'>
): boolean {
  if (filters.projectId) {
    const scopeNorm = normalizeScopePrefix(filters.projectId);
    const scopePrefix = scopeNorm ? `${scopeNorm}--` : '';
    const recordName = String(record.name || '').trim();
    const tags = Array.isArray(record.tags)
      ? record.tags.map((t) => (typeof t === 'string' ? t : String(t?.name || '')))
      : [];
    const matchesProjectMarker = markers.projectId === filters.projectId;
    const matchesProjectScope = Boolean(scopePrefix && recordName.startsWith(scopePrefix));
    const matchesProjectTag = Boolean(scopeNorm && tags.includes(`project-${scopeNorm}`));
    if (!matchesProjectMarker && !matchesProjectScope && !matchesProjectTag) {
      return false;
    }
  }
  if (filters.subjectId && markers.subjectId !== filters.subjectId) {
    return false;
  }
  if (filters.decisionId && markers.decisionId !== filters.decisionId) {
    return false;
  }
  return true;
}

function resolveNextPath(baseUrl: string, nextUrl: string | null | undefined): string | null {
  if (!nextUrl || typeof nextUrl !== 'string') return null;
  const trimmed = nextUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsedNext = new URL(trimmed);
    const parsedBase = new URL(baseUrl);
    if (parsedNext.origin !== parsedBase.origin) {
      return `${parsedBase.origin}${parsedNext.pathname}${parsedNext.search}`;
    }
    return `${parsedNext.pathname}${parsedNext.search}`;
  } catch {
    return null;
  }
}

function buildObjectPath(listPath: string, id: string): string {
  const cleanBase = listPath.endsWith('/') ? listPath : `${listPath}/`;
  return `${cleanBase}${encodeURIComponent(id)}/`;
}

function mapRealizedStatusToNautobot(
  objectType: NautobotOwnedSliceType,
  realizedStatus: RealizedStatus
): string | undefined {
  // Un Tenant Nautobot ne possède pas de champ `status` (ADR-017 / field-ownership.md)
  if (objectType === 'tenancy.tenant') {
    return undefined;
  }
  if (realizedStatus === 'failed') return 'Failed';
  if (realizedStatus === 'active') return 'Active';
  if (realizedStatus === 'staged' || realizedStatus === 'provisioning') return 'Staged';
  return undefined;
}

function inferObjectTypeFromPath(objectPath: string): NautobotOwnedSliceType {
  if (objectPath.includes('/tenancy/tenants/')) return 'tenancy.tenant';
  if (objectPath.includes('/ipam/prefixes/')) return 'ipam.prefix';
  if (objectPath.includes('/ipam/vlans/')) return 'ipam.vlan';
  if (objectPath.includes('/ipam/ip-addresses/')) return 'ipam.ipaddress';
  return 'dcim.device';
}

/**
 * Connecteur de référence Sylva GitOps derrière Nautobot (ADR-017 / #381 / #399).
 *
 * Lit les objets porteurs de marqueurs `archinex_*` depuis Nautobot (REST ou GraphQL),
 * génère le bundle déterministe `workload-clusters/<cluster>/values.yaml` + `workload-cluster.yaml`,
 * délègue l'ouverture PR/MR à `GitopsForgeAdapter` (Forgejo / GitHub / GitLab),
 * et remonte la preuve de réalisation via le contrat de write-back #399.
 */
export class SylvaGitopsConnector {
  private readonly defaultOptions: SylvaGitopsConnectorOptions;

  constructor(defaultOptions: SylvaGitopsConnectorOptions = {}) {
    this.defaultOptions = defaultOptions;
  }

  private resolveRuntimeConfig(override?: SylvaGitopsConnectorOptions) {
    const env = override?.env ?? this.defaultOptions.env;
    const baseUrl = sanitizeBaseUrl(
      override?.baseUrl ||
        this.defaultOptions.baseUrl ||
        env?.NAUTOBOT_URL ||
        process.env.NAUTOBOT_URL ||
        'http://127.0.0.1:8080'
    );
    const tokenRes = resolveConnectorNautobotToken(SYLVA_GITOPS_CONNECTOR_NAME, {
      nautobotToken: override?.nautobotToken ?? this.defaultOptions.nautobotToken,
      env,
      strictLeastPrivilege: true
    });
    return {
      baseUrl,
      tokenRes,
      timeoutMs: override?.timeoutMs ?? this.defaultOptions.timeoutMs ?? 5000,
      fetchImpl: override?.fetchImpl ?? this.defaultOptions.fetchImpl,
      forge: { ...(this.defaultOptions.forge || {}), ...(override?.forge || {}) }
    };
  }

  private async fetchPaginatedRestList<T extends Record<string, unknown>>(
    baseUrl: string,
    initialPath: string,
    headers: Record<string, string>,
    timeoutMs: number,
    fetchImpl: typeof fetch | undefined,
    maxPages: number,
    options: { ignoreNotFound?: boolean } = {}
  ): Promise<{
    reachable: boolean;
    ok: boolean;
    results: T[];
    error?: string;
  }> {
    const results: T[] = [];
    let currentTarget: string | null = initialPath;
    let pages = 0;

    while (currentTarget && pages < maxPages) {
      pages += 1;
      const url = currentTarget.startsWith('http') ? currentTarget : `${baseUrl}${currentTarget}`;
      const res = await fetchWithTimeout<{ results?: T[]; next?: string | null }>(
        url,
        { method: 'GET', headers },
        timeoutMs,
        fetchImpl
      );

      if (res.networkError) {
        return {
          reachable: false,
          ok: false,
          results,
          error: res.error || `Nautobot injoignable sur ${initialPath}`
        };
      }

      if (!res.ok) {
        if (options.ignoreNotFound && res.status === 404) {
          return { reachable: true, ok: true, results };
        }
        return {
          reachable: true,
          ok: false,
          results,
          error: res.error || `HTTP ${res.status} sur ${initialPath}`
        };
      }

      const pageItems = Array.isArray(res.data?.results) ? res.data.results : [];
      results.push(...pageItems);
      currentTarget = resolveNextPath(baseUrl, res.data?.next);
    }

    return { reachable: true, ok: true, results };
  }

  async readMarkedInventory(
    options: ReadMarkedInventoryOptions = {}
  ): Promise<MarkedInventoryReadResult> {
    const checkedAt = new Date().toISOString();
    const cfg = this.resolveRuntimeConfig(options);
    const queryMode = options.queryMode ?? 'rest';
    const emptySnapshot: NautobotSylvaSnapshot = {
      tenants: [],
      devices: [],
      interfacesByDeviceId: {},
      prefixes: [],
      vlans: [],
      ipAddresses: [],
      vrfs: []
    };

    if (!cfg.tokenRes.valid || !cfg.tokenRes.token) {
      return {
        reachable: false,
        mode: 'degraded',
        baseUrl: cfg.baseUrl,
        queryMode,
        snapshot: emptySnapshot,
        consumedObjects: [],
        ignoredUnmarkedCount: 0,
        checkedAt,
        errors: cfg.tokenRes.errors
      };
    }

    const headers: Record<string, string> = {
      Authorization: `Token ${cfg.tokenRes.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    };

    const rawCollections: Record<
      'tenants' | 'devices' | 'prefixes' | 'vlans' | 'ipAddresses' | 'vrfs',
      NautobotRawRecord[]
    > = {
      tenants: [],
      devices: [],
      prefixes: [],
      vlans: [],
      ipAddresses: [],
      vrfs: []
    };
    const interfacesByDeviceId: Record<string, NautobotRawInterface[]> = {};
    const errors: string[] = [];
    let reachable = true;

    if (queryMode === 'graphql') {
      const gqlRes = await fetchWithTimeout<{
        data?: {
          tenants?: NautobotRawRecord[];
          devices?: NautobotRawRecord[];
          prefixes?: NautobotRawRecord[];
          vlans?: NautobotRawRecord[];
          ip_addresses?: NautobotRawRecord[];
          vrfs?: NautobotRawRecord[];
        };
        errors?: Array<{ message?: string }>;
      }>(
        `${cfg.baseUrl}/api/graphql/`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            query: GRAPHQL_MARKED_INVENTORY_QUERY,
            variables:
              options.siteSlugs && options.siteSlugs.length > 0
                ? { site_slug: options.siteSlugs }
                : {}
          })
        },
        cfg.timeoutMs,
        cfg.fetchImpl
      );

      if (gqlRes.networkError) {
        return {
          reachable: false,
          mode: 'degraded',
          baseUrl: cfg.baseUrl,
          queryMode,
          snapshot: emptySnapshot,
          consumedObjects: [],
          ignoredUnmarkedCount: 0,
          checkedAt,
          errors: [gqlRes.error || 'Nautobot GraphQL injoignable']
        };
      }

      if (!gqlRes.ok || (Array.isArray(gqlRes.data?.errors) && gqlRes.data.errors.length > 0)) {
        return {
          reachable: true,
          mode: 'degraded',
          baseUrl: cfg.baseUrl,
          queryMode,
          snapshot: emptySnapshot,
          consumedObjects: [],
          ignoredUnmarkedCount: 0,
          checkedAt,
          errors: [
            gqlRes.error ||
              gqlRes.data?.errors?.map((e) => e.message).filter(Boolean).join(' ; ') ||
              `Erreur GraphQL HTTP ${gqlRes.status}`
          ]
        };
      }

      const data = gqlRes.data?.data || {};
      rawCollections.tenants = Array.isArray(data.tenants) ? data.tenants : [];
      rawCollections.devices = Array.isArray(data.devices) ? data.devices : [];
      rawCollections.prefixes = Array.isArray(data.prefixes) ? data.prefixes : [];
      rawCollections.vlans = Array.isArray(data.vlans) ? data.vlans : [];
      rawCollections.ipAddresses = Array.isArray(data.ip_addresses) ? data.ip_addresses : [];
      rawCollections.vrfs = Array.isArray(data.vrfs) ? data.vrfs : [];

      for (const dev of rawCollections.devices) {
        if (dev.id && Array.isArray(dev.interfaces)) {
          interfacesByDeviceId[String(dev.id)] = dev.interfaces;
        }
      }
    } else {
      const maxPages = options.maxPages ?? 25;
      for (const slice of SLICE_ENDPOINTS) {
        const listRes = await this.fetchPaginatedRestList<NautobotRawRecord>(
          cfg.baseUrl,
          `${slice.listPath}?limit=200`,
          headers,
          cfg.timeoutMs,
          cfg.fetchImpl,
          maxPages
        );
        if (!listRes.reachable) {
          return {
            reachable: false,
            mode: 'degraded',
            baseUrl: cfg.baseUrl,
            queryMode,
            snapshot: emptySnapshot,
            consumedObjects: [],
            ignoredUnmarkedCount: 0,
            checkedAt,
            errors: [listRes.error || 'Nautobot injoignable']
          };
        }
        if (!listRes.ok) {
          errors.push(listRes.error || `Échec lecture ${slice.listPath}`);
        } else {
          rawCollections[slice.snapshotKey] = listRes.results;
        }
      }

      if (errors.length > 0 && rawCollections.devices.length === 0 && rawCollections.tenants.length === 0) {
        return {
          reachable,
          mode: 'degraded',
          baseUrl: cfg.baseUrl,
          queryMode,
          snapshot: emptySnapshot,
          consumedObjects: [],
          ignoredUnmarkedCount: 0,
          checkedAt,
          errors
        };
      }

      // Interfaces & VRFs (tolérant si absents sur un mock minimal)
      const ifaceListRes = await this.fetchPaginatedRestList<
        NautobotRawInterface & { device?: string | { id?: string } } & Record<string, unknown>
      >(
        cfg.baseUrl,
        '/api/dcim/interfaces/?limit=200',
        headers,
        cfg.timeoutMs,
        cfg.fetchImpl,
        maxPages,
        { ignoreNotFound: true }
      );
      if (ifaceListRes.ok) {
        for (const iface of ifaceListRes.results) {
          const devId =
            typeof iface.device === 'string'
              ? iface.device
              : iface.device && typeof iface.device === 'object'
                ? iface.device.id
                : undefined;
          if (!devId) continue;
          const list = interfacesByDeviceId[String(devId)] || [];
          list.push(iface);
          interfacesByDeviceId[String(devId)] = list;
        }
      }

      const vrfListRes = await this.fetchPaginatedRestList<NautobotRawRecord>(
        cfg.baseUrl,
        '/api/ipam/vrfs/?limit=100',
        headers,
        cfg.timeoutMs,
        cfg.fetchImpl,
        maxPages,
        { ignoreNotFound: true }
      );
      if (vrfListRes.ok) {
        rawCollections.vrfs = vrfListRes.results;
      }
    }

    const snapshot: NautobotSylvaSnapshot = {
      tenants: [],
      devices: [],
      interfacesByDeviceId,
      prefixes: [],
      vlans: [],
      ipAddresses: [],
      vrfs: rawCollections.vrfs
    };
    const consumedObjects: MarkedNautobotObjectRef[] = [];
    let ignoredUnmarkedCount = 0;

    for (const slice of SLICE_ENDPOINTS) {
      for (const rec of rawCollections[slice.snapshotKey]) {
        const markers = extractNautobotMarkers(rec);
        if (!hasArchinexTraceMarkers(markers)) {
          ignoredUnmarkedCount += 1;
          continue;
        }
        if (!matchesReadFilters(rec, markers, options)) {
          continue;
        }
        snapshot[slice.snapshotKey].push(rec);
        const recId = rec.id ? String(rec.id) : '';
        if (recId) {
          consumedObjects.push({
            objectType: slice.objectType,
            objectPath: buildObjectPath(slice.listPath, recId),
            id: recId,
            name: String(rec.name || rec.prefix || rec.address || recId),
            markers
          });
        }
      }
    }

    return {
      reachable,
      mode: errors.length === 0 ? 'live' : 'degraded',
      baseUrl: cfg.baseUrl,
      queryMode,
      snapshot,
      consumedObjects,
      ignoredUnmarkedCount,
      checkedAt,
      errors
    };
  }

  async syncNautobotToSylvaGitops(
    options: SyncNautobotToSylvaGitopsOptions
  ): Promise<SylvaGitopsSyncResult> {
    const checkedAt = new Date().toISOString();
    const cfg = this.resolveRuntimeConfig(options);

    if (!cfg.tokenRes.valid || !cfg.tokenRes.token) {
      return {
        reachable: false,
        mode: 'degraded',
        applied: false,
        consumedObjects: [],
        writeBackResults: [],
        checkedAt,
        errors: cfg.tokenRes.errors
      };
    }

    const readRes = await this.readMarkedInventory(options);
    if (!readRes.reachable || readRes.mode === 'degraded') {
      return {
        reachable: readRes.reachable,
        mode: 'degraded',
        applied: false,
        consumedObjects: readRes.consumedObjects,
        writeBackResults: [],
        checkedAt,
        errors: readRes.errors
      };
    }

    if (readRes.consumedObjects.length === 0) {
      return {
        reachable: true,
        mode: 'degraded',
        applied: false,
        consumedObjects: [],
        writeBackResults: [],
        checkedAt,
        errors: ['Aucun objet Nautobot porteur des marqueurs archinex_* à consommer.']
      };
    }

    let bundle: ReturnType<typeof buildSylvaBundleFromNautobot>;
    try {
      bundle = buildSylvaBundleFromNautobot(readRes.snapshot, {
        ...options.bundleOptions,
        projectScope: options.bundleOptions?.projectScope ?? options.projectId,
        includeTenantWorkloads: options.includeTenantWorkloads
      });
    } catch (err) {
      return {
        reachable: true,
        mode: 'degraded',
        applied: false,
        consumedObjects: readRes.consumedObjects,
        writeBackResults: [],
        checkedAt,
        errors: [err instanceof Error ? err.message : String(err)]
      };
    }

    if (options.dryRun) {
      return {
        reachable: true,
        mode: 'dry_run',
        applied: false,
        consumedObjects: readRes.consumedObjects,
        bundle,
        writeBackResults: [],
        checkedAt,
        errors: []
      };
    }

    const forgeAdapter = new GitopsForgeAdapter({
      ...cfg.forge,
      timeoutMs: cfg.forge.timeoutMs ?? cfg.timeoutMs,
      fetchImpl: options.forgeFetchImpl ?? cfg.forge.fetchImpl ?? cfg.fetchImpl
    });

    const forgeResult = await forgeAdapter.pushSylvaExportAndOpenPr({
      ...cfg.forge,
      owner: options.owner,
      repo: options.repo,
      bundle,
      createRepoIfMissing: options.createRepoIfMissing,
      includeTenantWorkloads: options.includeTenantWorkloads,
      fetchImpl: options.forgeFetchImpl ?? cfg.forge.fetchImpl ?? cfg.fetchImpl
    });

    const prSucceeded =
      (forgeResult.mode === 'forgejo_pr' ||
        forgeResult.mode === 'github_pr' ||
        forgeResult.mode === 'gitlab_mr') &&
      Boolean(forgeResult.pullRequestUrl?.trim());

    const writeBackResults: NautobotWriteBackResult[] = [];
    const errors = [...forgeResult.errors];

    if (prSucceeded && forgeResult.pullRequestUrl) {
      for (const obj of readRes.consumedObjects) {
        const revision = obj.markers.decisionRevision ?? bundle.provenance.revision;
        const payload = buildConnectorWriteBackPayload({
          realizedStatus: 'staged',
          realizedRevision: revision,
          connectorName: SYLVA_GITOPS_CONNECTOR_NAME,
          connectorVersion: SYLVA_GITOPS_CONNECTOR_VERSION,
          evidenceRef: forgeResult.pullRequestUrl,
          realizedAt: forgeResult.checkedAt
        });
        const wbRes = await writeBackToNautobot(
          {
            baseUrl: cfg.baseUrl,
            nautobotToken: cfg.tokenRes.token,
            objectPath: obj.objectPath,
            nautobotStatus: mapRealizedStatusToNautobot(obj.objectType, 'staged'),
            timeoutMs: cfg.timeoutMs,
            fetchImpl: cfg.fetchImpl
          },
          payload
        );
        writeBackResults.push(wbRes);
        if (!wbRes.applied) {
          errors.push(...wbRes.errors);
        }
      }
    } else if (options.failureEvidenceRef && options.failureEvidenceRef.trim()) {
      for (const obj of readRes.consumedObjects) {
        const revision = obj.markers.decisionRevision ?? bundle.provenance.revision;
        const payload = buildConnectorWriteBackPayload({
          realizedStatus: 'failed',
          realizedRevision: revision,
          connectorName: SYLVA_GITOPS_CONNECTOR_NAME,
          connectorVersion: SYLVA_GITOPS_CONNECTOR_VERSION,
          evidenceRef: options.failureEvidenceRef.trim(),
          realizedAt: forgeResult.checkedAt
        });
        const wbRes = await writeBackToNautobot(
          {
            baseUrl: cfg.baseUrl,
            nautobotToken: cfg.tokenRes.token,
            objectPath: obj.objectPath,
            nautobotStatus: mapRealizedStatusToNautobot(obj.objectType, 'failed'),
            timeoutMs: cfg.timeoutMs,
            fetchImpl: cfg.fetchImpl
          },
          payload
        );
        writeBackResults.push(wbRes);
        if (!wbRes.applied) {
          errors.push(...wbRes.errors);
        }
      }
    }

    const allWriteBacksOk =
      prSucceeded &&
      writeBackResults.length === readRes.consumedObjects.length &&
      writeBackResults.every((r) => r.applied);

    return {
      reachable: forgeResult.reachable && writeBackResults.every((r) => r.reachable),
      mode: allWriteBacksOk ? 'live' : 'degraded',
      applied: allWriteBacksOk,
      consumedObjects: readRes.consumedObjects,
      bundle,
      forgeResult,
      writeBackResults,
      checkedAt,
      errors
    };
  }

  /**
   * Point d'entrée conforme au kit de conformité #399 (`CompliantWriteBackConnector.executeWriteBack`).
   * Passe `ctx.evidenceRef` tel quel sans jamais inventer de repli.
   */
  async executeWriteBack(ctx: SylvaComplianceWriteBackContext): Promise<NautobotWriteBackResult> {
    const realizedStatus: RealizedStatus = ctx.realizedStatus ?? 'staged';
    const payload = buildConnectorWriteBackPayload({
      realizedStatus,
      realizedRevision: ctx.revision,
      connectorName: SYLVA_GITOPS_CONNECTOR_NAME,
      connectorVersion: SYLVA_GITOPS_CONNECTOR_VERSION,
      evidenceRef: ctx.evidenceRef,
      realizedAt: ctx.realizedAt
    });

    const tokenRes = resolveConnectorNautobotToken(SYLVA_GITOPS_CONNECTOR_NAME, {
      nautobotToken: ctx.nautobotToken,
      env: this.defaultOptions.env,
      strictLeastPrivilege: true
    });

    if (!tokenRes.valid || !tokenRes.token) {
      return {
        reachable: false,
        mode: 'degraded',
        applied: false,
        objectPath: ctx.objectPath,
        statusCode: 0,
        payload,
        checkedAt: new Date().toISOString(),
        errors: tokenRes.errors
      };
    }

    const objectType = inferObjectTypeFromPath(ctx.objectPath);
    return writeBackToNautobot(
      {
        baseUrl: ctx.baseUrl,
        nautobotToken: tokenRes.token,
        objectPath: ctx.objectPath,
        nautobotStatus: mapRealizedStatusToNautobot(objectType, realizedStatus),
        timeoutMs: 1500,
        fetchImpl: ctx.fetchImpl
      },
      payload
    );
  }
}

export function createSylvaGitopsConnector(
  options?: SylvaGitopsConnectorOptions
): SylvaGitopsConnector {
  return new SylvaGitopsConnector(options);
}
