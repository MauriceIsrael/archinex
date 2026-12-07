import type { MultiAxisHydratedInventory } from './refinementCoverageTypes.js';
import {
  getOrCreateByQuery,
  isSkippedUnmarked,
  scopedNautobotName,
  type NautobotClientOptions,
  type NautobotSyncSummary
} from './nautobotClient.js';

export interface PlannedRacksSyncCtx {
  hydrated: MultiAxisHydratedInventory;
  clientOpts: NautobotClientOptions;
  summary: NautobotSyncSummary;
  scope?: string;
  statusPlanned: string;
  defaultLocationId?: string;
  locationIdByDc: Map<string, string>;
  rackIdMap: Map<string, string>;
  withProjectTags: (tags?: Array<{ name: string }>) => Array<{ name: string }>;
}

/**
 * Synchronise de façon idempotente les racks planifiés (`dcim.rack`, statut `Planned`).
 */
export async function syncPlannedRacksToNautobot(ctx: PlannedRacksSyncCtx): Promise<void> {
  const {
    hydrated,
    clientOpts,
    summary,
    scope,
    statusPlanned,
    defaultLocationId,
    locationIdByDc,
    rackIdMap,
    withProjectTags
  } = ctx;

  for (const rack of hydrated.planned_racks || []) {
    const targetLocationId = locationIdByDc.get(rack.datacenter) || defaultLocationId;
    if (!targetLocationId) continue;

    const scopedRackName = scopedNautobotName(rack.name, scope, 100);
    try {
      const rackPayload: Record<string, unknown> = {
        name: scopedRackName,
        location: targetLocationId,
        status: statusPlanned,
        u_height: rack.u_height || 42,
        comments: `Rack planifié Archinex (${rack.datacenter}) | Feeds : ${rack.power_feeds.join(', ') || '2N'}`
      };
      const tags = withProjectTags([]);
      if (tags.length > 0) rackPayload.tags = tags;

      const rackObj = await getOrCreateByQuery(
        '/api/dcim/racks/',
        `name=${encodeURIComponent(scopedRackName)}&location=${encodeURIComponent(targetLocationId)}`,
        rackPayload,
        true,
        clientOpts
      );
      if (rackObj?.id) {
        const rId = String(rackObj.id);
        rackIdMap.set(rack.name, rId);
        rackIdMap.set(scopedRackName, rId);
        summary.racksSynced = (summary.racksSynced ?? 0) + 1;
      }
    } catch (e: any) {
      summary.errors.push(`Rack ${rack.name}: ${e.message}`);
    }
  }
}

export interface PlannedNetworkCablesIpamCtx {
  hydrated: MultiAxisHydratedInventory;
  clientOpts: NautobotClientOptions;
  summary: NautobotSyncSummary;
  scope?: string;
  statusPlanned: string;
  defaultNamespaceId?: string;
  pivotTenantUuid: string | null;
  defaultLocationId?: string;
  locationIdByDc: Map<string, string>;
  rackIdMap: Map<string, string>;
  deviceIdMap: Map<string, string>;
  interfaceIdMap: Map<string, string>;
  vrfIdMap: Map<string, string>;
  syncedPrefixes: Set<string>;
  clauseTags: Array<{ name: string }>;
  withProjectTags: (tags?: Array<{ name: string }>) => Array<{ name: string }>;
  ensureZoneTag: (zoneId: string) => Promise<{ name: string; id?: string } | null>;
  ensurePlatform: (name: string, description: string) => Promise<string | null>;
  syncDeviceInterfacesAndIps: (
    deviceId: string,
    deviceName: string,
    ifaces: Array<{ name: string; type: string; ip?: string; vrf?: string }>,
    zoneHints: string[],
    profileLabel: string,
    logicalDeviceName?: string
  ) => Promise<void>;
}

/**
 * Synchronise de façon idempotente les équipements réseau actifs planifiés (`dcim.device`),
 * le câblage physique (`dcim.cable`) et le plan d'adressage IPAM / BGP (`ipam.rir`, `ipam.asn`, `ipam.prefix`)
 * avec `status: Planned`.
 */
export async function syncPlannedNetworkCablesAndIpam(
  ctx: PlannedNetworkCablesIpamCtx
): Promise<void> {
  const {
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
  } = ctx;

  // A. Équipements réseau actifs & sécurité planifiés (dcim.device)
  const netDevices = hydrated.planned_network_devices || [];
  if (netDevices.length > 0 && defaultLocationId) {
    const mfrCache = new Map<string, string>();
    const dtCache = new Map<string, string>();
    const roleCache = new Map<string, string>();
    const platNet = await ensurePlatform(
      'archinex-planned-network',
      'Équipement réseau / sécurité planifié Archinex'
    );

    const ensureManufacturer = async (name: string): Promise<string | undefined> => {
      if (mfrCache.has(name)) return mfrCache.get(name);
      const m = await getOrCreateByQuery(
        '/api/dcim/manufacturers/',
        `name=${encodeURIComponent(name)}`,
        { name, description: `Fabricant ${name}` },
        false,
        clientOpts
      );
      if (m?.id) {
        mfrCache.set(name, String(m.id));
        return String(m.id);
      }
      return undefined;
    };

    const ensureDeviceType = async (
      manufacturerId: string,
      model: string
    ): Promise<string | undefined> => {
      const key = `${manufacturerId}:${model}`;
      if (dtCache.has(key)) return dtCache.get(key);
      const dt = await getOrCreateByQuery(
        '/api/dcim/device-types/',
        `model=${encodeURIComponent(model)}`,
        { manufacturer: manufacturerId, model },
        true,
        clientOpts
      );
      if (dt?.id) {
        dtCache.set(key, String(dt.id));
        return String(dt.id);
      }
      return undefined;
    };

    const ensureRole = async (roleName: string): Promise<string | undefined> => {
      if (roleCache.has(roleName)) return roleCache.get(roleName);
      const r = await getOrCreateByQuery(
        '/api/extras/roles/',
        `name=${encodeURIComponent(roleName)}`,
        {
          name: roleName,
          color:
            roleName === 'firewall'
              ? 'e91e63'
              : roleName === 'haproxy' || roleName === 'glb'
                ? '7b1fa2'
                : roleName === 'hot-spare'
                  ? 'ff9800'
                  : '0288d1',
          content_types: ['dcim.device']
        },
        true,
        clientOpts
      );
      if (r?.id) {
        roleCache.set(roleName, String(r.id));
        return String(r.id);
      }
      return undefined;
    };

    for (const netDev of netDevices) {
      try {
        const mfrId = await ensureManufacturer(netDev.manufacturer);
        const dtId = mfrId ? await ensureDeviceType(mfrId, netDev.model) : undefined;
        const roleId = await ensureRole(netDev.role);
        if (!dtId || !roleId) continue;

        const targetLocId = locationIdByDc.get(netDev.datacenter) || defaultLocationId;
        const targetRackId = netDev.rack ? rackIdMap.get(netDev.rack) : undefined;
        const scopedName = scopedNautobotName(netDev.name, scope, 64);

        const zoneTags: Array<{ name: string }> = [];
        for (const zId of netDev.security_zones || []) {
          const zt = await ensureZoneTag(zId);
          if (zt) zoneTags.push({ name: zt.name });
        }

        const devPayload: Record<string, unknown> = {
          name: scopedName,
          device_type: dtId,
          role: roleId,
          location: targetLocId,
          status: statusPlanned,
          comments: `Équipement planifié (${netDev.role}) | DC : ${netDev.datacenter}${netDev.asn ? ` | ASN : ${netDev.asn}` : ''}`
        };
        if (targetRackId) devPayload.rack = targetRackId;
        if (platNet) devPayload.platform = platNet;
        const combinedTags = withProjectTags([...clauseTags, ...zoneTags]);
        if (combinedTags.length > 0) devPayload.tags = combinedTags;

        const devObj = await getOrCreateByQuery(
          '/api/dcim/devices/',
          `name=${encodeURIComponent(scopedName)}`,
          devPayload,
          true,
          clientOpts
        );
        if (devObj?.id) {
          deviceIdMap.set(netDev.name, String(devObj.id));
          summary.devicesSynced++;
          summary.networkDevicesSynced = (summary.networkDevicesSynced ?? 0) + 1;

          if (!isSkippedUnmarked(devObj) && netDev.interfaces.length > 0) {
            await syncDeviceInterfacesAndIps(
              String(devObj.id),
              scopedName,
              netDev.interfaces,
              netDev.security_zones || [],
              netDev.role,
              netDev.name
            );
          }
        }
      } catch (e: any) {
        summary.errors.push(`NetworkDevice ${netDev.name}: ${e.message}`);
      }
    }
  }

  // B. Câblage physique planifié (dcim.cable)
  for (const cable of hydrated.planned_cables || []) {
    const aIfaceId = interfaceIdMap.get(`${cable.a_device}::${cable.a_interface}`);
    const bIfaceId = interfaceIdMap.get(`${cable.b_device}::${cable.b_interface}`);
    if (!aIfaceId || !bIfaceId) continue;

    const rawLabel = cable.label || `${cable.a_device}:${cable.a_interface}--${cable.b_device}:${cable.b_interface}`;
    const scopedLabel = scopedNautobotName(rawLabel, scope, 100);
    const rawType = String(cable.type || 'cat6a');
    const normalizedCableType = rawType === 'smf-single-mode' ? 'smf' : rawType;
    try {
      const cablePayload: Record<string, unknown> = {
        label: scopedLabel,
        type: normalizedCableType,
        status: statusPlanned,
        a_terminations: [{ object_type: 'dcim.interface', object_id: aIfaceId }],
        b_terminations: [{ object_type: 'dcim.interface', object_id: bIfaceId }]
      };
      const tags = withProjectTags([]);
      if (tags.length > 0) cablePayload.tags = tags;

      const cableObj = await getOrCreateByQuery(
        '/api/dcim/cables/',
        `label=${encodeURIComponent(scopedLabel)}`,
        cablePayload,
        true,
        clientOpts
      );
      if (cableObj?.id) {
        summary.cablesSynced = (summary.cablesSynced ?? 0) + 1;
      }
    } catch (e: any) {
      summary.errors.push(`Cable ${scopedLabel}: ${e.message}`);
    }
  }

  // C. Plan d'adressage IPAM & BGP/ASN (ipam.rir, ipam.asn, ipam.prefix)
  const ipamPlan = hydrated.planned_ipam_plan;
  if (ipamPlan) {
    let rirId: string | undefined;
    try {
      const rirObj = await getOrCreateByQuery(
        '/api/ipam/rirs/',
        `name=${encodeURIComponent(ipamPlan.rir_name)}`,
        {
          name: ipamPlan.rir_name,
          is_private: true,
          description: 'Registre privé RFC1918 / RFC6598 géré par Archinex'
        },
        true,
        clientOpts
      );
      rirId = rirObj?.id ? String(rirObj.id) : undefined;
    } catch (e: any) {
      summary.errors.push(`RIR ${ipamPlan.rir_name}: ${e.message}`);
    }

    for (const asnSpec of ipamPlan.asns || []) {
      try {
        const asnPayload: Record<string, unknown> = {
          asn: asnSpec.asn,
          description: asnSpec.description
        };
        if (rirId) asnPayload.rir = rirId;
        if (pivotTenantUuid) asnPayload.tenant = pivotTenantUuid;
        const tags = withProjectTags([]);
        if (tags.length > 0) asnPayload.tags = tags;

        const asnObj = await getOrCreateByQuery(
          '/api/ipam/asns/',
          `asn=${encodeURIComponent(String(asnSpec.asn))}`,
          asnPayload,
          true,
          clientOpts
        );
        if (asnObj?.id) {
          summary.asnsSynced = (summary.asnsSynced ?? 0) + 1;
        }
      } catch (e: any) {
        // Nautobot 3.x core n'expose pas /api/ipam/asns/ sans le plugin nautobot-bgp-models (404 attendu)
        const msg = String(e?.message || '');
        if (!msg.includes('404')) {
          summary.errors.push(`ASN ${asnSpec.asn}: ${msg}`);
        }
      }
    }

    for (const pfx of ipamPlan.prefixes || []) {
      if (syncedPrefixes.has(pfx.prefix)) continue;
      try {
        const pfxPayload: Record<string, unknown> = {
          prefix: pfx.prefix,
          status: statusPlanned,
          description: pfx.description
        };
        if (defaultNamespaceId) pfxPayload.namespace = defaultNamespaceId;
        if (pivotTenantUuid) pfxPayload.tenant = pivotTenantUuid;
        const locId = locationIdByDc.get(pfx.datacenter);
        if (locId) pfxPayload.location = locId;
        if (pfx.security_zone) {
          const zTag = await ensureZoneTag(pfx.security_zone);
          const tags = withProjectTags(zTag ? [{ name: zTag.name }] : []);
          if (tags.length > 0) pfxPayload.tags = tags;
        } else {
          const tags = withProjectTags([]);
          if (tags.length > 0) pfxPayload.tags = tags;
        }

        const pfxQuery =
          scope && defaultNamespaceId
            ? `prefix=${encodeURIComponent(pfx.prefix)}&namespace=${encodeURIComponent(defaultNamespaceId)}`
            : `prefix=${encodeURIComponent(pfx.prefix)}`;
        const pfxObj = await getOrCreateByQuery(
          '/api/ipam/prefixes/',
          pfxQuery,
          pfxPayload,
          true,
          clientOpts
        );
        if (pfxObj?.id) {
          syncedPrefixes.add(pfx.prefix);
          summary.prefixesSynced++;
          const zSlug = pfx.security_zone?.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
          const vrfId = zSlug ? vrfIdMap.get(zSlug) : undefined;
          if (vrfId) {
            try {
              await getOrCreateByQuery(
                '/api/ipam/vrf-prefix-assignments/',
                `vrf=${encodeURIComponent(vrfId)}&prefix=${encodeURIComponent(String(pfxObj.id))}`,
                { vrf: vrfId, prefix: String(pfxObj.id) },
                false,
                clientOpts
              );
            } catch {
              // Meilleur effort
            }
          }
        }
      } catch (e: any) {
        summary.errors.push(`IPAM Prefix ${pfx.prefix}: ${e.message}`);
      }
    }
  }
}
