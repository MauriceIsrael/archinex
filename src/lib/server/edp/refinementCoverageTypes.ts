import type { OntologyBindingItem, OntologyEntity, OntologyTriplet } from './ontologyClient.js';
import type { BaseLintIssue } from '../../domain/edp/componentCatalog.js';
import type {
  CatalogDanglingReferenceReport,
  ReferenceGraph,
  ResolvedComponentInstance
} from '../../domain/edp/refResolver.js';
import type { EmergentCapabilityDetection, TogafDomainId } from '../../domain/edp/togafTaxonomy.js';
import type { SylvaTopologyProfileId, SylvaTwinArbitrationReport, TwinArbitrationMode } from '../../domain/edp/sylvaTwin.js';
import type { ReconciliationInstancesInput, ReconciliationObjectGraph } from './reconciliationGraph.js';
import type { HaRamsReport } from '../../domain/edp/haRamsFmeca.js';

export type AxisCoverageStatus = 'covered_executable' | 'covered_no_oracle' | 'missing_refinement';
export type BindingOrigin = 'explicit' | 'strong_link' | 'default_proposed' | 'none';
export type DecisionSlotStatus =
  | 'open'
  | 'default_proposed'
  | 'bound_unverified'
  | 'bound_verified'
  | 'waived';

export type AxisActivationSource =
  | 'explicit_binding'
  | 'strong_link'
  | 'concept_match'
  | 'axis_keyword_match'
  | 'emergent_capability'
  | 'manual_concept_selection'
  | 'prerequisite';

export type AxisRelevanceLevel = 'high' | 'medium' | 'low' | 'out_of_scope';

export interface AxisActivationReason {
  source: AxisActivationSource;
  summary: string;
  matchedConceptUrn?: string;
  matchedConceptTitle?: string;
  matchedKeywords: string[];
  matchedRequirementIds: string[];
  matchedClauseUrns: string[];
  matchedComponents: string[];
}

export interface CandidateLeafSummary {
  urn: string;
  title: string;
  domain: string;
  revision: number | string;
  oracleRules: string[];
  projections: Record<string, unknown>;
  targetComponents?: string[];
}

export interface AxisCoverageItem {
  axisUrn: string;
  axisTitle: string;
  domain: string;
  togafDomain?: TogafDomainId;
  rationale: string;
  status: AxisCoverageStatus;
  bindingOrigin?: BindingOrigin;
  requiresRatification?: boolean;
  boundLeaves: CandidateLeafSummary[];
  candidateLeaves: CandidateLeafSummary[];
  oracleRulesCount: number;
  executableOracleRules?: string[];
  phantomOracleRules?: string[];
  hasPhantomOracle?: boolean;
  instantiatedComponents?: string[];
  activationReason?: AxisActivationReason;
  relevanceScore?: number;
  relevanceLevel?: AxisRelevanceLevel;
  isOutOfScope?: boolean;
  isManuallyExcluded?: boolean;
}

export interface ClauseCoverageItem {
  clauseId: string;
  text: string;
  source?: 'k18_fact' | 'spec_clause';
  matchedAxisUrn?: string;
  matchedLeafUrn?: string;
  matchedLeafTitle?: string;
  status: 'covered' | 'unmapped';
  matchMethod?: 'strong_link' | 'heuristic';
  matchedClauseUrn?: string;
  matchedRequirementId?: string;
  tripletId?: string;
}

export interface CrossAxisDependencyIssue {
  tripletId: string;
  sourceUrn: string;
  predicate: 'depends_on' | 'constrains' | 'conflicts_with';
  targetUrn: string;
  message: string;
}

export interface HldConceptSummary {
  urn: string;
  title: string;
  domain: string;
  axesCount: number;
  score: number;
}

export interface DecisionSlotItem {
  slotId: string;
  axisUrn: string;
  axisTitle: string;
  togafDomain: TogafDomainId;
  status: DecisionSlotStatus;
  bindingOrigin: BindingOrigin;
  requiresRatification: boolean;
  boundLeafUrns: string[];
  candidateLeafUrns: string[];
  executableOracleRules: string[];
  phantomOracleRules: string[];
  instantiatedComponents: string[];
  isTransitivePrerequisite: boolean;
  triggeredByAxisUrn?: string;
}

export interface ConscientiousCoverageMetrics {
  totalSlots: number;
  openSlots: number;
  defaultProposedSlots: number;
  boundUnverifiedSlots: number;
  boundVerifiedSlots: number;
  waivedSlots: number;
  humanRatifiedRatio: number;
  verifiedOracleRatio: number;
  phantomOracleCount: number;
  transitivePrerequisitesCount: number;
  isConscientiouslyComplete: boolean;
}

export interface RefinementCoverageReport {
  matchedConcepts: Array<{ urn: string; title: string; score: number }>;
  allConcepts?: HldConceptSummary[];
  selectedConceptUrn?: string;
  emergentCapability?: EmergentCapabilityDetection;
  axes: AxisCoverageItem[];
  outOfScopeAxes?: AxisCoverageItem[];
  filteredOutAxesCount?: number;
  clauses: ClauseCoverageItem[];
  dependencyIssues: CrossAxisDependencyIssue[];
  composedBindings: OntologyBindingItem[];
  decisionSlots?: DecisionSlotItem[];
  conscientiousMetrics?: ConscientiousCoverageMetrics;
  metrics: {
    coveredExecutableAxes: number;
    coveredNoOracleAxes: number;
    missingAxes: number;
    totalMandatoryAxes: number;
    axisCoveragePercent: number;
    coveredClauses: number;
    totalClauses: number;
    clauseCoveragePercent: number;
    isComplete: boolean;
  };
}

export interface StructuredFactInput {
  id?: string;
  category?: string;
  statement: string;
  target?: string;
}

export interface SubjectRefinementInput {
  subjectId?: string;
  title?: string;
  problem?: string;
  decisionText?: string;
  detailedSpec?: string;
  structuredFacts?: StructuredFactInput[];
  explicitBindings?: OntologyBindingItem[];
  excludedLeafUrns?: string[];
  excludedAxisUrns?: string[];
  includeOutOfScopeAxes?: boolean;
  componentUrnMap?: Record<string, string>;
  autoBindFromText?: boolean;
  selectedConceptUrn?: string;
  isNovelSubject?: boolean;
  emergentCapability?: EmergentCapabilityDetection;
  availableComponents?: string[];
}

export interface LldHydrationOverrides {
  deviceType?: string;
  nodeRole?: string;
  deviceStatus?: string;
  oobIp?: string;
  bmcAddress?: string;
  interfacesCount?: number;
  oamIsolationLevel?: string;
  oamBastionRequired?: boolean;
  /** Simule un accès direct à la zone OAM hors bastion. */
  oamDirectAccessOutsideBastion?: boolean;
  /** Chemins d'accès explicites vers les zones de sécurité (remplace la génération nominale). */
  accessPaths?: AccessPathEntry[];
  /** Simule un plan OOB qui partage le réseau des données (interface de gestion hors de la VRF OOB dédiée). */
  oobSharedNetwork?: boolean;
  stagingIsoprod?: boolean;
  powerFeedsCount?: number;
  datacenters?: string[];
  datacentersCount?: number;
  s6aDirectBypassDea?: boolean;
  orphanPartnerTenant?: boolean;
  rootCaKeyCustody?: string;
  vaultUnsealMode?: string;
  oamSessionRecording?: boolean;
  egressMode?: string;
  fabricUnderlayProtocol?: string;
  fabricOverlayProtocol?: string;
  torUplinksPerRack?: number;
  userPlaneIsolationLevel?: string;
  storageReplicationFactor?: number;
  objectVersioningEnabled?: boolean;
  storageEncryptionCipher?: string;
  backupImmutabilityMode?: string;
  iamAllowClusterAdminGroup?: boolean;
  iamMfaLevel?: string;
  workloadMtlsMode?: string;
  allowStaticK8sSecrets?: boolean;
  telemetryCollectorStandard?: string;
  siemTransport?: string;
  alertRequireRunbookAnnotation?: boolean;
  drpWitnessSitePresent?: boolean;
  /** Intervalle simulé (jours écoulés depuis le dernier GameDay) comparé à `max_days_between_drills`. */
  drpMaxDaysBetweenDrills?: number;
  drpRpoSeconds?: number;
  registryCosignVerification?: boolean;
  endpointMdmManaged?: boolean;
  endpointPkiProtocol?: string;
  endpointVerifiedBoot?: boolean;
  endpointLocalEncryptionMode?: string;
  endpointAppSandboxingMode?: string;
  endpointOtaSignedAb?: boolean;
  esimSasSmCertified?: boolean;
  esimFourEyesApproval?: boolean;
  ossNrmStandard?: string;
  smoHitlApproval?: boolean;
  cmdbSyncEnabled?: boolean;
  serviceAssuranceProbesNonInvasive?: boolean;
  non3gppIpsecEnforced?: boolean;
  core5gSliceIsolation?: boolean;
  embmsAuthenticated?: boolean;
  pqcHybridAgility?: boolean;
  twinArbitrationMode?: TwinArbitrationMode;
  twinMandatedProfileId?: SylvaTopologyProfileId;
  projectRequirementRefs?: string[];
  /** Instances projet du graphe de réconciliation (modèle feuille × instances projet). */
  reconciliationInstances?: ReconciliationInstancesInput;
  /**
   * Niveau de granularité de planification (#447) :
   * - `'capacity_sizing'` (`Planned-Capacity` — Avant-Vente / RFP) : verrouille la topologie, les quantitatifs,
   *   les capacités et les flux tout en différant l'allocation nominale des IPs/MACs au LLD (`deferred_to_lld`).
   * - `'lld_allocated'` (`Planned-Allocated` — Design Détaillé, défaut) : alloue et synchronise les IPs/MACs nominales.
   */
  planningGranularity?: PlanningGranularity;
}

export type PlanningGranularity = 'capacity_sizing' | 'lld_allocated';
export type PlanningStageLabel = 'Planned-Capacity' | 'Planned-Allocated';

export interface HydratedCapacitySummary {
  planning_granularity: PlanningGranularity;
  planning_stage_label: PlanningStageLabel;
  nominal_allocations_deferred: boolean;
  total_planned_devices: number;
  total_logical_components: number;
  datacenters_count: number;
  pools_breakdown: Record<string, number>;
  security_zones_count: number;
  planned_racks_count?: number;
  planned_network_devices_count?: number;
  planned_cables_count?: number;
  planned_ipam_prefixes_count?: number;
}

export interface PlannedRackSpec {
  name: string;
  datacenter: string;
  u_height: number;
  role: string;
  power_feeds: string[];
  status: 'Planned';
}

export interface PlannedNetworkDeviceInterfaceSpec {
  name: string;
  type: string;
  ip?: string;
  vrf?: string;
}

export interface PlannedNetworkDeviceSpec {
  name: string;
  role:
    | 'leaf'
    | 'spine'
    | 'oob-switch'
    | 'firewall'
    | 'haproxy'
    | 'glb'
    | 'hot-spare'
    | 'pe-router'
    | 'hsm'
    | 'bastion'
    | 'storage';
  manufacturer: string;
  model: string;
  datacenter: string;
  rack?: string;
  status: 'Planned';
  security_zones?: string[];
  asn?: number;
  interfaces: PlannedNetworkDeviceInterfaceSpec[];
}

export interface PlannedCableSpec {
  a_device: string;
  a_interface: string;
  b_device: string;
  b_interface: string;
  type: string;
  label?: string;
  status: 'Planned';
}

export interface PlannedIpamAsnSpec {
  asn: number;
  datacenter: string;
  description: string;
}

export interface PlannedIpamPrefixSpec {
  prefix: string;
  role: string;
  datacenter: string;
  vrf?: string;
  security_zone?: string;
  description: string;
}

export interface PlannedIpamPlanSpec {
  rir_name: string;
  asns: PlannedIpamAsnSpec[];
  prefixes: PlannedIpamPrefixSpec[];
}

export type {
  ReconciliationClassKey,
  ReconciliationGraphModel,
  ReconciliationInstancesInput,
  ReconciliationObjectGraph,
  ReconciliationRelationRule,
  ReconciliationRequirementMatch,
  ReconciliationValidationIssue,
  ReconciliationValidationIssueCode,
  ReconciliationValidationResult
} from './reconciliationGraph';
export {
  ReconciliationIntegrityError,
  validateReconciliationInstances,
  findLeavesRequiringReconciliationGraph
} from './reconciliationGraph';

export interface AccessPathEntry {
  id: string;
  source: string;
  target_zone: string;
  target_zone_urn: string;
  via_bastion: boolean;
  direct: boolean;
  bastion_ref?: string;
  protocol?: string;
}

export interface OracleRuleProjectionGap {
  urn: string;
  reason: 'missing_entity' | 'missing_projections' | 'missing_rule_parameters';
  rules: string[];
  missingParameters?: string[];
}

export interface MultiAxisHydratedInventory {
  planning_granularity?: PlanningGranularity;
  planning_stage_label?: PlanningStageLabel;
  capacity_summary?: HydratedCapacitySummary;
  nautobot_planned_devices: Array<Record<string, unknown>>;
  planned_racks?: PlannedRackSpec[];
  planned_network_devices?: PlannedNetworkDeviceSpec[];
  planned_cables?: PlannedCableSpec[];
  planned_ipam_plan?: PlannedIpamPlanSpec;
  ha_rams?: HaRamsReport;
  k8s_manifests: Array<Record<string, unknown>>;
  sylva_workload_cluster_values?: Record<string, unknown>;
  security_zones: Array<Record<string, unknown>>;
  /** Chemins d'accès d'administration vers les zones de sécurité (preuve du passage par bastion). */
  access_paths?: AccessPathEntry[];
  /** Segments OOB (VRF dédiée au plan hors-bande) déclarés par la feuille OOB ; vide si la feuille n'est pas liée. */
  oob_segments: Array<{ name: string; vrf: string; dhcp_isolated: boolean }>;
  environments: Array<Record<string, unknown>>;
  power_feeds: string[];
  coveredDomains: string[];
  reconciliation_graph: ReconciliationObjectGraph;
  trust_chain?: {
    root_ca_key_custody: string;
    vault_unseal_mode: string;
    oam_session_recording: boolean;
    egress_mode: string;
  };
  extended_domains?: {
    network_fabric: {
      underlay_protocol: string;
      overlay_protocol: string;
      tor_uplinks_per_rack: number;
    };
    user_plane_zone: {
      isolation_level: string;
    };
    storage_csi: {
      replication_factor: number;
    };
    object_storage: {
      versioning_enabled: boolean;
    };
    encryption_at_rest: {
      cipher: string;
    };
    backup_vault: {
      immutability_mode: string;
    };
    iam_rbac: {
      forbid_cluster_admin_group: boolean;
      mfa_level: string;
    };
    workload_pki: {
      mtls_enforcement: string;
    };
    secrets_management: {
      allow_static_k8s_secrets: boolean;
    };
    observability: {
      collector_standard: string;
      siem_transport: string;
      require_runbook_annotation: boolean;
    };
    drp: {
      witness_site_present: boolean;
      rpo_seconds: number;
      days_since_last_drill: number;
    };
    oci_registry: {
      cosign_verification: boolean;
    };
    endpoint_mdm: {
      mdm_managed: boolean;
      pki_enrollment_protocol: string;
      verified_boot_enforced: boolean;
      local_encryption_mode: string;
      app_sandboxing_mode: string;
      ota_signed_ab_required: boolean;
    };
    telecom_oss_smdp: {
      esim_sas_sm_certified: boolean;
      esim_four_eyes_approval: boolean;
      oss_nrm_standard: string;
      smo_hitl_approval: boolean;
      cmdb_sync_enabled: boolean;
      non_invasive_probes: boolean;
      non3gpp_ipsec_enforced: boolean;
      slice_isolation_enforced: boolean;
      embms_authenticated: boolean;
      pqc_hybrid_agility: boolean;
    };
  };
  resolved_components?: ResolvedComponentInstance[];
  resolved_components_by_dc?: Record<string, ResolvedComponentInstance[]>;
  component_lint_issues?: BaseLintIssue[];
  reference_graph?: ReferenceGraph;
  dangling_references?: CatalogDanglingReferenceReport;
  satisfied_clauses?: string[];
  evaluated_triplets?: string[];
  sylva_twin_report?: SylvaTwinArbitrationReport;
}

export interface MultiAxisOracleViolation {
  rule: string;
  axis: string;
  message: string;
  violated_clause_urn?: string;
  violated_requirement_id?: string;
  sourceSubjects?: Array<{
    subjectId: string;
    sectionRef: string;
    name: string;
  }>;
}

export type OracleVerdictSource = 'defaults' | 'catalogue' | 'inventaire_reel';

export interface MultiAxisOracleEvaluationResult {
  verdict: 'compliant' | 'violated' | 'insufficient_input';
  /** Provenance du verdict : valeurs par défaut (simulation non opposable), catalogue ratifié ou inventaire réel Nautobot (#380). */
  source: OracleVerdictSource;
  /** Horodatage ISO-8601 de l'évaluation de l'oracle. */
  evaluatedAt: string;
  /** Révision ou empreinte de l'ontologie utilisée pour l'évaluation. */
  ontologyRevision: string;
  violations: MultiAxisOracleViolation[];
  violationMessages: string[];
  insufficientInputReasons?: string[];
  evaluatedAxesCount: number;
  ontologyFingerprint: string;
  durationMs: number;
}

