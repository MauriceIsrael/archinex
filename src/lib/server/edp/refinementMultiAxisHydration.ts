import {
  type OntologyBindingItem,
  type OntologyCatalog,
  queryOntologyTriplets
} from './ontologyClient.js';
import {
  DEFAULT_COMPONENT_CATALOG,
  DEFAULT_ENVIRONMENT_OVERLAYS,
  DEFAULT_URN_TO_COMPONENT,
  DEFAULT_VALUE_CATALOGS,
  instantiateCatalogFromOntologyBindings,
  lintBaseComponentNoHardcodedEnv,
  validateComponentAgainstCatalogs,
  type BaseLintIssue
} from '../../domain/edp/componentCatalog.js';
import {
  buildReferenceGraph,
  resolveComponentInstance,
  verifyCatalogDanglingReferences,
  type ResolvedComponentInstance
} from '../../domain/edp/refResolver.js';
import { buildResourceName } from '../../domain/edp/resourceNaming.js';
import { runSylvaDigitalTwinMatrix } from '../../domain/edp/sylvaTwin.js';
import {
  composeReconciliationGraph,
  findLeavesRequiringReconciliationGraph,
  isReconciliationGraphEmpty,
  type ReconciliationInstancesInput,
  type ReconciliationObjectGraph
} from './reconciliationGraph.js';
import type {
  AccessPathEntry,
  HydratedCapacitySummary,
  LldHydrationOverrides,
  MultiAxisHydratedInventory,
  PlanningGranularity,
  PlanningStageLabel
} from './refinementCoverageTypes.js';
import { buildPlannedDcimAndIpamAxes } from './plannedDcimIpamBuilder.js';
import { evaluateHaRamsFmeca } from '../../domain/edp/haRamsFmeca.js';

/**
 * Compose dynamiquement les objets LLD "Planned" (Nautobot, Sylva CAPI, Zones Sécurité, Environnements, Alimentations 2N)
 * à partir de toutes les feuilles d'ontologie liées sur les différents axes du sujet et des surcharges éventuelles.
 */
export function composeMultiAxisHydration(
  subjectId: string,
  bindings: OntologyBindingItem[],
  catalog: OntologyCatalog,
  overrides: LldHydrationOverrides = {}
): MultiAxisHydratedInventory {
  const hostname = buildResourceName('srv', subjectId, 'edge', {
    maxSegmentLen: 12,
    suffix: '01'
  });
  const workloadClusterName = buildResourceName('wc', subjectId, 'workload', {
    maxSegmentLen: 12
  });

  const nautobotDevices: Array<Record<string, unknown>> = [];
  const k8sManifests: Array<Record<string, unknown>> = [];
  const securityZones: Array<Record<string, unknown>> = [];
  const environments: Array<Record<string, unknown>> = [];
  let powerFeeds: string[] = ['PDU-A', 'PDU-B'];
  const coveredDomains = new Set<string>();

  let deviceRole = 'worker';
  let deviceType = 'Dell-PowerEdge-R750';
  let deviceStatus = 'planned';
  let hasComputeLeaf = false;
  const computeProfiles: Array<{
    urn: string;
    title: string;
    role: string;
    deviceType: string;
    clusterPool: string;
    dataplaneProfile: string;
  }> = [];
  let interfaces: Array<{ name: string; type: string; ip?: string; vrf?: string }> = [
    { name: 'oob0', type: 'management', ip: '192.0.2.10/24' },
    { name: 'eth0', type: 'data', ip: '10.20.0.10/24' }
  ];
  // Segments OOB déclarés par la feuille (gabarit `network_segment`) : une VRF dédiée au plan hors-bande.
  const oobSegments: Array<{ name: string; vrf: string; dhcp_isolated: boolean }> = [];
  let rootCaKeyCustody = 'unspecified';
  let vaultUnsealMode = 'unspecified';
  let oamSessionRecording = false;
  let egressMode = 'unspecified';
  let fabricUnderlayProtocol = 'unspecified';
  let fabricOverlayProtocol = 'unspecified';
  let torUplinksPerRack = 0;
  let userPlaneIsolationLevel = 'unspecified';
  let storageReplicationFactor = 0;
  let objectVersioningEnabled = false;
  let storageEncryptionCipher = 'unspecified';
  let backupImmutabilityMode = 'unspecified';
  let iamForbidClusterAdminGroup = false;
  let iamMfaLevel = 'unspecified';
  let workloadMtlsMode = 'unspecified';
  let allowStaticK8sSecrets = true;
  let telemetryCollectorStandard = 'unspecified';
  let siemTransport = 'unspecified';
  let alertRequireRunbookAnnotation = false;
  let drpWitnessSitePresent = false;
  let drpRpoSeconds = 999999;
  let drpDaysSinceLastDrill = 999;
  let registryCosignVerification = false;
  let endpointMdmManaged = false;
  let endpointPkiProtocol = 'unspecified';
  let endpointVerifiedBoot = false;
  let endpointLocalEncryptionMode = 'unspecified';
  let endpointAppSandboxingMode = 'unspecified';
  let endpointOtaSignedAb = false;
  let esimSasSmCertified = false;
  let esimFourEyesApproval = false;
  let ossNrmStandard = 'unspecified';
  let smoHitlApproval = false;
  let cmdbSyncEnabled = false;
  let nonInvasiveProbes = false;
  let non3gppIpsecEnforced = false;
  let sliceIsolationEnforced = false;
  let embmsAuthenticated = false;
  let pqcHybridAgility = false;

  for (const b of bindings) {
    const entity = catalog.entities[b.urn];
    if (!entity) continue;
    if (entity.domain) coveredDomains.add(entity.domain);

    const tpl = (entity.hydration_template || {}) as Record<string, any>;
    const proj = (entity.projections || {}) as Record<string, any>;

    if (proj.key_custody_mode !== undefined) {
      rootCaKeyCustody = String(proj.key_custody_mode);
    }
    if (proj.unseal_mechanism !== undefined) {
      vaultUnsealMode = String(proj.unseal_mechanism);
    }
    if (proj.bastion_session_recording !== undefined) {
      oamSessionRecording = Boolean(proj.bastion_session_recording);
    }
    if (proj.egress_mode !== undefined) {
      egressMode = String(proj.egress_mode);
    }
    if (proj.underlay_protocol !== undefined) {
      fabricUnderlayProtocol = String(proj.underlay_protocol);
    }
    if (proj.overlay_protocol !== undefined) {
      fabricOverlayProtocol = String(proj.overlay_protocol);
    }
    if (proj.min_tor_switches_per_rack !== undefined) {
      torUplinksPerRack = Number(proj.min_tor_switches_per_rack);
    }
    if (
      entity.urn === 'urn:archinex:ontology:security:zone:user_plane' &&
      proj.isolation_level !== undefined
    ) {
      userPlaneIsolationLevel = String(proj.isolation_level);
    }
    if (proj.min_replication_factor !== undefined) {
      storageReplicationFactor = Number(proj.min_replication_factor);
    }
    if (proj.versioning_required !== undefined) {
      objectVersioningEnabled = Boolean(proj.versioning_required);
    }
    if (proj.cipher !== undefined) {
      storageEncryptionCipher = String(proj.cipher);
    }
    if (proj.immutability_mode !== undefined) {
      backupImmutabilityMode = String(proj.immutability_mode);
    }
    if (proj.forbid_cluster_admin_group !== undefined) {
      iamForbidClusterAdminGroup = Boolean(proj.forbid_cluster_admin_group);
    }
    if (proj.mfa_level !== undefined) {
      iamMfaLevel = String(proj.mfa_level);
    }
    if (proj.mtls_enforcement !== undefined) {
      workloadMtlsMode = String(proj.mtls_enforcement);
    }
    if (proj.allow_static_k8s_secrets !== undefined) {
      allowStaticK8sSecrets = Boolean(proj.allow_static_k8s_secrets);
    }
    if (proj.collector_standard !== undefined) {
      telemetryCollectorStandard = String(proj.collector_standard);
    }
    if (proj.transport !== undefined) {
      siemTransport = String(proj.transport);
    }
    if (proj.require_runbook_annotation !== undefined) {
      alertRequireRunbookAnnotation = Boolean(proj.require_runbook_annotation);
    }
    if (proj.witness_site_required !== undefined) {
      drpWitnessSitePresent = Boolean(proj.witness_site_required);
    }
    if (proj.rpo_seconds !== undefined) {
      drpRpoSeconds = Number(proj.rpo_seconds);
    }
    if (proj.max_days_between_drills !== undefined) {
      drpDaysSinceLastDrill = Number(proj.max_days_between_drills);
    }
    if (proj.cosign_verification !== undefined) {
      registryCosignVerification = Boolean(proj.cosign_verification);
    }
    if (proj.mdm_managed_required !== undefined) {
      endpointMdmManaged = Boolean(proj.mdm_managed_required);
    }
    if (proj.default_protocol !== undefined && Array.isArray(proj.allowed_protocols)) {
      endpointPkiProtocol = String(proj.default_protocol);
    }
    if (proj.verified_boot_required !== undefined) {
      endpointVerifiedBoot = Boolean(proj.verified_boot_required);
    }
    if (proj.encryption_mode !== undefined) {
      endpointLocalEncryptionMode = String(proj.encryption_mode);
    }
    if (proj.sandboxing_mode !== undefined) {
      endpointAppSandboxingMode = String(proj.sandboxing_mode);
    }
    if (proj.ota_signed_ab_required !== undefined) {
      endpointOtaSignedAb = Boolean(proj.ota_signed_ab_required);
    }
    if (proj.sas_sm_certified_required !== undefined) {
      esimSasSmCertified = Boolean(proj.sas_sm_certified_required);
    }
    if (proj.four_eyes_approval_required !== undefined) {
      esimFourEyesApproval = Boolean(proj.four_eyes_approval_required);
    }
    if (proj.nrm_standard !== undefined) {
      ossNrmStandard = String(proj.nrm_standard);
    }
    if (proj.hitl_approval_required !== undefined) {
      smoHitlApproval = Boolean(proj.hitl_approval_required);
    }
    if (proj.cmdb_sync_enabled !== undefined) {
      cmdbSyncEnabled = Boolean(proj.cmdb_sync_enabled);
    }
    if (proj.non_invasive_probes_required !== undefined) {
      nonInvasiveProbes = Boolean(proj.non_invasive_probes_required);
    }
    if (proj.non3gpp_ipsec_enforced !== undefined) {
      non3gppIpsecEnforced = Boolean(proj.non3gpp_ipsec_enforced);
    }
    if (proj.slice_isolation_enforced !== undefined) {
      sliceIsolationEnforced = Boolean(proj.slice_isolation_enforced);
    }
    if (proj.embms_authenticated_required !== undefined) {
      embmsAuthenticated = Boolean(proj.embms_authenticated_required);
    }
    if (proj.pqc_hybrid_agility_required !== undefined) {
      pqcHybridAgility = Boolean(proj.pqc_hybrid_agility_required);
    }

    if (tpl.nautobot_device || proj.baremetal_types) {
      hasComputeLeaf = true;
      const resolvedRole = Array.isArray(proj.allowed_roles)
        ? proj.allowed_roles[proj.allowed_roles.length - 1]
        : tpl.nautobot_device?.role || deviceRole;
      const resolvedType =
        tpl.nautobot_device?.device_type ||
        (Array.isArray(proj.baremetal_types) ? proj.baremetal_types[0] : deviceType);
      deviceRole = resolvedRole;
      deviceType = resolvedType;
      computeProfiles.push({
        urn: entity.urn,
        title: entity.title || entity.urn,
        role: resolvedRole,
        deviceType: resolvedType,
        clusterPool: tpl.nautobot_device?.cluster_pool || 'sylva-default-pool',
        dataplaneProfile:
          tpl.nautobot_device?.dataplane_profile || 'Sylva Standard'
      });
    }

    if (proj.required_status) {
      deviceStatus = String(proj.required_status);
    }

    if (Array.isArray(tpl.nautobot_interfaces)) {
      interfaces = tpl.nautobot_interfaces;
    }

    if (tpl.network_segment && typeof tpl.network_segment.name === 'string') {
      oobSegments.push({
        name: tpl.network_segment.name,
        vrf: tpl.network_segment.name,
        dhcp_isolated: Boolean(tpl.network_segment.dhcp_isolated)
      });
    }

    if (tpl.security_zone || entity.domain === 'security') {
      const isOam = entity.urn.endsWith(':oam');
      securityZones.push({
        urn: entity.urn,
        zone_id: tpl.security_zone?.zone_id || tpl.security_zone?.name || entity.urn.split(':').pop()?.toUpperCase(),
        title: entity.title,
        status: 'planned',
        isolation_level:
          isOam && overrides.oamIsolationLevel !== undefined
            ? overrides.oamIsolationLevel
            : proj.isolation_level || tpl.security_zone?.isolation_level || 'strict',
        bastion_required:
          isOam && overrides.oamBastionRequired !== undefined
            ? overrides.oamBastionRequired
            : (proj.bastion_required ?? tpl.security_zone?.bastion_required ?? false)
      });
    }

    if (Array.isArray(tpl.environments) || proj.required_tiers) {
      const baseTiers = Array.isArray(tpl.environments)
        ? tpl.environments
        : (proj.required_tiers as string[]).map((t: string) => ({
            env: t,
            isoprod: t !== 'dev'
          }));
      for (const tier of baseTiers) {
        const isStaging = tier.env === 'recette' || tier.env === 'staging' || tier.env === 'preprod';
        environments.push({
          ...tier,
          status: 'planned',
          isoprod:
            isStaging && overrides.stagingIsoprod !== undefined
              ? overrides.stagingIsoprod
              : tier.isoprod
        });
      }
    }

    if (Array.isArray(tpl.power_feeds)) {
      powerFeeds = [...tpl.power_feeds];
    }
  }

  // Application des surcharges d'ingénierie ou de simulation de dérive (Drift)
  if (overrides.deviceType !== undefined) deviceType = overrides.deviceType;
  if (overrides.nodeRole !== undefined) deviceRole = overrides.nodeRole;
  if (overrides.deviceStatus !== undefined) deviceStatus = overrides.deviceStatus;
  if (overrides.interfacesCount !== undefined) {
    interfaces = interfaces.slice(0, Math.max(0, overrides.interfacesCount));
  }
  if (overrides.powerFeedsCount !== undefined) {
    powerFeeds = ['PDU-A', 'PDU-B', 'PDU-C'].slice(0, Math.max(0, overrides.powerFeedsCount));
  }
  // Rattachement des interfaces à leur VRF quand la feuille OOB déclare un segment dédié : le plan de gestion vit dans la
  // VRF OOB, les interfaces de données restent dans la table de routage par défaut. `oobSharedNetwork` simule la dérive
  // d'un plan OOB qui partage le réseau des données.
  if (oobSegments.length > 0) {
    const oobVrf = oobSegments[0].vrf;
    interfaces = interfaces.map((iface) => ({
      ...iface,
      vrf: iface.type === 'management' ? (overrides.oobSharedNetwork ? 'default' : oobVrf) : 'default'
    }));
  }

  const oobIp = overrides.oobIp !== undefined ? overrides.oobIp : '192.0.2.10';
  const bmcAddress =
    overrides.bmcAddress !== undefined
      ? overrides.bmcAddress
      : `redfish+http://${oobIp || '192.0.2.10'}/redfish/v1/Systems/1`;
  const planningGranularity: PlanningGranularity = overrides.planningGranularity ?? 'lld_allocated';
  const isCapacitySizing = planningGranularity === 'capacity_sizing';
  const planningStageLabel: PlanningStageLabel = isCapacitySizing
    ? 'Planned-Capacity'
    : 'Planned-Allocated';

  if (hasComputeLeaf || bindings.length > 0) {
    const effectiveProfiles =
      computeProfiles.length > 0
        ? computeProfiles
        : [
            {
              urn: 'urn:archinex:ontology:infrastructure:server:baremetal',
              title: 'Cluster Sylva par défaut',
              role: deviceRole,
              deviceType,
              clusterPool: 'sylva-default-pool',
              dataplaneProfile: 'Sylva'
            }
          ];

    effectiveProfiles.forEach((prof, idx) => {
      const nodeHostname =
        idx === 0
          ? hostname
          : buildResourceName('srv', subjectId, 'edge', {
              maxSegmentLen: 12,
              suffix: String(idx + 1).padStart(2, '0')
            });
      const nodeType = overrides.deviceType !== undefined ? overrides.deviceType : prof.deviceType;
      const nodeRole = overrides.nodeRole !== undefined ? overrides.nodeRole : prof.role;
      const nodeOobIp =
        overrides.oobIp !== undefined
          ? overrides.oobIp
          : `192.0.2.${10 + idx}`;
      const nodeBmcAddress =
        overrides.bmcAddress !== undefined
          ? overrides.bmcAddress
          : `redfish+http://${nodeOobIp || `192.0.2.${10 + idx}`}/redfish/v1/Systems/1`;

      const nodeInterfaces = interfaces.map((iface) => {
        if (!iface.ip || idx === 0) return { ...iface };
        const cidrMatch = /^(\d+\.\d+\.\d+)\.(\d+)(\/\d+)?$/.exec(iface.ip);
        if (!cidrMatch) return { ...iface };
        const prefix = cidrMatch[1];
        const lastOctet = Math.min(254, Number(cidrMatch[2]) + idx);
        const mask = cidrMatch[3] || '/24';
        return {
          ...iface,
          ip: `${prefix}.${lastOctet}${mask}`
        };
      });

      nautobotDevices.push({
        name: nodeHostname,
        status: deviceStatus,
        planning_granularity: planningGranularity,
        planning_stage_label: planningStageLabel,
        ip_allocation_mode: isCapacitySizing ? 'deferred_to_lld' : 'nominal_allocated',
        device_type: nodeType,
        oob_ip: nodeOobIp,
        role: nodeRole,
        cluster_pool: prof.clusterPool,
        dataplane_profile: prof.dataplaneProfile,
        interfaces: nodeInterfaces,
        power_feeds: powerFeeds,
        security_zones: securityZones.map((z) => z.zone_id)
      });

      k8sManifests.push({
        apiVersion: 'metal3.io/v1alpha1',
        kind: 'BareMetalHost',
        metadata: {
          name: nodeHostname,
          namespace: 'sylva-system',
          labels: {
            'app.kubernetes.io/managed-by': 'sylva-units-operator',
            'sylva.org/workload-cluster': workloadClusterName,
            'sylva.org/machine-deployment-pool': prof.clusterPool,
            'sylva.org/device-type': nodeType,
            'sylva.org/security-zones': securityZones.map((z) => z.zone_id).join('-') || 'default'
          }
        },
        spec: {
          role: nodeRole,
          online: true,
          bmc: {
            address: nodeBmcAddress,
            credentialsName: `${nodeHostname}-bmc-secret`,
            disableCertificateVerification: false
          },
          bootMACAddress: `52:54:00:12:34:${56 + idx}`,
          automatedCleaningMode: 'metadata'
        }
      });
    });
  }

  // Génération du descripteur natif Sylva (`SylvaWorkloadCluster` + `sylva-units` values.yaml)
  // produit par le compilateur d'intention Archinex (FluxCD / Kustomize GitOps) sans réinventer l'opérateur Sylva.
  const sylvaBaremetalHosts: Record<string, unknown> = {};
  const sylvaMachineDeployments: Record<string, unknown> = {};
  for (const [idx, dev] of nautobotDevices.entries()) {
    const hostKey = String(dev.name);
    const poolName = String(dev.cluster_pool || 'sylva-default-pool');
    const isSriovPool = poolName.includes('sriov') || poolName.includes('cnf');
    const bmhSpec = (k8sManifests[idx]?.spec || {}) as Record<string, any>;

    sylvaBaremetalHosts[hostKey] = {
      bmh_metadata: {
        labels: {
          'host-group': poolName,
          'device-type': dev.device_type
        }
      },
      bmh_spec: {
        bmc: bmhSpec.bmc,
        bootMACAddress: bmhSpec.bootMACAddress
      }
    };

    sylvaMachineDeployments[`md-${poolName}`] = {
      infra_provider: 'capm3',
      replicas: 1,
      machine_deployment_spec: {
        template: {
          spec: {
            hostSelector: {
              matchLabels: { 'host-group': poolName }
            }
          }
        }
      },
      rke2: {
        nodeLabels: {
          'sylva.org/pool': poolName,
          'sylva.org/dataplane': isSriovPool ? 'sriov-dpdk-numa' : 'cilium-nis2'
        },
        kubeletExtraArgs: isSriovPool
          ? ['--cpu-manager-policy=static', '--topology-manager-policy=single-numa-node']
          : []
      },
      network_interfaces: isSriovPool
        ? {
            bond0: { type: 'bond', interfaces: ['eno1', 'eno2'], vlans: [{ id: 1403 }] },
            sriov0: { type: 'sriov', num_vfs: 16, mtu: 9000 }
          }
        : {
            bond0: { type: 'bond', interfaces: ['eno1', 'eno2'] }
          }
    };
  }

  const hasSriovPool = nautobotDevices.some((d) =>
    String(d.cluster_pool || '').includes('sriov')
  );

  // Collecte déterministe des clauses satisfaites et des triplets ontologiques évalués (Issue #262)
  const satisfiedClausesSet = new Set<string>();
  const evaluatedTripletsSet = new Set<string>();

  for (const b of bindings) {
    const entity = catalog.entities[b.urn];
    if (entity) {
      if (Array.isArray(entity.governed_by_clauses)) {
        for (const c of entity.governed_by_clauses) {
          satisfiedClausesSet.add(c);
        }
      }
      const satisfiesTriplets = queryOntologyTriplets(catalog, {
        subject: b.urn,
        predicate: 'satisfies_clause'
      });
      for (const t of satisfiesTriplets) {
        satisfiedClausesSet.add(t.object);
        evaluatedTripletsSet.add(t.id);
      }
    }
  }

  for (const t of catalog.triplets || []) {
    if (
      (t.predicate === 'depends_on' || t.predicate === 'constrains' || t.predicate === 'implemented_by') &&
      bindings.some((b) => b.urn === t.subject || b.urn === t.object)
    ) {
      evaluatedTripletsSet.add(t.id);
    }
  }

  for (const r of overrides.projectRequirementRefs || []) {
    if (r && r.trim()) satisfiedClausesSet.add(r.trim());
  }

  const satisfiedClauses = Array.from(satisfiedClausesSet).sort();
  const evaluatedTriplets = Array.from(evaluatedTripletsSet).sort();

  const baseOverlay = DEFAULT_ENVIRONMENT_OVERLAYS[0];
  const resolvedDatacenters =
    Array.isArray(overrides.datacenters) && overrides.datacenters.length > 0
      ? overrides.datacenters.map((d) => String(d).trim()).filter(Boolean)
      : typeof overrides.datacentersCount === 'number' && overrides.datacentersCount >= 1
        ? Array.from(
            { length: Math.min(12, Math.floor(overrides.datacentersCount)) },
            (_, i) => `dc${i + 1}`
          )
        : baseOverlay.spec.datacenters;
  const activeDatacenters = resolvedDatacenters.length > 0 ? resolvedDatacenters : ['dc1'];
  const prodOverlay = {
    ...baseOverlay,
    spec: {
      ...baseOverlay.spec,
      datacenters: activeDatacenters
    }
  };
  const primaryDc = activeDatacenters[0] || 'dc1';

  const sylvaWorkloadClusterValues: Record<string, unknown> = {
    apiVersion: 'workloadclusteroperator.sylva/v1alpha1',
    kind: 'SylvaWorkloadCluster',
    metadata: {
      name: workloadClusterName,
      namespace: 'sylva-workload-clusters',
      annotations: {
        'archinex.io/gitops-target': `workload-clusters/${workloadClusterName}`,
        'archinex.io/source-subject': subjectId,
        'archinex.io/satisfied-clauses': satisfiedClauses.join(','),
        'archinex.io/evaluated-triplets': evaluatedTriplets.join(',')
      }
    },
    spec: {
      sylvaUnitsReleasePresets: ['base-workload-cluster'],
      infrastructure: 'metal3',
      controlPlane: {
        provider: 'rke2',
        replicas: 3
      },
      k8sVersion: '1.28',
      enabledUnits: {
        cilium: true,
        multus: hasSriovPool,
        sriov: hasSriovPool,
        'sriov-resources': hasSriovPool,
        metallb: true,
        'haproxy-ingress': true,
        vault: true,
        kyverno: true,
        monitoring: true
      },
      ha_resilience: {
        pod_disruption_budgets: true,
        topology_spread_inter_dc: activeDatacenters.length >= 2,
        hot_spares_per_dc: nautobotDevices.length > 0 ? 1 : 0
      },
      capi_providers: {
        infra_provider: 'capm3',
        bootstrap_provider: 'cabpr'
      },
      k8s_version: 'v1.28.11+rke2r1',
      os_image_selector: {
        os: 'sle-micro',
        release: '5.5',
        hardened: true
      },
      units: {
        cilium: { enabled: true },
        multus: { enabled: hasSriovPool },
        sriov: { enabled: hasSriovPool },
        'sriov-resources': { enabled: hasSriovPool },
        metallb: { enabled: true },
        vault: { enabled: true },
        kyverno: { enabled: true },
        monitoring: { enabled: true }
      },
      baremetal_hosts: sylvaBaremetalHosts,
      machine_deployments: sylvaMachineDeployments
    }
  };

  // Graphe composé à partir du modèle de la feuille × instances projet (ou fragment historique de test).
  const reconciliationGraph: ReconciliationObjectGraph = composeReconciliationGraph(bindings, catalog, {
    s6aDirectBypassDea: overrides.s6aDirectBypassDea,
    orphanPartnerTenant: overrides.orphanPartnerTenant,
    instances: overrides.reconciliationInstances
  });

  const componentUrnMap: Record<string, string> = { ...DEFAULT_URN_TO_COMPONENT };
  for (const t of catalog.triplets || []) {
    if (t.predicate === 'instantiates_component') {
      componentUrnMap[t.subject] = t.object.replace(/^urn:archinex:component:/, '');
    }
  }
  const activeCatalog = instantiateCatalogFromOntologyBindings(
    bindings.map((b) => b.urn),
    DEFAULT_COMPONENT_CATALOG,
    componentUrnMap,
    { preserveBaseCatalog: true }
  );
  const componentLintIssues = activeCatalog.flatMap((comp) => [
    ...lintBaseComponentNoHardcodedEnv(comp),
    ...validateComponentAgainstCatalogs(comp, DEFAULT_VALUE_CATALOGS)
  ]);
  const resolvedComponents = activeCatalog.filter((c) => !c.metadata.external).map(
    (comp) => resolveComponentInstance(comp, prodOverlay, primaryDc, DEFAULT_VALUE_CATALOGS)
  );
  const resolvedComponentsByDc: Record<string, ResolvedComponentInstance[]> = {};
  for (const dc of prodOverlay.spec.datacenters) {
    resolvedComponentsByDc[dc] = activeCatalog
      .filter((c) => !c.metadata.external)
      .map((comp) => resolveComponentInstance(comp, prodOverlay, dc, DEFAULT_VALUE_CATALOGS));
  }
  const referenceGraph = buildReferenceGraph(activeCatalog);
  const danglingReferences = verifyCatalogDanglingReferences(activeCatalog);

  let resolvedBastionRef: string | undefined;
  for (const b of bindings) {
    const entity = catalog.entities[b.urn];
    const mappedComp =
      componentUrnMap[b.urn] ||
      (typeof entity?.instantiated_component === 'string'
        ? entity.instantiated_component.replace(/^urn:archinex:component:/, '')
        : undefined);
    const isBastionEntity =
      b.urn.includes(':bastion:') ||
      (mappedComp ? mappedComp.includes('bastion') : false);
    if (isBastionEntity && mappedComp) {
      const matchedComp = resolvedComponents.find((c) => c.name === mappedComp);
      resolvedBastionRef = matchedComp?.name || mappedComp;
      break;
    }
  }

  let accessPaths: AccessPathEntry[] = [];
  if (overrides.accessPaths !== undefined) {
    accessPaths = overrides.accessPaths.map((p) => ({ ...p }));
  } else {
    for (const z of securityZones) {
      const zoneUrn = String(z.urn || '');
      const requiresBastion = z.bastion_required === true;
      const forceDirectOam = Boolean(overrides.oamDirectAccessOutsideBastion) && zoneUrn.endsWith(':oam');
      if (!requiresBastion && !forceDirectOam) continue;

      const zoneId = String(z.zone_id || 'oam');
      const zoneSlug =
        zoneId
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'oam';

      if (requiresBastion) {
        accessPaths.push({
          id: `path-bastion-${zoneSlug}`,
          source: 'admin-workstation',
          target_zone: zoneId,
          target_zone_urn: zoneUrn,
          via_bastion: true,
          direct: false,
          bastion_ref: resolvedBastionRef || `bastion-${zoneSlug}`,
          protocol: 'SSH'
        });
      }

      if (overrides.oamDirectAccessOutsideBastion && zoneUrn.endsWith(':oam')) {
        accessPaths.push({
          id: `path-direct-${zoneSlug}`,
          source: 'admin-workstation',
          target_zone: zoneId,
          target_zone_urn: zoneUrn,
          via_bastion: false,
          direct: true,
          protocol: 'SSH'
        });
      }
    }
  }

  const trustChain = {
    root_ca_key_custody: overrides.rootCaKeyCustody ?? rootCaKeyCustody,
    vault_unseal_mode: overrides.vaultUnsealMode ?? vaultUnsealMode,
    oam_session_recording: overrides.oamSessionRecording ?? oamSessionRecording,
    egress_mode: overrides.egressMode ?? egressMode
  };
  const extendedDomains: NonNullable<MultiAxisHydratedInventory['extended_domains']> = {
    network_fabric: {
      underlay_protocol: overrides.fabricUnderlayProtocol ?? fabricUnderlayProtocol,
      overlay_protocol: overrides.fabricOverlayProtocol ?? fabricOverlayProtocol,
      tor_uplinks_per_rack: overrides.torUplinksPerRack ?? torUplinksPerRack
    },
    user_plane_zone: {
      isolation_level: overrides.userPlaneIsolationLevel ?? userPlaneIsolationLevel
    },
    storage_csi: {
      replication_factor: overrides.storageReplicationFactor ?? storageReplicationFactor
    },
    object_storage: {
      versioning_enabled: overrides.objectVersioningEnabled ?? objectVersioningEnabled
    },
    encryption_at_rest: {
      cipher: overrides.storageEncryptionCipher ?? storageEncryptionCipher
    },
    backup_vault: {
      immutability_mode: overrides.backupImmutabilityMode ?? backupImmutabilityMode
    },
    iam_rbac: {
      forbid_cluster_admin_group:
        overrides.iamAllowClusterAdminGroup !== undefined
          ? !overrides.iamAllowClusterAdminGroup
          : iamForbidClusterAdminGroup,
      mfa_level: overrides.iamMfaLevel ?? iamMfaLevel
    },
    workload_pki: {
      mtls_enforcement: overrides.workloadMtlsMode ?? workloadMtlsMode
    },
    secrets_management: {
      allow_static_k8s_secrets: overrides.allowStaticK8sSecrets ?? allowStaticK8sSecrets
    },
    observability: {
      collector_standard: overrides.telemetryCollectorStandard ?? telemetryCollectorStandard,
      siem_transport: overrides.siemTransport ?? siemTransport,
      require_runbook_annotation:
        overrides.alertRequireRunbookAnnotation ?? alertRequireRunbookAnnotation
    },
    drp: {
      witness_site_present: overrides.drpWitnessSitePresent ?? drpWitnessSitePresent,
      rpo_seconds: overrides.drpRpoSeconds ?? drpRpoSeconds,
      days_since_last_drill: overrides.drpMaxDaysBetweenDrills ?? drpDaysSinceLastDrill
    },
    oci_registry: {
      cosign_verification: overrides.registryCosignVerification ?? registryCosignVerification
    },
    endpoint_mdm: {
      mdm_managed: overrides.endpointMdmManaged ?? endpointMdmManaged,
      pki_enrollment_protocol: overrides.endpointPkiProtocol ?? endpointPkiProtocol,
      verified_boot_enforced: overrides.endpointVerifiedBoot ?? endpointVerifiedBoot,
      local_encryption_mode: overrides.endpointLocalEncryptionMode ?? endpointLocalEncryptionMode,
      app_sandboxing_mode: overrides.endpointAppSandboxingMode ?? endpointAppSandboxingMode,
      ota_signed_ab_required: overrides.endpointOtaSignedAb ?? endpointOtaSignedAb
    },
    telecom_oss_smdp: {
      esim_sas_sm_certified: overrides.esimSasSmCertified ?? esimSasSmCertified,
      esim_four_eyes_approval: overrides.esimFourEyesApproval ?? esimFourEyesApproval,
      oss_nrm_standard: overrides.ossNrmStandard ?? ossNrmStandard,
      smo_hitl_approval: overrides.smoHitlApproval ?? smoHitlApproval,
      cmdb_sync_enabled: overrides.cmdbSyncEnabled ?? cmdbSyncEnabled,
      non_invasive_probes: overrides.serviceAssuranceProbesNonInvasive ?? nonInvasiveProbes,
      non3gpp_ipsec_enforced: overrides.non3gppIpsecEnforced ?? non3gppIpsecEnforced,
      slice_isolation_enforced: overrides.core5gSliceIsolation ?? sliceIsolationEnforced,
      embms_authenticated: overrides.embmsAuthenticated ?? embmsAuthenticated,
      pqc_hybrid_agility: overrides.pqcHybridAgility ?? pqcHybridAgility
    }
  };
  const sylvaTwinReport = runSylvaDigitalTwinMatrix({
    components: activeCatalog,
    overlay: prodOverlay,
    catalogs: DEFAULT_VALUE_CATALOGS,
    hydratedPowerFeeds: powerFeeds,
    sylvaValues: sylvaWorkloadClusterValues,
    governance: {
      mode: overrides.twinArbitrationMode || 'proposal',
      mandatedProfileId: overrides.twinMandatedProfileId
    }
  });

  const poolsBreakdown: Record<string, number> = {};
  for (const dev of nautobotDevices) {
    const poolKey = String(dev.cluster_pool || 'sylva-default-pool');
    poolsBreakdown[poolKey] = (poolsBreakdown[poolKey] ?? 0) + 1;
  }

  const plannedAxes = buildPlannedDcimAndIpamAxes({
    datacenters: prodOverlay.spec.datacenters,
    powerFeeds,
    nautobotDevices,
    resolvedComponentsByDc,
    securityZones,
    torUplinksPerRack: extendedDomains.network_fabric?.tor_uplinks_per_rack ?? 2,
    underlayProtocol: extendedDomains.network_fabric?.underlay_protocol ?? 'ebgp',
    overlayProtocol: extendedDomains.network_fabric?.overlay_protocol ?? 'evpn-vxlan',
    isCapacitySizing
  });

  const haRamsReport = evaluateHaRamsFmeca({
    datacenters: prodOverlay.spec.datacenters,
    powerFeeds,
    torUplinksPerRack: extendedDomains.network_fabric?.tor_uplinks_per_rack ?? 2,
    plannedNetworkDevices: plannedAxes.planned_network_devices,
    computeDevicesCount: nautobotDevices.length,
    securityZonesCount: securityZones.length,
    storageReplicationFactor: extendedDomains.storage_csi?.replication_factor ?? 3,
    drpWitnessSitePresent: extendedDomains.drp?.witness_site_present ?? true
  });

  const capacitySummary: HydratedCapacitySummary = {
    planning_granularity: planningGranularity,
    planning_stage_label: planningStageLabel,
    nominal_allocations_deferred: isCapacitySizing,
    total_planned_devices: nautobotDevices.length,
    total_logical_components: resolvedComponents.length,
    datacenters_count: prodOverlay.spec.datacenters.length,
    pools_breakdown: poolsBreakdown,
    security_zones_count: securityZones.length,
    planned_racks_count: plannedAxes.planned_racks.length,
    planned_network_devices_count: plannedAxes.planned_network_devices.length,
    planned_cables_count: plannedAxes.planned_cables.length,
    planned_ipam_prefixes_count: plannedAxes.planned_ipam_plan.prefixes.length
  };

  return {
    planning_granularity: planningGranularity,
    planning_stage_label: planningStageLabel,
    capacity_summary: capacitySummary,
    nautobot_planned_devices: nautobotDevices,
    planned_racks: plannedAxes.planned_racks,
    planned_network_devices: plannedAxes.planned_network_devices,
    planned_cables: plannedAxes.planned_cables,
    planned_ipam_plan: plannedAxes.planned_ipam_plan,
    ha_rams: haRamsReport,
    oob_segments: oobSegments,
    k8s_manifests: k8sManifests,
    sylva_workload_cluster_values: sylvaWorkloadClusterValues,
    security_zones: securityZones,
    access_paths: accessPaths,
    environments,
    power_feeds: powerFeeds,
    coveredDomains: Array.from(coveredDomains),
    reconciliation_graph: reconciliationGraph,
    trust_chain: trustChain,
    extended_domains: extendedDomains,
    resolved_components: resolvedComponents,
    resolved_components_by_dc: resolvedComponentsByDc,
    component_lint_issues: componentLintIssues,
    reference_graph: referenceGraph,
    dangling_references: danglingReferences,
    satisfied_clauses: satisfiedClauses,
    evaluated_triplets: evaluatedTriplets,
    sylva_twin_report: sylvaTwinReport
  };
}

