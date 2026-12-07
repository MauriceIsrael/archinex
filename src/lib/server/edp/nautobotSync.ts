import {
  buildTraceCustomFields,
  summarizeSyncPlan,
  type SyncPlanEntry
} from './traceMarkers.js';
import type { MultiAxisHydratedInventory } from './refinementCoverage.js';
import {
  buildOobVrfPayload,
  deterministicVrfRd,
  planOobVrfEntries,
  resolvePlannedInterfaceVrfId
} from './oobVrfReconciliation.js';
import {
  syncPlannedNetworkCablesAndIpam,
  syncPlannedRacksToNautobot
} from './nautobotPlannedAxesSync.js';
import {
  DEFAULT_NAUTOBOT_URL,
  belongsToProjectScope,
  cidrToNetworkPrefix,
  ensureRealizationCustomFields,
  ensureTraceCustomFields,
  getOrCreateByQuery,
  isSkippedUnmarked,
  mapNautobotInterfaceType,
  nbFetch,
  normalizeProjectScope,
  normalizeVpnDhGroupChoices,
  normalizeVpnEncryptionChoices,
  payloadAlreadyApplied,
  projectTagName,
  resolveProjectNautobotOptions,
  resolveProjectTagFilter,
  scopedNautobotName,
  toZoneTagName,
  unscopeNautobotName,
  vpnObjectLogicalNames,
  writeIntentObject,
  type NautobotClientOptions,
  type NautobotDriftContext,
  type NautobotLivePullResult,
  type NautobotSyncSummary,
  type ResolvedProjectTagFilter
} from './nautobotClient.js';

export {
  belongsToProjectScope,
  ensureRealizationCustomFields,
  normalizeProjectScope,
  normalizeVpnDhGroupChoices,
  normalizeVpnEncryptionChoices,
  payloadAlreadyApplied,
  projectTagName,
  resolveProjectNautobotOptions,
  resolveProjectTagFilter,
  scopedNautobotName,
  unscopeNautobotName,
  vpnObjectLogicalNames,
  type NautobotClientOptions,
  type NautobotDriftContext,
  type NautobotLivePullResult,
  type NautobotSyncSummary,
  type ResolvedProjectTagFilter
};
export { pullLiveInventoryFromNautobot } from './nautobotLivePull.js';

/**
 * Synchronise de manière idempotente l'inventaire hydraté multi-axes et son graphe de réconciliation
 * (Tenants partenaires, Provider, CircuitType, Circuits, Terminaisons A/Z,
 * objets natifs du module VPN Nautobot 3.x : `vpn.VPNPhase1Policy`, `vpn.VPNPhase2Policy`, `vpn.VPNProfile`, `vpn.VPNTunnel`,
 * VLAN et préfixes IP des liens, équipements externes et nœuds de médiation déclarés par le graphe,
 * et serveurs Bare-Metal Sylva) dans l'instance Nautobot 3.x active.
 * Un graphe de réconciliation vide (aucune feuille d'ontologie liée n'en déclare) ne produit aucun de ces objets.
 */
export async function syncHydratedInventoryToNautobot(
  hydrated: MultiAxisHydratedInventory,
  clientOptsInput: NautobotClientOptions = {}
): Promise<NautobotSyncSummary> {
  // Collecteur du plan (objets d'intention et écritures de support) ; partagé par tous les appels de cette synchronisation.
  const planSink: SyncPlanEntry[] = [];
  let clientOpts: NautobotClientOptions = { ...clientOptsInput, planSink };
  const baseUrl = clientOpts.baseUrl || DEFAULT_NAUTOBOT_URL;
  const scope = clientOpts.projectScope ? normalizeProjectScope(clientOpts.projectScope) : undefined;
  const effectiveGranularity: 'capacity_sizing' | 'lld_allocated' =
    clientOpts.planningGranularity ?? hydrated.planning_granularity ?? 'lld_allocated';
  const isCapacitySizing = effectiveGranularity === 'capacity_sizing';
  const planningStageLabel: 'Planned-Capacity' | 'Planned-Allocated' = isCapacitySizing
    ? 'Planned-Capacity'
    : 'Planned-Allocated';

  const summary: NautobotSyncSummary = {
    reachable: false,
    baseUrl,
    ...(scope ? { projectScope: scope } : {}),
    planningGranularity: effectiveGranularity,
    planningStageLabel,
    deferredIpAllocationsCount: 0,
    tenantsSynced: 0,
    circuitsSynced: 0,
    prefixesSynced: 0,
    vlansSynced: 0,
    devicesSynced: 0,
    locationsSynced: 0,
    racksSynced: 0,
    networkDevicesSynced: 0,
    cablesSynced: 0,
    asnsSynced: 0,
    vpnTunnelsSynced: 0,
    tagsSynced: 0,
    vrfsSynced: 0,
    interfacesSynced: 0,
    ipAddressesSynced: 0,
    urls: {
      circuits: `${baseUrl}/circuits/circuits/`,
      tenants: `${baseUrl}/tenancy/tenants/`,
      devices: `${baseUrl}/dcim/devices/`,
      locations: `${baseUrl}/dcim/locations/`,
      prefixes: `${baseUrl}/ipam/prefixes/`,
      vpnTunnels: `${baseUrl}/vpn/vpn-tunnels/`,
      vrfs: `${baseUrl}/ipam/vrfs/`,
      ipAddresses: `${baseUrl}/ipam/ip-addresses/`
    },
    errors: [],
    ...(clientOpts.dryRun ? { dryRun: true } : {})
  };

  try {
    await nbFetch('/api/status/', {}, clientOpts);
    summary.reachable = true;
  } catch (err: any) {
    summary.errors.push(`Nautobot injoignable (${baseUrl}) : ${err?.message || String(err)}`);
    return summary;
  }

  // Extraction des clauses satisfaites pour les Custom Fields et Tags Nautobot (Issue #262)
  const satisfiedClauses = (Array.isArray(hydrated.satisfied_clauses) && hydrated.satisfied_clauses.length > 0)
    ? hydrated.satisfied_clauses
    : (typeof hydrated.sylva_workload_cluster_values?.metadata === 'object' &&
       (hydrated.sylva_workload_cluster_values.metadata as any)?.annotations?.['archinex.io/satisfied-clauses'])
      ? String((hydrated.sylva_workload_cluster_values.metadata as any).annotations['archinex.io/satisfied-clauses'])
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const satisfiedClausesStr = satisfiedClauses.join(', ');

  // Marquage de traçabilité : les clauses satisfaites de l'inventaire complètent le contexte fourni (#376).
  clientOpts = {
    ...clientOpts,
    trace: { ...clientOpts.trace, clauseRefs: clientOpts.trace?.clauseRefs ?? satisfiedClauses }
  };
  const ensuredFields = await ensureTraceCustomFields(clientOpts);
  summary.errors.push(...ensuredFields.errors);
  const ensuredRealizationFields = await ensureRealizationCustomFields(clientOpts);
  summary.errors.push(...ensuredRealizationFields.errors);
  const clauseTags: Array<{ name: string }> = [];
  for (const c of satisfiedClauses) {
    const tagName = c.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
    if (!tagName) continue;
    try {
      await getOrCreateByQuery(
        '/api/extras/tags/',
        `name=${encodeURIComponent(tagName)}`,
        {
          name: tagName,
          color: '607d8b',
          content_types: ['dcim.device', 'circuits.circuit'],
          description: `Clause satisfaite Archinex (${c})`
        },
        false,
        clientOpts
      );
      clauseTags.push({ name: tagName });
    } catch (e: any) {
      summary.errors.push(`Tag clause ${tagName}: ${e.message}`);
    }
  }

  try {
    // 0. Récupérer les référentiels de base Nautobot (Status Active/Planned, Location pop-valmondois, Namespace Global)
    const statusesRes = await nbFetch('/api/extras/statuses/?limit=50', {}, clientOpts);
    const statusPlannedObj = statusesRes.results?.find((s: any) => s.name === 'Planned');
    const statusPlanned = statusPlannedObj?.id || 'Planned';
    const supportsVrfStatus =
      Array.isArray(statusPlannedObj?.content_types) &&
      statusPlannedObj.content_types.some(
        (ct: unknown) => String(ct).toLowerCase() === 'ipam.vrf'
      );
    const statusActive =
      statusesRes.results?.find((s: any) => s.name === 'Active')?.id || 'Active';

    // S'assurer que le statut "Planned" autorise également ipam.vlan, ipam.prefix, ipam.ipaddress et vpn.vpntunnel dans Nautobot 3.x
    if (statusPlannedObj?.id) {
      const existingStatusTypes: string[] = Array.isArray(statusPlannedObj.content_types)
        ? statusPlannedObj.content_types
        : [];
      const requiredStatusTypes = [
        'dcim.location',
        'dcim.rack',
        'dcim.cable',
        'dcim.device',
        'dcim.interface',
        'circuits.circuit',
        'ipam.vlan',
        'ipam.prefix',
        'ipam.ipaddress',
        'vpn.vpntunnel'
      ];
      const mergedStatusTypes = Array.from(new Set([...existingStatusTypes, ...requiredStatusTypes]));
      if (mergedStatusTypes.length > existingStatusTypes.length) {
        try {
          await nbFetch(
            `/api/extras/statuses/${statusPlannedObj.id}/`,
            {
              method: 'PATCH',
              body: JSON.stringify({ content_types: mergedStatusTypes })
            },
            clientOpts
          );
        } catch {
          // Ignorer si le serveur mock ou l'instance Nautobot ne supporte pas le PATCH de status
        }
      }
    }

    const locationsRes = await nbFetch('/api/dcim/locations/?limit=10', {}, clientOpts);
    const defaultLocation = locationsRes.results?.[0];
    let defaultLocationId: string | undefined = defaultLocation?.id ? String(defaultLocation.id) : undefined;

    // S'assurer que le LocationType "Site" autorise bien l'attachement des Devices, Terminaisons de Circuits, VLANs et Préfixes
    if (defaultLocation?.location_type?.id) {
      try {
        // Idempotent (#376) : on n'écrit que si un type de contenu manque, et on FUSIONNE avec l'existant
        // (un PATCH avec une liste fixe remplacerait, donc supprimerait, les types déjà autorisés).
        const required = ['dcim.device', 'circuits.circuittermination', 'ipam.vlan', 'ipam.prefix', 'dcim.rack'];
        const ltPath = `/api/dcim/location-types/${defaultLocation.location_type.id}/`;
        const currentLt = await nbFetch(ltPath, {}, clientOpts);
        const existingTypes: string[] = Array.isArray(currentLt?.content_types)
          ? currentLt.content_types.map((t: any) => (typeof t === 'string' ? t : t?.label ?? t?.model ?? '')).filter(Boolean)
          : [];
        const merged = Array.from(new Set([...existingTypes, ...required]));
        if (merged.length > existingTypes.length) {
          await nbFetch(ltPath, { method: 'PATCH', body: JSON.stringify({ content_types: merged }) }, clientOpts);
        }
      } catch {
        // Ignorer si déjà configuré ou non supporté par l'instance
      }
    }

    let defaultNamespaceId: string | undefined;
    if (scope) {
      const nsName = `archinex-${scope}`;
      try {
        const nsObj = await getOrCreateByQuery(
          '/api/ipam/namespaces/',
          `name=${encodeURIComponent(nsName)}`,
          {
            name: nsName,
            description: `Namespace IPAM isolé pour le projet ${scope}`
          },
          true,
          clientOpts
        );
        if (nsObj?.id) defaultNamespaceId = String(nsObj.id);
      } catch (e: any) {
        summary.errors.push(`Namespace ${nsName}: ${e.message}`);
      }
    }
    if (!defaultNamespaceId) {
      const namespacesRes = await nbFetch('/api/ipam/namespaces/?limit=10', {}, clientOpts);
      defaultNamespaceId = namespacesRes.results?.[0]?.id;
    }

    let projectVlanGroupId: string | undefined;
    if (scope) {
      const vgName = `vg-${scope}`;
      const vgBasePayload: Record<string, unknown> = {
        name: vgName,
        description: `VLAN Group isolé pour le projet ${scope}`
      };
      try {
        const vgObj = await getOrCreateByQuery(
          '/api/ipam/vlan-groups/',
          `name=${encodeURIComponent(vgName)}`,
          defaultLocationId ? { ...vgBasePayload, location: defaultLocationId } : vgBasePayload,
          true,
          clientOpts
        );
        if (vgObj?.id) projectVlanGroupId = String(vgObj.id);
      } catch {
        // Nautobot 3.x : LocationType("Site") peut refuser ipam.vlangroup (HTTP 400).
        // Dans ce cas, on retente sans `location` pour garantir l'isolation VLAN du projet.
        if (defaultLocationId) {
          try {
            const vgObj = await getOrCreateByQuery(
              '/api/ipam/vlan-groups/',
              `name=${encodeURIComponent(vgName)}`,
              vgBasePayload,
              true,
              clientOpts
            );
            if (vgObj?.id) projectVlanGroupId = String(vgObj.id);
          } catch {
            // Optionnel selon la version/mock Nautobot
          }
        }
      }
    }

    let projectTag: { name: string } | null = null;
    if (scope) {
      const pTagName = projectTagName(scope);
      try {
        await getOrCreateByQuery(
          '/api/extras/tags/',
          `name=${encodeURIComponent(pTagName)}`,
          {
            name: pTagName,
            color: '3f51b5',
            content_types: [
              'dcim.location',
              'dcim.rack',
              'dcim.cable',
              'dcim.device',
              'ipam.prefix',
              'ipam.vrf',
              'ipam.vlan',
              'ipam.ipaddress',
              'circuits.circuit',
              'tenancy.tenant',
              'vpn.vpntunnel'
            ],
            description: `Isolation logique Archinex pour le projet ${scope}`
          },
          true,
          clientOpts
        );
        projectTag = { name: pTagName };
        summary.tagsSynced++;
      } catch (e: any) {
        summary.errors.push(`Tag ${pTagName}: ${e.message}`);
      }
    }

    const withProjectTags = (tags: Array<{ name: string }> = []): Array<{ name: string }> =>
      projectTag ? [...tags, projectTag] : tags;

    // 0bis. Synchronisation idempotente des Datacenters planifiés (dcim.location)
    const locationIdByDc = new Map<string, string>();
    const dcCandidates = new Set<string>();
    for (const dc of Object.keys((hydrated as any).resolved_components_by_dc || {})) {
      if (dc.trim()) dcCandidates.add(dc.trim());
    }
    for (const dev of hydrated.nautobot_planned_devices || []) {
      const dcRef = String((dev as any).datacenter || (dev as any).site || '').trim();
      if (dcRef) dcCandidates.add(dcRef);
    }
    for (const rack of hydrated.planned_racks || []) {
      if (rack.datacenter?.trim()) dcCandidates.add(rack.datacenter.trim());
    }

    if (dcCandidates.size > 0) {
      let siteLocationTypeId: string | undefined = defaultLocation?.location_type?.id
        ? String(defaultLocation.location_type.id)
        : undefined;
      if (!siteLocationTypeId) {
        try {
          const ltObj = await getOrCreateByQuery(
            '/api/dcim/location-types/',
            `name=${encodeURIComponent('Site')}`,
            {
              name: 'Site',
              content_types: [
                'dcim.device',
                'circuits.circuittermination',
                'ipam.vlan',
                'ipam.prefix',
                'dcim.rack'
              ],
              description: 'Datacenter / Site Archinex'
            },
            true,
            clientOpts
          );
          siteLocationTypeId = ltObj?.id ? String(ltObj.id) : undefined;
        } catch (e: any) {
          summary.errors.push(`LocationType Site: ${e.message}`);
        }
      }

      for (const dcName of dcCandidates) {
        try {
          const scopedLocName = scopedNautobotName(dcName, scope, 100);
          const locPayload: Record<string, unknown> = {
            name: scopedLocName,
            status: statusPlanned,
            description: `Datacenter planifié Archinex (${dcName})`
          };
          if (siteLocationTypeId) locPayload.location_type = siteLocationTypeId;
          const locTags = withProjectTags([]);
          if (locTags.length > 0) locPayload.tags = locTags;

          const locObj = await getOrCreateByQuery(
            '/api/dcim/locations/',
            `name=${encodeURIComponent(scopedLocName)}`,
            locPayload,
            false,
            clientOpts
          );
          if (locObj?.id) {
            const locId = String(locObj.id);
            locationIdByDc.set(dcName, locId);
            locationIdByDc.set(scopedLocName, locId);
            summary.locationsSynced = (summary.locationsSynced ?? 0) + 1;
            if (!defaultLocationId) {
              defaultLocationId = locId;
            }
          }
        } catch (e: any) {
          summary.errors.push(`Location ${dcName}: ${e.message}`);
        }
      }
    }

    const rackIdMap = new Map<string, string>();
    await syncPlannedRacksToNautobot({
      hydrated,
      clientOpts,
      summary,
      scope,
      statusPlanned,
      defaultLocationId,
      locationIdByDc,
      rackIdMap,
      withProjectTags
    });

    const rg = hydrated.reconciliation_graph;
    const tenantIdMap = new Map<string, string>();

    // 1. Synchronisation des Organisations Partenaires (tenancy.Tenant)
    for (const org of rg?.partner_organizations || []) {
      try {
        const orgSlug = String(org.id);
        const scopedTenantName = scopedNautobotName(orgSlug, scope, 100);
        const tenantPayload: Record<string, unknown> = {
          name: scopedTenantName,
          description: `${org.name} — Démarcation : ${org.demarcation_point || 'non renseigné'}`,
          comments: `Modèle TM Forum SID : ${org.tmf_sid_class || 'PartyRole'}\nContact NOC : ${org.noc_contact || 'N/A'}`
        };
        if (projectTag) tenantPayload.tags = [projectTag];

        const tenantObj = await getOrCreateByQuery(
          '/api/tenancy/tenants/',
          `name=${encodeURIComponent(scopedTenantName)}`,
          tenantPayload,
          true,
          clientOpts
        );
        if (tenantObj?.id) {
          tenantIdMap.set(orgSlug, tenantObj.id);
          summary.tenantsSynced++;
        }
      } catch (e: any) {
        summary.errors.push(`Tenant ${org.id}: ${e.message}`);
      }
    }

    const pivotTenantUuid = rg?.pivot_tenant_id ? tenantIdMap.get(rg.pivot_tenant_id) || null : null;

    // 1bis. Tags `zone-<nom>` (/api/extras/tags/), Plateformes (/api/dcim/platforms/) et VRFs (/api/ipam/vrfs/)
    //       pour alimenter le tirage en lecture seule d'IP Flow Manager (`nautobot_adapter.py`).
    const zoneTagCache = new Map<string, { name: string; id?: string }>();
    const ensureZoneTag = async (zoneId: string): Promise<{ name: string; id?: string } | null> => {
      const tagName = toZoneTagName(zoneId);
      if (zoneTagCache.has(tagName)) return zoneTagCache.get(tagName)!;
      try {
        const tagObj = await getOrCreateByQuery(
          '/api/extras/tags/',
          `name=${encodeURIComponent(tagName)}`,
          {
            name: tagName,
            color: '009688',
            content_types: ['dcim.device', 'ipam.prefix', 'ipam.vrf', 'circuits.circuit'],
            description: `Zone de sécurité Archinex (${zoneId})`
          },
          true,
          clientOpts
        );
        const entry = tagObj?.id ? { id: String(tagObj.id), name: tagName } : { name: tagName };
        zoneTagCache.set(tagName, entry);
        summary.tagsSynced++;
        return entry;
      } catch (e: any) {
        summary.errors.push(`Tag ${tagName}: ${e.message}`);
        return null;
      }
    };

    const platformCache = new Map<string, string>();
    const ensurePlatform = async (name: string, description: string): Promise<string | null> => {
      if (platformCache.has(name)) return platformCache.get(name)!;
      try {
        const platObj = await getOrCreateByQuery(
          '/api/dcim/platforms/',
          `name=${encodeURIComponent(name)}`,
          { name, description },
          true,
          clientOpts
        );
        if (platObj?.id) {
          platformCache.set(name, String(platObj.id));
          return String(platObj.id);
        }
      } catch (e: any) {
        summary.errors.push(`Platform ${name}: ${e.message}`);
      }
      return null;
    };

    const vrfIdMap = new Map<string, string>();
    const syncedPrefixes = new Set<string>();
    const securityZones = Array.isArray(hydrated.security_zones) ? hydrated.security_zones : [];
    for (let zIdx = 0; zIdx < securityZones.length; zIdx++) {
      const zone = securityZones[zIdx];
      const zoneId = String(zone.zone_id || `zone-${zIdx + 1}`);
      const zTag = await ensureZoneTag(zoneId);
      const zoneSlug = zoneId.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      const vrfName = scopedNautobotName(`vrf-${zoneSlug}`, scope, 100);
      try {
        const vrfPayload: Record<string, unknown> = {
          name: vrfName,
          rd: deterministicVrfRd(65001, vrfName),
          description: `VRF Zone ${zoneId} | Isolation : ${zone.isolation_level || 'strict'} | Bastion : ${zone.bastion_required ? 'requis' : 'direct'}`
        };
        if (defaultNamespaceId) vrfPayload.namespace = defaultNamespaceId;
        if (pivotTenantUuid) vrfPayload.tenant = pivotTenantUuid;
        const vrfTags = withProjectTags(zTag ? [{ name: zTag.name }] : []);
        if (vrfTags.length > 0) vrfPayload.tags = vrfTags;

        const vrfQuery =
          scope && defaultNamespaceId
            ? `name=${encodeURIComponent(vrfName)}&namespace=${encodeURIComponent(defaultNamespaceId)}`
            : `name=${encodeURIComponent(vrfName)}`;
        const vrfObj = await getOrCreateByQuery(
          '/api/ipam/vrfs/',
          vrfQuery,
          vrfPayload,
          true,
          clientOpts
        );
        if (vrfObj?.id) {
          vrfIdMap.set(zoneSlug, String(vrfObj.id));
          summary.vrfsSynced++;
        }
      } catch (e: any) {
        summary.errors.push(`VRF ${vrfName}: ${e.message}`);
      }
    }

    const oobVrfIdMap = new Map<string, string>();
    for (const spec of planOobVrfEntries(hydrated)) {
      const { vrfName, payload } = buildOobVrfPayload(spec, {
        scope,
        defaultNamespaceId,
        pivotTenantUuid,
        tags: withProjectTags([]),
        statusPlanned,
        supportsVrfStatus
      });
      try {
        const vrfQuery =
          scope && defaultNamespaceId
            ? `name=${encodeURIComponent(vrfName)}&namespace=${encodeURIComponent(defaultNamespaceId)}`
            : `name=${encodeURIComponent(vrfName)}`;
        const vrfObj = await getOrCreateByQuery(
          '/api/ipam/vrfs/',
          vrfQuery,
          payload,
          true,
          clientOpts
        );
        if (vrfObj?.id) {
          oobVrfIdMap.set(spec.logicalName, String(vrfObj.id));
          summary.vrfsSynced++;
        }
      } catch (e: any) {
        summary.errors.push(`OOB VRF ${vrfName}: ${e.message}`);
      }
    }

    // 2. Synchronisation du Provider, CircuitType, Circuit & CircuitTerminations A/Z (objets déclarés par le graphe)
    if (rg?.ip_underlay_links && rg.ip_underlay_links.length > 0) {
      try {
        // Fournisseur et contact NOC dérivés de l'organisation pivot déclarée par le graphe (aucune constante).
        const pivotOrg = (rg.partner_organizations || []).find((o) => String(o.id) === rg.pivot_tenant_id);
        const providerName = `provider-${rg.pivot_tenant_id || 'interco'}`;
        const provider = await getOrCreateByQuery(
          '/api/circuits/providers/',
          `name=${encodeURIComponent(providerName)}`,
          {
            name: providerName,
            ...(pivotOrg?.noc_contact ? { noc_contact: String(pivotOrg.noc_contact) } : {}),
            comments: `Fournisseur des liaisons d'interconnexion du graphe de réconciliation${
              pivotOrg?.name ? ` (organisation partenaire « ${String(pivotOrg.name)} »)` : ''
            }.`
          },
          true,
          clientOpts
        );

        const circuitType = await getOrCreateByQuery(
          '/api/circuits/circuit-types/',
          `name=${encodeURIComponent('Interco-WAN')}`,
          {
            name: 'Interco-WAN',
            description: "Liaison d'interconnexion portant un tunnel chiffré et un flux médiatisé"
          },
          true,
          clientOpts
        );

        const tunnelInfo = rg.ipsec_tunnels?.[0];
        const flowInfo = rg.service_mediation_flows?.[0];
        const slaInfo = rg.sla_and_monitoring_contracts?.[0];
        const probeInfo = rg.sla_and_monitoring_contracts?.[1];

        for (const link of rg.ip_underlay_links) {
          const logicalCid = String(link.id);
          const cid = scopedNautobotName(logicalCid, scope, 100);
          const circuitPayload: Record<string, unknown> = {
            cid,
            provider: provider.id,
            circuit_type: circuitType.id,
            status: statusPlanned,
            commit_rate: 1000000,
            description: `Underlay ${link.subnet} (VLAN ${link.vlan_id}) | Tunnel ${tunnelInfo?.id || 'n/a'} (${tunnelInfo?.cipher_suite || 'n/a'}) | Flux ${flowInfo?.id || 'n/a'}`,
            comments: [
              `### Réconciliation multi-domaine Archinex`,
              `- **Pivot Tenant** : \`${link.tenant_ref}\``,
              `- **Extrémité A (nœud externe)** : \`${link.endpoint_a}\``,
              `- **Extrémité Z (nœud interne)** : \`${link.endpoint_z}\``,
              `- **Tunnel IPsec ESP** : \`${tunnelInfo?.id}\` (${tunnelInfo?.protocol} · ${tunnelInfo?.cipher_suite} · ${tunnelInfo?.pfs_dh_group})`,
              `- **Flux médiatisé** : \`${flowInfo?.id}\` (Hops obligatoires : ${(flowInfo?.mandatory_mediation_hops as string[] || []).join(' → ')})`,
              `- **Contrat SLA associé** : \`${slaInfo?.id || 'N/A'}\` (${slaInfo?.requirement_ref || 'n/a'})`,
              `- **Sonde NOC associée** : \`${probeInfo?.id || 'N/A'}\` (${probeInfo?.requirement_ref || 'n/a'})`
            ].join('\n')
          };
          if (pivotTenantUuid) {
            circuitPayload.tenant = pivotTenantUuid;
          }
          if (satisfiedClauses.length > 0) {
            circuitPayload.custom_fields = { satisfied_clauses: satisfiedClausesStr };
          }
          const circuitTags = withProjectTags(satisfiedClauses.length > 0 ? clauseTags : []);
          if (circuitTags.length > 0) {
            circuitPayload.tags = circuitTags;
          }

          const circuitObj = await getOrCreateByQuery(
            '/api/circuits/circuits/',
            `cid=${encodeURIComponent(cid)}`,
            circuitPayload,
            true,
            clientOpts
          );

          if (circuitObj?.id) {
            summary.circuitsSynced++;
            if (defaultLocationId) {
              // Terminaison Z (extrémité interne du lien)
              await getOrCreateByQuery(
                '/api/circuits/circuit-terminations/',
                `circuit=${circuitObj.id}&term_side=Z`,
                {
                  circuit: circuitObj.id,
                  term_side: 'Z',
                  location: defaultLocationId,
                  port_speed: 10000000,
                  description: `Terminaison Z : ${link.endpoint_z}`
                },
                true,
                clientOpts
              );
              // Terminaison A (extrémité externe du lien)
              await getOrCreateByQuery(
                '/api/circuits/circuit-terminations/',
                `circuit=${circuitObj.id}&term_side=A`,
                {
                  circuit: circuitObj.id,
                  term_side: 'A',
                  location: defaultLocationId,
                  port_speed: 10000000,
                  description: `Terminaison A : ${link.endpoint_a}`
                },
                true,
                clientOpts
              );
            }
          }

          // 3. Synchronisation du VLAN et du préfixe IP du lien dans IPAM
          let vlanUuid: string | null = null;
          if (link.vlan_id) {
            try {
              const vlanName = scopedNautobotName(`vlan-${link.vlan_id}-${String(link.id)}`, scope, 64);
              const vlanPayload: Record<string, unknown> = {
                vid: Number(link.vlan_id),
                name: vlanName,
                status: statusPlanned,
                description: `VLAN d'interconnexion Underlay ${cid} (${link.endpoint_a} <-> ${link.endpoint_z})`
              };
              if (pivotTenantUuid) vlanPayload.tenant = pivotTenantUuid;
              if (projectVlanGroupId) {
                vlanPayload.vlan_group = projectVlanGroupId;
              } else if (defaultLocationId) {
                vlanPayload.location = defaultLocationId;
              }
              if (projectTag) vlanPayload.tags = [projectTag];

              const vlanQuery = projectVlanGroupId
                ? `vid=${link.vlan_id}&vlan_group=${encodeURIComponent(projectVlanGroupId)}`
                : scope
                  ? `vid=${link.vlan_id}&name=${encodeURIComponent(vlanName)}`
                  : `vid=${link.vlan_id}`;
              const vlanObj = await getOrCreateByQuery(
                '/api/ipam/vlans/',
                vlanQuery,
                vlanPayload,
                true,
                clientOpts
              );
              if (vlanObj?.id) {
                vlanUuid = vlanObj.id;
                summary.vlansSynced++;
              }
            } catch (e: any) {
              summary.errors.push(`VLAN ${link.vlan_id}: ${e.message}`);
            }
          }

          if (link.subnet) {
            try {
              const prefixPayload: Record<string, unknown> = {
                prefix: String(link.subnet),
                status: statusPlanned,
                description: `Interco Underlay ${cid} | Tunnel ${tunnelInfo?.id || 'IPsec-ESP'} (${link.endpoint_a} <-> ${link.endpoint_z})`
              };
              if (defaultNamespaceId) prefixPayload.namespace = defaultNamespaceId;
              if (pivotTenantUuid) prefixPayload.tenant = pivotTenantUuid;
              if (vlanUuid) prefixPayload.vlan = vlanUuid;
              if (projectTag) prefixPayload.tags = [projectTag];

              const pfxQuery =
                scope && defaultNamespaceId
                  ? `prefix=${encodeURIComponent(String(link.subnet))}&namespace=${encodeURIComponent(defaultNamespaceId)}`
                  : `prefix=${encodeURIComponent(String(link.subnet))}`;
              const pfxObj = await getOrCreateByQuery(
                '/api/ipam/prefixes/',
                pfxQuery,
                prefixPayload,
                true,
                clientOpts
              );
              if (pfxObj?.id) {
                syncedPrefixes.add(String(link.subnet));
                summary.prefixesSynced++;
              }
            } catch (e: any) {
              summary.errors.push(`Prefix ${link.subnet}: ${e.message}`);
            }
          }
        }
      } catch (e: any) {
        summary.errors.push(`Circuit sync: ${e.message}`);
      }
    }

    // 4. Synchronisation des Équipements DCIM :
    //    - Serveurs Bare-Metal Sylva (Pools sylva-cnf-sriov-dpdk & sylva-standard-nis2)
    //    - Nœuds Externes Fictifs 3GPP NRM (ext-mme-lot3-01, ext-ran-cell-mobile-01)
    //    - Nœuds Internes de Médiation & Cœur Lot 1 (secgw-lot1-01, dea-lot1-01, hss-lot1-01)
    const deviceIdMap = new Map<string, string>();
    const interfaceIdMap = new Map<string, string>();
    if (defaultLocationId) {
      const mfrDell = await getOrCreateByQuery(
        '/api/dcim/manufacturers/',
        'name=Dell',
        {
          name: 'Dell',
          description: 'Dell Technologies'
        },
        true,
        clientOpts
      );
      const mfrHpe = await getOrCreateByQuery(
        '/api/dcim/manufacturers/',
        'name=HPE',
        {
          name: 'HPE',
          description: 'Hewlett Packard Enterprise'
        },
        true,
        clientOpts
      );
      const mfr3gpp = await getOrCreateByQuery(
        '/api/dcim/manufacturers/',
        `name=${encodeURIComponent('3GPP-Telco-NRM')}`,
        {
          name: '3GPP-Telco-NRM',
          description: '3GPP TS 28.620 / 28.541 Network Resource Model Functions'
        },
        true,
        clientOpts
      );

      const dtR750 = await getOrCreateByQuery(
        '/api/dcim/device-types/',
        `model=${encodeURIComponent('PowerEdge R750')}`,
        {
          manufacturer: mfrDell.id,
          model: 'PowerEdge R750',
          part_number: 'R750-TELCO-SRIOV-DPDK'
        },
        true,
        clientOpts
      );
      const dtDl380 = await getOrCreateByQuery(
        '/api/dcim/device-types/',
        `model=${encodeURIComponent('ProLiant DL380')}`,
        {
          manufacturer: mfrHpe.id,
          model: 'ProLiant DL380',
          part_number: 'DL380-SYLVA-NIS2'
        },
        true,
        clientOpts
      );
      const dt3gppShadow = await getOrCreateByQuery(
        '/api/dcim/device-types/',
        `model=${encodeURIComponent('ExternalFunction-3GPP-Shadow')}`,
        {
          manufacturer: mfr3gpp.id,
          model: 'ExternalFunction-3GPP-Shadow',
          part_number: '3GPP-TS28620-EXT'
        },
        true,
        clientOpts
      );
      const dtMediationCnf = await getOrCreateByQuery(
        '/api/dcim/device-types/',
        `model=${encodeURIComponent('Sylva-CNF-Appliance')}`,
        {
          manufacturer: mfr3gpp.id,
          model: 'Sylva-CNF-Appliance',
          part_number: 'SYLVA-CNF-L1'
        },
        true,
        clientOpts
      );

      const roleWorker = await getOrCreateByQuery(
        '/api/extras/roles/',
        `name=${encodeURIComponent('telco-baremetal-worker')}`,
        {
          name: 'telco-baremetal-worker',
          color: '2196f3',
          content_types: ['dcim.device'],
          description: 'Nœud Bare-Metal Sylva (CAPM3 / RKE2)'
        },
        true,
        clientOpts
      );
      const roleShadow = await getOrCreateByQuery(
        '/api/extras/roles/',
        `name=${encodeURIComponent('external-3gpp-shadow')}`,
        {
          name: 'external-3gpp-shadow',
          color: 'ff9800',
          content_types: ['dcim.device'],
          description: 'Équipement Tiers Externe (Shadow Object 3GPP TS 28.620 ExternalFunction)'
        },
        true,
        clientOpts
      );
      const roleMediation = await getOrCreateByQuery(
        '/api/extras/roles/',
        `name=${encodeURIComponent('mediation-core-cnf')}`,
        {
          name: 'mediation-core-cnf',
          color: '4caf50',
          content_types: ['dcim.device'],
          description: 'Fonction réseau interne du graphe de réconciliation (passerelle, médiation, cœur)'
        },
        true,
        clientOpts
      );

      const platSylva = await ensurePlatform('sylva-capm3-rke2', 'Plateforme Bare-Metal Sylva (CAPM3 / RKE2)');
      const platShadow = await ensurePlatform('3gpp-external-nrm', 'Équipement Tiers Externe 3GPP TS 28.620');
      const platMediation = await ensurePlatform('sylva-cnf-mediation', 'Fonction Réseau CNF Médiation & Cœur');

      const syncDeviceInterfacesAndIps = async (
        deviceId: string,
        deviceName: string,
        ifaces: Array<{ name: string; type: string; ip?: string; vrf?: string }>,
        zoneHints: string[],
        profileLabel: string,
        logicalDeviceName?: string
      ): Promise<void> => {
        let primaryIp4Id: string | null = null;
        const matchedZoneSlug = zoneHints[0]?.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
        const zoneVrfId = matchedZoneSlug ? vrfIdMap.get(matchedZoneSlug) : undefined;

        for (const iface of ifaces) {
          try {
            const ifaceName = String(iface.name);
            const ifaceType = String(iface.type || 'data');
            const isMgmt = ifaceType.toLowerCase() === 'management' || ifaceType.toLowerCase() === 'oob';
            const ifaceVrfId = resolvePlannedInterfaceVrfId(iface, oobVrfIdMap, zoneVrfId);
            const ifacePayload: Record<string, unknown> = {
              device: deviceId,
              name: ifaceName,
              type: mapNautobotInterfaceType(ifaceType),
              mgmt_only: isMgmt,
              enabled: true,
              status: statusPlanned,
              description: isCapacitySizing
                ? `Interface ${ifaceType} (${profileLabel}) [Planned-Capacity : IP différée au LLD]`
                : `Interface ${ifaceType} (${profileLabel})`
            };
            if (ifaceVrfId) {
              try {
                await getOrCreateByQuery(
                  '/api/ipam/vrf-device-assignments/',
                  `vrf=${encodeURIComponent(ifaceVrfId)}&device=${encodeURIComponent(deviceId)}`,
                  { vrf: ifaceVrfId, device: deviceId },
                  false,
                  clientOpts
                );
              } catch {
                // Meilleur effort : certains mocks ou versions Nautobot n'exposent pas vrf-device-assignments
              }
              ifacePayload.vrf = ifaceVrfId;
            }

            const ifaceObj = await getOrCreateByQuery(
              '/api/dcim/interfaces/',
              `device_id=${deviceId}&name=${encodeURIComponent(ifaceName)}`,
              ifacePayload,
              true,
              clientOpts
            );
            if (ifaceObj?.id) {
              summary.interfacesSynced++;
              interfaceIdMap.set(`${deviceName}::${ifaceName}`, String(ifaceObj.id));
              if (logicalDeviceName) {
                interfaceIdMap.set(`${logicalDeviceName}::${ifaceName}`, String(ifaceObj.id));
              }
            }

            if (iface.ip && isCapacitySizing) {
              summary.deferredIpAllocationsCount = (summary.deferredIpAllocationsCount ?? 0) + 1;
            } else if (iface.ip) {
              const rawIp = String(iface.ip).trim();
              const ipCidr = rawIp.includes('/') ? rawIp : `${rawIp}/24`;
              const netPrefix = cidrToNetworkPrefix(ipCidr);
              if (netPrefix && !syncedPrefixes.has(netPrefix)) {
                const pfxPayload: Record<string, unknown> = {
                  prefix: netPrefix,
                  status: statusPlanned,
                  description: `Préfixe ${ifaceType} (${deviceName}:${ifaceName})`
                };
                if (defaultNamespaceId) pfxPayload.namespace = defaultNamespaceId;
                if (pivotTenantUuid) pfxPayload.tenant = pivotTenantUuid;
                if (projectTag) pfxPayload.tags = [projectTag];

                const devPfxQuery =
                  scope && defaultNamespaceId
                    ? `prefix=${encodeURIComponent(netPrefix)}&namespace=${encodeURIComponent(defaultNamespaceId)}`
                    : `prefix=${encodeURIComponent(netPrefix)}`;
                const pfxObj = await getOrCreateByQuery(
                  '/api/ipam/prefixes/',
                  devPfxQuery,
                  pfxPayload,
                  true,
                  clientOpts
                );
                if (pfxObj?.id) {
                  syncedPrefixes.add(netPrefix);
                  summary.prefixesSynced++;
                  const targetPrefixVrfId = ifaceVrfId || (!isMgmt ? zoneVrfId : undefined);
                  if (targetPrefixVrfId) {
                    try {
                      await getOrCreateByQuery(
                        '/api/ipam/vrf-prefix-assignments/',
                        `vrf=${encodeURIComponent(targetPrefixVrfId)}&prefix=${encodeURIComponent(String(pfxObj.id))}`,
                        { vrf: targetPrefixVrfId, prefix: String(pfxObj.id) },
                        false,
                        clientOpts
                      );
                    } catch {
                      // Meilleur effort : certains mocks ou versions Nautobot n'exposent pas vrf-prefix-assignments
                    }
                  }
                }
              }

              const ipPayload: Record<string, unknown> = {
                address: ipCidr,
                status: statusPlanned,
                dns_name: `${deviceName}.${ifaceName}.local`.toLowerCase(),
                description: `Adresse ${ifaceType} sur ${deviceName}:${ifaceName}`
              };
              if (defaultNamespaceId) ipPayload.namespace = defaultNamespaceId;
              if (projectTag) ipPayload.tags = [projectTag];

              const ipQuery =
                scope && defaultNamespaceId
                  ? `address=${encodeURIComponent(ipCidr)}&namespace=${encodeURIComponent(defaultNamespaceId)}`
                  : `address=${encodeURIComponent(ipCidr)}`;
              const ipObj = await getOrCreateByQuery(
                '/api/ipam/ip-addresses/',
                ipQuery,
                ipPayload,
                true,
                clientOpts
              );
              if (ipObj?.id) {
                summary.ipAddressesSynced++;
                if (ifaceObj?.id) {
                  try {
                    await getOrCreateByQuery(
                      '/api/ipam/ip-address-to-interface/',
                      `ip_address=${ipObj.id}&interface=${ifaceObj.id}`,
                      { ip_address: ipObj.id, interface: ifaceObj.id },
                      false,
                      clientOpts
                    );
                  } catch {
                    // Ignorer si l'association IP ↔ Interface n'est pas supportée par l'instance cible
                  }
                }
                if (isMgmt && !primaryIp4Id) {
                  primaryIp4Id = String(ipObj.id);
                }
              }
            }
          } catch (e: any) {
            summary.errors.push(`Interface ${deviceName}:${iface.name}: ${e.message}`);
          }
        }

        if (primaryIp4Id) {
          try {
            // Idempotent (#376) : aucune écriture si l'IP primaire est déjà celle attendue.
            const currentDev = await nbFetch(`/api/dcim/devices/${deviceId}/`, {}, clientOpts).catch(() => null);
            const currentPrimary = currentDev?.primary_ip4?.id ?? currentDev?.primary_ip4;
            if (currentPrimary === undefined || String(currentPrimary ?? '') !== String(primaryIp4Id)) {
              await nbFetch(
                `/api/dcim/devices/${deviceId}/`,
                { method: 'PATCH', body: JSON.stringify({ primary_ip4: primaryIp4Id }) },
                clientOpts
              );
            }
          } catch {
            // Ignorer si primary_ip4 ne peut être posé sur cette version/mock
          }
        }
      };

      // 4a. Serveurs Bare-Metal Sylva
      for (const dev of hydrated.nautobot_planned_devices || []) {
        try {
          const isHpe = String(dev.device_type).toLowerCase().includes('dl380');
          const devZoneIds = Array.isArray(dev.security_zones) ? dev.security_zones.map(String) : [];
          const devZoneTags: Array<{ name: string }> = [];
          for (const zId of devZoneIds) {
            const zTag = await ensureZoneTag(zId);
            if (zTag) devZoneTags.push({ name: zTag.name });
          }

          const scopedDevName = scopedNautobotName(String(dev.name), scope, 64);
          const devDc = String((dev as any).datacenter || (dev as any).site || '').trim();
          const targetLocationId = (devDc && locationIdByDc.get(devDc)) || defaultLocationId;
          const devRack = String((dev as any).rack || '').trim();
          const targetRackId = devRack ? rackIdMap.get(devRack) : undefined;
          const devPayload: Record<string, unknown> = {
            name: scopedDevName,
            device_type: isHpe ? dtDl380.id : dtR750.id,
            role: roleWorker.id,
            location: targetLocationId,
            ...(targetRackId ? { rack: targetRackId } : {}),
            status: statusPlanned,
            comments: isCapacitySizing
              ? `Stade : Planned-Capacity (Dimensionnement RFP — IP/MAC différées au LLD) | Pool Sylva : ${dev.cluster_pool || 'sylva-default'} | Profil : ${dev.dataplane_profile || 'Standard'} | PDU : ${(dev.power_feeds as string[] || []).join(' + ')}`
              : `Pool Sylva : ${dev.cluster_pool || 'sylva-default'} | Profil : ${dev.dataplane_profile || 'Standard'} | OOB : ${dev.oob_ip} | PDU : ${(dev.power_feeds as string[] || []).join(' + ')}`
          };
          if (platSylva) devPayload.platform = platSylva;
          if (satisfiedClauses.length > 0) {
            devPayload.custom_fields = { satisfied_clauses: satisfiedClausesStr };
          }
          const combinedTags = withProjectTags([...clauseTags, ...devZoneTags]);
          if (combinedTags.length > 0) {
            devPayload.tags = combinedTags;
          }

          const devObj = await getOrCreateByQuery(
            '/api/dcim/devices/',
            `name=${encodeURIComponent(scopedDevName)}`,
            devPayload,
            true,
            clientOpts
          );
          if (devObj?.id) {
            deviceIdMap.set(String(dev.name), devObj.id);
            summary.devicesSynced++;

            const rawIfaces = Array.isArray(dev.interfaces)
              ? (dev.interfaces as Array<{ name: string; type: string; ip?: string; vrf?: string }>)
              : [];
            const ifacesToSync = [...rawIfaces];
            if (dev.oob_ip && !ifacesToSync.some((i) => i.type === 'management' || i.name === 'oob0')) {
              ifacesToSync.unshift({ name: 'oob0', type: 'management', ip: `${dev.oob_ip}/24` });
            }
            // Un équipement existant non marqué n'est jamais modifié : on ne lui rattache ni interface, ni IP (#376).
            if (!isSkippedUnmarked(devObj)) await syncDeviceInterfacesAndIps(
              String(devObj.id),
              scopedDevName,
              ifacesToSync,
              devZoneIds,
              String(dev.dataplane_profile || 'Sylva'),
              String(dev.name)
            );
          }
        } catch (e: any) {
          summary.errors.push(`Device ${dev.name}: ${e.message}`);
        }
      }

      const underlayEndpoints = new Set<string>();
      for (const link of rg?.ip_underlay_links || []) {
        if (link.endpoint_a) underlayEndpoints.add(String(link.endpoint_a));
        if (link.endpoint_z) underlayEndpoints.add(String(link.endpoint_z));
      }

      // 4b. Équipements externes (objets fantômes 3GPP NRM) déclarés par le graphe
      for (const ext of rg?.external_shadow_nodes || []) {
        try {
          const extTenantUuid = tenantIdMap.get(String(ext.tenant_ref)) || pivotTenantUuid;
          const extZoneTags: Array<{ name: string }> = [];
          if (ext.zone) {
            const zTag = await ensureZoneTag(String(ext.zone));
            if (zTag) extZoneTags.push({ name: zTag.name });
          }

          const scopedExtName = scopedNautobotName(String(ext.id), scope, 64);
          const payload: Record<string, unknown> = {
            name: scopedExtName,
            device_type: dt3gppShadow.id,
            role: roleShadow.id,
            location: defaultLocationId,
            status: statusPlanned,
            comments: `3GPP TS 28.620 ${ext.nrm_3gpp_class} (Shadow Object hors contrôle du projet) | Zone : ${ext.zone} | Tenant : ${ext.tenant_ref}`
          };
          if (platShadow) payload.platform = platShadow;
          if (extTenantUuid) payload.tenant = extTenantUuid;
          const allExtTags = withProjectTags(extZoneTags);
          if (allExtTags.length > 0) payload.tags = allExtTags;

          const extObj = await getOrCreateByQuery(
            '/api/dcim/devices/',
            `name=${encodeURIComponent(scopedExtName)}`,
            payload,
            true,
            clientOpts
          );
          if (extObj?.id) {
            deviceIdMap.set(String(ext.id), extObj.id);
            summary.devicesSynced++;
            if (underlayEndpoints.has(String(ext.id))) {
              // Un équipement existant non marqué n'est jamais modifié : on ne lui rattache ni interface, ni IP (#376).
              if (!isSkippedUnmarked(extObj)) await syncDeviceInterfacesAndIps(
                String(extObj.id),
                scopedExtName,
                [{ name: 'eth-interco', type: 'data' }],
                ext.zone ? [String(ext.zone)] : [],
                '3GPP External Interco'
              );
            }
          }
        } catch (e: any) {
          summary.errors.push(`Shadow node ${ext.id}: ${e.message}`);
        }
      }

      // 4c. Nœuds internes de médiation et de cœur déclarés par le graphe
      for (const node of rg?.internal_mediation_nodes || []) {
        try {
          const nodeZoneTags: Array<{ name: string }> = [];
          if (node.zone) {
            const zTag = await ensureZoneTag(String(node.zone));
            if (zTag) nodeZoneTags.push({ name: zTag.name });
          }

          const scopedNodeName = scopedNautobotName(String(node.id), scope, 64);
          const payload: Record<string, unknown> = {
            name: scopedNodeName,
            device_type: dtMediationCnf.id,
            role: roleMediation.id,
            location: defaultLocationId,
            status: statusPlanned,
            comments: `3GPP ${node.nrm_3gpp_class} — ${node.role} | Zone : ${node.zone}`
          };
          if (platMediation) payload.platform = platMediation;
          const nodeTenantUuid = node.tenant_ref ? tenantIdMap.get(String(node.tenant_ref)) || null : null;
          if (nodeTenantUuid) {
            payload.tenant = nodeTenantUuid;
          }
          const allNodeTags = withProjectTags(nodeZoneTags);
          if (allNodeTags.length > 0) payload.tags = allNodeTags;

          const nodeObj = await getOrCreateByQuery(
            '/api/dcim/devices/',
            `name=${encodeURIComponent(scopedNodeName)}`,
            payload,
            true,
            clientOpts
          );
          if (nodeObj?.id) {
            deviceIdMap.set(String(node.id), nodeObj.id);
            summary.devicesSynced++;
            if (underlayEndpoints.has(String(node.id))) {
              // Un équipement existant non marqué n'est jamais modifié : on ne lui rattache ni interface, ni IP (#376).
              if (!isSkippedUnmarked(nodeObj)) await syncDeviceInterfacesAndIps(
                String(nodeObj.id),
                scopedNodeName,
                [{ name: 'eth-interco', type: 'data' }],
                node.zone ? [String(node.zone)] : [],
                String(node.role || 'Mediation CNF')
              );
            }
          }
        } catch (e: any) {
          summary.errors.push(`Mediation node ${node.id}: ${e.message}`);
        }
      }

      // 4d. Équipements réseau actifs & sécurité planifiés, câblage physique & plan IPAM/BGP
      await syncPlannedNetworkCablesAndIpam({
        hydrated,
        clientOpts,
        summary,
        scope,
        statusPlanned,
        defaultNamespaceId,
        pivotTenantUuid,
        defaultLocationId,
        locationIdByDc,
        rackIdMap,
        deviceIdMap,
        interfaceIdMap,
        vrfIdMap,
        syncedPrefixes,
        clauseTags,
        withProjectTags,
        ensureZoneTag,
        ensurePlatform,
        syncDeviceInterfacesAndIps
      });
    }

    // 5. Module VPN Natif Nautobot 3.x (`nautobot.vpn`, #240, #454) :
    //    Instanciation idempotente de vpn.VPNPhase1Policy, vpn.VPNPhase2Policy, vpn.VPNProfile (+ assignments) et vpn.VPNTunnel
    if (rg?.ipsec_tunnels && rg.ipsec_tunnels.length > 0) {
      for (const tun of rg.ipsec_tunnels) {
        try {
          if (!tun.id) continue; // un tunnel sans identifiant ne peut être ni nommé ni réconcilié
          const logicalTunId = String(tun.id);
          const tunId = scopedNautobotName(logicalTunId, scope, 100);
          const vpnNames = vpnObjectLogicalNames(logicalTunId);
          const ikePropName = scopedNautobotName(vpnNames.ikeProposal, scope, 100);
          const ipsecPropName = scopedNautobotName(vpnNames.ipsecProposal, scope, 100);
          const vpnProfName = scopedNautobotName(vpnNames.profile, scope, 100);
          const cipherSuite = String(tun.cipher_suite || 'unspecified');
          const dhGroup = String(tun.pfs_dh_group || 'unspecified');
          const encChoices = normalizeVpnEncryptionChoices(cipherSuite);
          const dhChoices = normalizeVpnDhGroupChoices(dhGroup);

          // 5a. vpn.VPNPhase1Policy
          const phase1Payload: Record<string, unknown> = {
            name: ikePropName,
            ike_version: 'IKEv2',
            aggressive_mode: false,
            authentication_method: 'Certificate',
            integrity_algorithm: ['SHA384'],
            dh_group: dhChoices,
            lifetime_seconds: 28800,
            description: `IKEv2 Phase 1 Policy du tunnel ${logicalTunId} — ${cipherSuite} / ${dhGroup}`
          };
          if (encChoices.length > 0) {
            phase1Payload.encryption_algorithm = encChoices;
          }
          if (pivotTenantUuid) {
            phase1Payload.tenant = pivotTenantUuid;
          }
          const phase1Policy = await getOrCreateByQuery(
            '/api/vpn/vpn-phase-1-policies/',
            `name=${encodeURIComponent(ikePropName)}`,
            phase1Payload,
            true,
            clientOpts
          );

          // 5b. vpn.VPNPhase2Policy
          const phase2Payload: Record<string, unknown> = {
            name: ipsecPropName,
            integrity_algorithm: ['SHA384'],
            pfs_group: dhChoices,
            lifetime: 3600,
            description: `IPsec ESP Phase 2 Policy du tunnel ${logicalTunId} — ${cipherSuite}`
          };
          if (encChoices.length > 0) {
            phase2Payload.encryption_algorithm = encChoices;
          }
          if (pivotTenantUuid) {
            phase2Payload.tenant = pivotTenantUuid;
          }
          const phase2Policy = await getOrCreateByQuery(
            '/api/vpn/vpn-phase-2-policies/',
            `name=${encodeURIComponent(ipsecPropName)}`,
            phase2Payload,
            true,
            clientOpts
          );

          // 5c. vpn.VPNProfile + assignments Phase 1 / Phase 2
          const vpnProfilePayload: Record<string, unknown> = {
            name: vpnProfName,
            description: `Profil VPN du tunnel ${logicalTunId} (${cipherSuite}, PFS ${dhGroup})`,
            keepalive_enabled: true,
            keepalive_interval: Number(tun.dpd_timeout_sec || 10),
            keepalive_retries: 3
          };
          if (pivotTenantUuid) {
            vpnProfilePayload.tenant = pivotTenantUuid;
          }

          const vpnProfile = await getOrCreateByQuery(
            '/api/vpn/vpn-profiles/',
            `name=${encodeURIComponent(vpnProfName)}`,
            vpnProfilePayload,
            true,
            clientOpts
          );

          if (vpnProfile?.id && phase1Policy?.id) {
            await getOrCreateByQuery(
              '/api/vpn/vpn-profile-phase-1-policy-assignments/',
              `vpn_profile=${encodeURIComponent(String(vpnProfile.id))}&vpn_phase1_policy=${encodeURIComponent(String(phase1Policy.id))}`,
              {
                vpn_profile: vpnProfile.id,
                vpn_phase1_policy: phase1Policy.id,
                weight: 100
              },
              false,
              clientOpts
            );
          }

          if (vpnProfile?.id && phase2Policy?.id) {
            await getOrCreateByQuery(
              '/api/vpn/vpn-profile-phase-2-policy-assignments/',
              `vpn_profile=${encodeURIComponent(String(vpnProfile.id))}&vpn_phase2_policy=${encodeURIComponent(String(phase2Policy.id))}`,
              {
                vpn_profile: vpnProfile.id,
                vpn_phase2_policy: phase2Policy.id,
                weight: 100
              },
              false,
              clientOpts
            );
          }

          // 5d. vpn.VPNTunnel
          const tunnelPayload: Record<string, unknown> = {
            name: tunId,
            tunnel_id: tunId,
            status: statusPlanned,
            encapsulation: 'IPsec-Transport',
            description: `Tunnel IPsec ESP (${tun.termination_a} <-> ${tun.termination_z}) | Suite : ${cipherSuite} | Underlay : ${tun.underlay_link_ref}`
          };
          if (vpnProfile?.id) {
            tunnelPayload.vpn_profile = vpnProfile.id;
          }
          if (pivotTenantUuid) {
            tunnelPayload.tenant = pivotTenantUuid;
          }
          if (projectTag) {
            tunnelPayload.tags = [projectTag];
          }

          const vpnTunnelObj = await getOrCreateByQuery(
            '/api/vpn/vpn-tunnels/',
            `name=${encodeURIComponent(tunId)}`,
            tunnelPayload,
            true,
            clientOpts
          );

          if (vpnTunnelObj?.id) {
            summary.vpnTunnelsSynced++;
          }
        } catch (e: any) {
          summary.errors.push(`VPN Tunnel ${tun.id}: ${e.message}`);
        }
      }
    }
  } catch (e: any) {
    summary.errors.push(e.message);
  }

  summary.plan = planSink;
  summary.planSummary = summarizeSyncPlan(planSink);
  return summary;
}
