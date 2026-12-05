import { evaluateStatusObservation } from '../../domain/edp/fieldOwnership.js';
import type { MultiAxisHydratedInventory } from './refinementCoverage.js';
import type { DriftFindingDraft } from './driftTypes.js';
import { extractArchinexMarkers, hasTraceabilityMarkers } from './driftService.js';
import { pullAndEvaluateOobVrfDrift } from './oobVrfReconciliation.js';
import {
  DEFAULT_NAUTOBOT_URL,
  belongsToProjectScope,
  nbFetch,
  normalizeProjectScope,
  normalizeVpnEncryptionChoices,
  resolveProjectTagFilter,
  unscopeNautobotName,
  vpnObjectLogicalNames,
  type NautobotClientOptions,
  type NautobotLivePullResult
} from './nautobotClient.js';

/**
 * Collecte en temps réel (Pull SSoT — Issue #239) l'état courant des objets dans Nautobot 3.x
 * (`GET /api/dcim/devices/`, `/api/circuits/circuits/`, `/api/tenancy/tenants/`, `/api/vpn/`)
 * lors de l'exécution de l'Oracle OPA, afin que toute modification manuelle effectuée par un opérateur
 * dans l'interface web de Nautobot (`http://localhost:8080`) soit immédiatement reflétée dans
 * l'inventaire évalué par `multi_axis_refinement.rego`.
 */
export async function pullLiveInventoryFromNautobot(
  baselineHydrated: MultiAxisHydratedInventory,
  clientOpts: NautobotClientOptions = {}
): Promise<NautobotLivePullResult> {
  const scope = clientOpts.projectScope ? normalizeProjectScope(clientOpts.projectScope) : undefined;
  const cloned: MultiAxisHydratedInventory = JSON.parse(JSON.stringify(baselineHydrated));
  const driftCtx = clientOpts.driftContext || {};
  const findingProjectId = driftCtx.projectId || scope || 'default';
  const findingSourceEvent = driftCtx.sourceEvent || `nautobot_pull:${new Date().toISOString()}`;
  const buildFindingBase = (liveObj?: Record<string, any> | null) => {
    const markers = extractArchinexMarkers(liveObj);
    const hasMarkers = hasTraceabilityMarkers(markers);
    const subjectId = markers.subjectId ?? driftCtx.subjectId ?? null;
    const decisionId = markers.decisionId ?? driftCtx.decisionId ?? null;
    const clauseRefs =
      markers.clauseRefs.length > 0 ? markers.clauseRefs : driftCtx.clauseRefs || [];
    const outOfDecision = !hasMarkers && !decisionId && !subjectId;
    return {
      projectId: markers.projectId || findingProjectId,
      subjectId,
      decisionId,
      clauseRefs,
      outOfDecision,
      sourceEvent: findingSourceEvent
    };
  };
  const result: NautobotLivePullResult = {
    reachable: false,
    source: 'local_fallback',
    ...(scope ? { projectScope: scope } : {}),
    inventory: cloned,
    observedCounts: {
      devices: 0,
      circuits: 0,
      tenants: 0,
      vpnTunnels: 0
    },
    findings: [],
    detectedDrifts: [],
    errors: []
  };

  try {
    await nbFetch('/api/status/', {}, clientOpts);
    result.reachable = true;
    result.source = 'nautobot_live';
  } catch (err: any) {
    const baseUrl = clientOpts.baseUrl || DEFAULT_NAUTOBOT_URL;
    result.errors.push(`Nautobot injoignable (${baseUrl}) : ${err?.message || String(err)}`);
    return result;
  }

  try {
    const resolvedTagFilter = await resolveProjectTagFilter(scope, clientOpts);

    // 1. Lecture en direct des Tenants (/api/tenancy/tenants/)
    const tenantsRes = await nbFetch(
      `/api/tenancy/tenants/?limit=100&depth=1${resolvedTagFilter.forModel('tenancy.tenant')}`,
      {},
      clientOpts
    );
    const rawTenants: any[] = Array.isArray(tenantsRes?.results) ? tenantsRes.results : [];
    const liveTenants = scope
      ? rawTenants.filter((t) => belongsToProjectScope(String(t?.name || ''), scope))
      : rawTenants;
    result.observedCounts.tenants = liveTenants.length;

        if (liveTenants.length > 0 && cloned.reconciliation_graph) {
      const liveTenantNames = new Set(
        liveTenants.map((t) => unscopeNautobotName(String(t.name), scope))
      );
      const filteredOrgs = (cloned.reconciliation_graph.partner_organizations || []).filter((org) =>
        liveTenantNames.has(String(org.id))
      );
      const missingOrgs = (cloned.reconciliation_graph.partner_organizations || []).filter(
        (org) => !liveTenantNames.has(String(org.id))
      );
      if (
        filteredOrgs.length < (cloned.reconciliation_graph.partner_organizations || []).length
      ) {
        result.detectedDrifts.push(
          `Tenant partenaire '${missingOrgs.map((o) => String(o.id)).join("', '")}' absent ou supprimé dans Nautobot (/api/tenancy/tenants/)`
        );
        for (const missingOrg of missingOrgs) {
          result.findings.push({
            ...buildFindingBase(null),
            objectRef: {
              type: 'tenancy.tenant',
              id: String(missingOrg.id),
              name: String(missingOrg.id)
            },
            kind: 'missing',
            attributeKey: 'tenant_missing',
            expected: { id: missingOrg.id, name: missingOrg.id },
            observed: null,
            severity: 'high'
          });
        }
      }
      cloned.reconciliation_graph.partner_organizations = filteredOrgs;
    }

    // 2. Lecture en direct des Équipements DCIM (/api/dcim/devices/)
    const devicesRes = await nbFetch(
      `/api/dcim/devices/?limit=100&depth=1${resolvedTagFilter.forModel('dcim.device')}`,
      {},
      clientOpts
    );
    const rawDevices: any[] = Array.isArray(devicesRes?.results) ? devicesRes.results : [];
    const liveDevices = scope
      ? rawDevices.filter((d) => belongsToProjectScope(String(d?.name || ''), scope))
      : rawDevices;
    result.observedCounts.devices = liveDevices.length;

    const liveDeviceByName = new Map<string, any>();
    for (const d of liveDevices) {
      if (d?.name) {
        liveDeviceByName.set(unscopeNautobotName(String(d.name), scope), d);
      }
    }

    const plannedDeviceNames = new Set<string>();
    for (const plannedDev of cloned.nautobot_planned_devices || []) {
      const devName = String(plannedDev.name);
      plannedDeviceNames.add(devName);
      const liveDev = liveDeviceByName.get(devName);
      if (!liveDev) continue;
      const devRef = {
        type: 'dcim.device',
        id: String(liveDev.id || devName),
        name: devName
      };
      const base = buildFindingBase(liveDev);

      // Modèle matériel (device_type)
      const liveModel =
        liveDev.device_type?.model ||
        liveDev.device_type?.display ||
        (typeof liveDev.device_type === 'string' ? liveDev.device_type : undefined);
      if (liveModel) {
        const r750TokenRe = /(?:^|[-_\s])r750(?:$|[-_\s])/i;
        const dl380TokenRe = /(?:^|[-_\s])dl380(?:$|[-_\s])/i;
        const liveModelStr = String(liveModel);
        const plannedStr = String(plannedDev.device_type || '');
        let mappedType = liveModelStr;
        if (r750TokenRe.test(liveModelStr)) {
          mappedType = r750TokenRe.test(plannedStr)
            ? String(plannedDev.device_type)
            : 'Dell-PowerEdge-R750-Telco';
        } else if (dl380TokenRe.test(liveModelStr)) {
          mappedType = dl380TokenRe.test(plannedStr)
            ? String(plannedDev.device_type)
            : 'HPE-ProLiant-DL380-Gen11';
        }
        if (mappedType !== plannedDev.device_type) {
          result.detectedDrifts.push(
            `Device '${devName}' modifié dans Nautobot : device_type='${mappedType}' (attendu: '${plannedDev.device_type}')`
          );
          result.findings.push({
            ...base,
            objectRef: devRef,
            kind: 'attribute_mismatch',
            attributeKey: 'device_type',
            expected: plannedDev.device_type,
            observed: mappedType,
            severity: 'high'
          });
          plannedDev.device_type = mappedType;
        }
      }

      // Statut Nautobot (Planned vs Active/Offline/Decommissioning...)
      const liveStatus =
        liveDev.status?.value ||
        liveDev.status?.name ||
        (typeof liveDev.status === 'string' ? liveDev.status : undefined);
      if (liveStatus) {
        // Le statut est un champ RÉALISÉ (#398) : une progression légitime posée par un connecteur n'est pas un écart ;
        // un recul ou une panne est une régression ; un statut inconnu reste signalé (jamais ignoré).
        const observation = evaluateStatusObservation(plannedDev.status, liveStatus);
        if (observation.verdict !== 'unchanged') {
          if (observation.verdict !== 'progress') {
            const regression = observation.verdict === 'regression';
            result.detectedDrifts.push(
              `Device '${devName}' modifié dans Nautobot : status='${observation.observed}' (attendu: '${observation.expected}') : ${observation.reason}`
            );
            result.findings.push({
              ...base,
              objectRef: devRef,
              kind: regression ? 'status_regression' : 'attribute_mismatch',
              attributeKey: 'status',
              expected: observation.expected,
              observed: observation.observed,
              severity: regression ? 'high' : 'medium'
            });
          }
          plannedDev.status = observation.observed;
        }
      }

      // Inspection des métadonnées OOB et PDU éventuellement surchargées dans comments ou custom_fields
      const cf = liveDev._custom_field_data || liveDev.custom_fields || {};
      if (typeof cf.oob_ip === 'string') {
        if (cf.oob_ip !== plannedDev.oob_ip) {
          result.detectedDrifts.push(
            `Device '${devName}' modifié dans Nautobot : oob_ip='${cf.oob_ip}'`
          );
          result.findings.push({
            ...base,
            objectRef: devRef,
            kind: 'attribute_mismatch',
            attributeKey: 'oob_ip',
            expected: plannedDev.oob_ip,
            observed: cf.oob_ip,
            severity: 'high'
          });
          plannedDev.oob_ip = cf.oob_ip;
        }
      } else if (typeof liveDev.comments === 'string') {
        const oobMatch = liveDev.comments.match(/OOB\s*:\s*([^\s|]+)/i);
        if (oobMatch && oobMatch[1]) {
          const parsedOob = oobMatch[1].trim();
          const finalOob =
            parsedOob.toLowerCase() === 'none' || parsedOob.toLowerCase() === 'aucune'
              ? ''
              : parsedOob;
          if (finalOob !== plannedDev.oob_ip) {
            result.detectedDrifts.push(
              `Device '${devName}' modifié dans Nautobot (comments OOB) : oob_ip='${finalOob}'`
            );
            result.findings.push({
              ...base,
              objectRef: devRef,
              kind: 'attribute_mismatch',
              attributeKey: 'oob_ip',
              expected: plannedDev.oob_ip,
              observed: finalOob,
              severity: 'high'
            });
            plannedDev.oob_ip = finalOob;
          }
        }
        const pduMatch = liveDev.comments.match(/PDU\s*:\s*([^|\n]+)/i);
        if (pduMatch && pduMatch[1]) {
          const feeds = pduMatch[1]
            .split('+')
            .map((s: string) => s.trim())
            .filter(Boolean);
          if (feeds.length > 0 && feeds.length !== (plannedDev.power_feeds as any[])?.length) {
            result.detectedDrifts.push(
              `Device '${devName}' modifié dans Nautobot (comments PDU) : ${feeds.length} alimentation(s)`
            );
            result.findings.push({
              ...base,
              objectRef: devRef,
              kind: 'attribute_mismatch',
              attributeKey: 'power_feeds',
              expected: plannedDev.power_feeds,
              observed: feeds,
              severity: 'medium'
            });
            plannedDev.power_feeds = feeds;
          }
        }
      }
    }

    // Détecter les équipements présents dans Nautobot mais absents de l'intention planifiée
    for (const [devName, liveDev] of liveDeviceByName.entries()) {
      if (plannedDeviceNames.has(devName)) continue;
      const markers = extractArchinexMarkers(liveDev);
      const unmarked = !hasTraceabilityMarkers(markers);
      if (unmarked) {
        result.findings.push({
          projectId: markers.projectId || findingProjectId,
          subjectId: null,
          decisionId: null,
          clauseRefs: [],
          objectRef: {
            type: 'dcim.device',
            id: String(liveDev.id || devName),
            name: devName
          },
          kind: 'unexpected',
          attributeKey: 'out_of_decision',
          outOfDecision: true,
          expected: null,
          observed: { name: devName, status: liveDev.status?.value || liveDev.status || null },
          severity: 'medium',
          sourceEvent: findingSourceEvent
        });
      }
    }

    // Vérifier aussi si un bond de médiation obligatoire du flux a été désactivé / décommissionné dans Nautobot
    const firstFlow = cloned.reconciliation_graph?.service_mediation_flows?.[0];
    if (firstFlow) {
      const declaredHops = Array.isArray(firstFlow.mandatory_mediation_hops)
        ? (firstFlow.mandatory_mediation_hops as string[])
        : [];
      const failedHops = new Set<string>();
      for (const hop of declaredHops) {
        const liveHop = liveDeviceByName.get(String(hop));
        if (!liveHop) continue;
        const hopStatus = String(
          liveHop.status?.value || liveHop.status?.name || liveHop.status || ''
        ).toLowerCase();
        if (['offline', 'decommissioning', 'retired', 'failed'].includes(hopStatus)) {
          failedHops.add(String(hop));
          result.detectedDrifts.push(
            `Nœud de médiation '${hop}' marqué '${hopStatus}' dans Nautobot -> contournement de la médiation détecté`
          );
        }
      }
      if (failedHops.size > 0) {
        firstFlow.mandatory_mediation_hops = declaredHops.filter((h) => !failedHops.has(String(h)));
      }
    }

    // 3. Lecture en direct des Circuits (/api/circuits/circuits/)
    const circuitsRes = await nbFetch(
      `/api/circuits/circuits/?limit=100&depth=1${resolvedTagFilter.forModel('circuits.circuit')}`,
      {},
      clientOpts
    );
    const rawCircuits: any[] = Array.isArray(circuitsRes?.results) ? circuitsRes.results : [];
    const liveCircuits = scope
      ? rawCircuits.filter((c) => belongsToProjectScope(String(c?.cid || ''), scope))
      : rawCircuits;
    result.observedCounts.circuits = liveCircuits.length;

    if (liveCircuits.length > 0 && cloned.reconciliation_graph?.ip_underlay_links?.[0]) {
      const targetCid = String(cloned.reconciliation_graph.ip_underlay_links[0].id);
      const liveCircuit = liveCircuits.find(
        (c) => unscopeNautobotName(String(c.cid), scope) === targetCid
      );
      if (liveCircuit) {
        // Si un opérateur a détaché le Tenant du circuit dans Nautobot
        const circuitTenantName =
          liveCircuit.tenant?.name ||
          liveCircuit.tenant?.display ||
          (typeof liveCircuit.tenant === 'string' ? liveCircuit.tenant : null);
        if (!circuitTenantName) {
          result.detectedDrifts.push(
            `Circuit '${targetCid}' orphelin de Tenant dans Nautobot (/api/circuits/circuits/)`
          );
          if (cloned.reconciliation_graph.service_mediation_flows?.[0]) {
            cloned.reconciliation_graph.service_mediation_flows[0].tenant_ref = 'ORPHAN_NO_TENANT';
          }
        }
        // Si les commentaires du circuit mentionnent un bypass DEA
        if (
          typeof liveCircuit.comments === 'string' &&
          /bypass|contournement/i.test(liveCircuit.comments) &&
          cloned.reconciliation_graph.service_mediation_flows?.[0]
        ) {
          result.detectedDrifts.push(
            `Circuit '${targetCid}' modifié dans Nautobot : contournement de la médiation déclaré`
          );
          const hopsBefore = cloned.reconciliation_graph.service_mediation_flows[0].mandatory_mediation_hops;
          cloned.reconciliation_graph.service_mediation_flows[0].mandatory_mediation_hops = Array.isArray(hopsBefore)
            ? hopsBefore.slice(0, -1)
            : [];
        }
      }
    }

    // 4. Lecture en direct du Module VPN Nautobot 3.x (/api/vpn/vpn-phase-2-policies/ & /api/vpn/vpn-tunnels/)
    try {
      const phase2PoliciesRes = await nbFetch(
        '/api/vpn/vpn-phase-2-policies/?limit=50&depth=1',
        {},
        clientOpts
      );
      const livePhase2Policies: any[] = Array.isArray(phase2PoliciesRes?.results)
        ? phase2PoliciesRes.results
        : [];
      const firstTunnel = cloned.reconciliation_graph?.ipsec_tunnels?.[0];
      const expectedIpsecPropName = firstTunnel?.id
        ? vpnObjectLogicalNames(String(firstTunnel.id)).ipsecProposal
        : null;
      const targetProp = expectedIpsecPropName
        ? livePhase2Policies.find(
            (p) =>
              belongsToProjectScope(String(p.name || ''), scope) &&
              unscopeNautobotName(String(p.name), scope) === expectedIpsecPropName
          )
        : undefined;
      if (targetProp && cloned.reconciliation_graph?.ipsec_tunnels?.[0]) {
        const liveChoices = (Array.isArray(targetProp.encryption_algorithm)
          ? targetProp.encryption_algorithm
          : targetProp.encryption_algorithm
            ? [targetProp.encryption_algorithm]
            : []
        )
          .map((item: any) => String(item?.value || item?.name || item || '').trim().toUpperCase())
          .filter(Boolean);
        const expectedAlgo = String(cloned.reconciliation_graph.ipsec_tunnels[0].cipher_suite || '');
        const expectedChoices = normalizeVpnEncryptionChoices(expectedAlgo).map((c) => c.toUpperCase());
        const liveMatchesExpected =
          liveChoices.length > 0 &&
          (expectedChoices.length > 0
            ? expectedChoices.every((c) => liveChoices.includes(c)) &&
              liveChoices.length === expectedChoices.length
            : liveChoices[0] === expectedAlgo.trim().toUpperCase());
        if (liveChoices.length > 0 && expectedAlgo && !liveMatchesExpected) {
          const liveSummary = liveChoices.join(', ');
          result.detectedDrifts.push(
            `Politique VPN Phase 2 '${targetProp.name}' dégradée dans Nautobot : encryption_algorithm='${liveSummary}' (attendu: '${expectedAlgo}')`
          );
          cloned.reconciliation_graph.ipsec_tunnels[0].cipher_suite = liveSummary;
        }
      }

      const vpnTunnelsRes = await nbFetch(
        `/api/vpn/vpn-tunnels/?limit=50&depth=1${resolvedTagFilter.forModel('vpn.vpntunnel')}`,
        {},
        clientOpts
      );
      const rawVpnTunnels: any[] = Array.isArray(vpnTunnelsRes?.results)
        ? vpnTunnelsRes.results
        : [];
      const liveVpnTunnels = scope
        ? rawVpnTunnels.filter((t) => belongsToProjectScope(String(t?.name || ''), scope))
        : rawVpnTunnels;
      result.observedCounts.vpnTunnels = liveVpnTunnels.length;
    } catch {
      // Module VPN optionnel si absent
    }

    // 5. Preuve en dérive de la VRF OOB dédiée (VRFs, Interface.vrf, VRFPrefixAssignment) (#417)
    if (Array.isArray(cloned.oob_segments) && cloned.oob_segments.length > 0) {
      const plannedNames = new Set(
        (Array.isArray(cloned.nautobot_planned_devices) ? cloned.nautobot_planned_devices : [])
          .map((d: any) => String(d?.name || d?.id || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const scopedLiveDevices = driftCtx.subjectId
        ? liveDevices.filter((dev) => {
            const devSubj = dev?.custom_fields?.archinex_subject_id;
            if (typeof devSubj === 'string' && devSubj.trim()) {
              return devSubj.trim() === driftCtx.subjectId;
            }
            const cleanName = unscopeNautobotName(String(dev?.name || ''), scope).trim().toLowerCase();
            return plannedNames.has(cleanName);
          })
        : liveDevices;
      const oobDrift = await pullAndEvaluateOobVrfDrift({
        baselineHydrated: cloned,
        scope,
        tagFilterForVrf: resolvedTagFilter.forModel('ipam.vrf'),
        tagFilterForPrefix: resolvedTagFilter.forModel('ipam.prefix'),
        liveDevices: scopedLiveDevices,
        expectedTenantName: cloned.reconciliation_graph?.pivot_tenant_id || undefined,
        expectedStatus: 'planned',
        driftBase: {
          projectId: findingProjectId,
          subjectId: driftCtx.subjectId ?? null,
          decisionId: driftCtx.decisionId ?? null,
          clauseRefs: driftCtx.clauseRefs || [],
          outOfDecision: !driftCtx.decisionId && !driftCtx.subjectId,
          sourceEvent: findingSourceEvent
        },
        fetchJson: (path) => nbFetch(path, {}, clientOpts),
        mutateBaseline: true
      });
      result.findings.push(...oobDrift.findings);
      result.detectedDrifts.push(...oobDrift.detectedDrifts);
      result.observedCounts.vrfs = oobDrift.observedVrfsCount;
      result.observedCounts.interfaces = oobDrift.observedInterfaceVrfs.length;
    }
  } catch (e: any) {
    result.errors.push(e.message);
  }

  return result;
}
