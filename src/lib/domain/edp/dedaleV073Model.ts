/**
 * Extensions de métamodèle Dédale / IMP v0.73 pour Archinex (Epic #529).
 *
 * Complète `componentCatalog.ts` de manière 100 % rétro-compatible avec les objets
 * introduits dans Dédale v0.73 (annexes §4–§12) :
 *  - Split des overlays (`EnvironmentComposition` vs `EnvironmentOverlay` bindings)
 *  - `ComponentBlueprint`, `SynthesisRule` / `DeclaredVariance` (HESTIA), `Documentation`, `include`
 *  - Couche matérielle site (`HardwareAsset`, `Rack`, `LocationCatalog`, `AvailabilityZone`, `AvailabilityGroup`, `Claim`/`Slice`, `power.feeds`)
 *  - Topologies de cluster (`ApplianceCluster`, `StretchedCluster`, `TwinCluster`, `MixedFleet`, `rackAntiAffinity`)
 *  - Transport physique & visibilité (`SRLG`, `WDMGrid`, `PhysicalSlot`, `CableLink` + `backupOf`/`carriedBy`, `TAP`, `NPB`)
 *  - Réseau & sécurité (`NetworkDomain`, `TransitVrf`, `HopDevice`, `ManagementZone`, `GlobalRepository`, `NatPatEntry`, `TrustAnchor`, `HsmPartition`, `BreakGlassWindow`, `PamSessionPolicy`)
 *  - Contrats, capacité & vérification (`ProcedureVerification`, `AppDeployment`/`ValuesContract`, `ServiceOffer`, `License`, `Headroom`, `PlanBatch`, `ComponentRamsSpec`, `ChaosExperiment`)
 */

export type DedaleLifecycleStatus = 'planned' | 'active' | 'staged' | 'inactive';

// =============================================================================
// 1. Manifestes, Overlays (Split Composition / Bindings) & Synthèse (§4)
// =============================================================================

export interface EnvironmentCompositionComponentEntry {
	component: string;
	componentTenant: string;
	instances?: Record<string, number>;
	status: Exclude<DedaleLifecycleStatus, 'planned'>;
}

/**
 * `kind: EnvironmentComposition` — Carte de composition d'un environnement (le WHAT).
 * Décide quels composants existent, leurs nombres d'instances, l'activation des contrats
 * cross-componentTenant et leur statut (`active | staged | inactive`).
 */
export interface EnvironmentComposition {
	apiVersion: 'archinex.io/v1alpha1' | 'imp.example.io/v1';
	kind: 'EnvironmentComposition';
	metadata: {
		name: string;
		environment: string;
		version: string;
		manifestVersion: number;
	};
	spec: {
		components: EnvironmentCompositionComponentEntry[];
		contracts?: {
			enable: string[];
		};
	};
}

/**
 * Unité d'isolation dérivée `(environment, componentTenant)` matérialisée au déploiement (§5).
 */
export interface EnvironmentTenantSpec {
	id: string;
	environment: string;
	componentTenant: string;
	component: string;
	status: Exclude<DedaleLifecycleStatus, 'planned'>;
}

export interface BlueprintParameterSpec {
	name: string;
	type: 'string' | 'number' | 'boolean' | 'ref' | 'list' | 'object';
	required: boolean;
	defaultValue?: unknown;
	description?: string;
}

/**
 * `kind: ComponentBlueprint` — Définition paramétrée réutilisable (§3.16).
 * Jamais déployé directement : des composants concrets l'instancient avec des paramètres typés.
 */
export interface ComponentBlueprint {
	apiVersion: 'archinex.io/v1alpha1' | 'imp.example.io/v1';
	kind: 'ComponentBlueprint';
	metadata: {
		name: string;
		displayName?: string;
		functionalDomain: string;
		editor: string;
		version: string;
		manifestVersion: number;
	};
	spec: {
		parameters: BlueprintParameterSpec[];
		template: Record<string, unknown>;
	};
}

/** Inclusion déclarative de fragments au merge (DAG acyclique, §4.4). */
export interface ManifestIncludeSpec {
	file: string;
	at?: string;
	contentHash?: string;
}

/** Variance déclarée : exception revue, motivée et bornée dans le temps (§3.23 / §4.10). */
export interface DeclaredVarianceSpec {
	approver: string;
	expires: string; // ISO date YYYY-MM-DD
	ticketRef?: string;
}

/** Règle de synthèse HESTIA produisant des manifestes dérivés (§4.10). */
export interface SynthesisRuleSpec {
	apiVersion: 'archinex.io/v1alpha1' | 'imp.example.io/v1';
	kind: 'SynthesisRule';
	metadata: {
		name: string;
		version: number | string;
	};
	spec: {
		match: {
			kind: 'vm' | 'container' | 'vm-or-container' | 'component' | 'appliance';
			with?: Record<string, unknown>;
		};
		emit: {
			flows?: Array<{
				from: string;
				to: string;
				proto: 'tcp' | 'udp' | 'sctp' | 'icmp';
				port: number;
				acceptedOrigins: string[];
				reason: string;
				derived: true;
			}>;
			kpis?: Array<Record<string, unknown>>;
			serviceAccounts?: string[];
		};
		guards: {
			ownership: 'platform';
			override: 'declared-variance-only' | 'forbidden';
		};
	};
}

/** Désengagement déclaratif d'une règle de synthèse sur un composant ou un module (§4.10 rule 3). */
export interface SynthesisDisengagementSpec {
	disabled: boolean;
	scope?: string[]; // ex. ["module: sensor-passthrough"]
	reason: string;
	variance: DeclaredVarianceSpec;
}

export interface ComponentSynthesisConfig {
	rules: Record<string, SynthesisDisengagementSpec>;
}

/** `kind: Documentation` — Couche documentaire pilotant la génération (§3.10 / §9). */
export interface DocumentationSpec {
	apiVersion: 'archinex.io/v1alpha1' | 'imp.example.io/v1';
	kind: 'Documentation';
	metadata: {
		name: string;
		functionalDomain?: string;
		version: string;
		manifestVersion: number;
	};
	spec: {
		outputs: Array<'docx' | 'xlsx' | 'html' | 'rams-annex' | 'blueprint-inventory'>;
		references: string[];
		includeCatalogsAnnex?: boolean;
		includeDeltaMatrix?: boolean;
	};
}

// =============================================================================
// 2. Couche Matérielle, Sites, Racks, AZs, Clusters & Transport Physique (§3.2.9, §3.3.3–3.3.4)
// =============================================================================

export interface PowerFeedSpec {
	name: string;
	circuit: 'A' | 'B' | string;
	maxWatts: number;
}

export interface RackSpec {
	name: string;
	room: string;
	site: string;
	heightU: number;
	powerFeeds: PowerFeedSpec[];
}

export interface LocationSiteCatalogEntry {
	name: string; // identifiant résoluble unique
	label: string; // nom usuel d'affichage (§3.2.9 rule 28)
	region: string;
	rooms: string[];
	racks?: RackSpec[];
}

export type HardwareAssetType =
	| 'compute-server'
	| 'hsm'
	| 'switch'
	| 'router'
	| 'firewall'
	| 'load-balancer'
	| 'storage-array';

export interface HardwarePowerConnectionSpec {
	psuIndex: number;
	feedRef: string; // référence vers un powerFeed du rack
	nominalWatts?: number;
}

export interface HardwareClaimSpec {
	environment: string;
	claimer: string; // ex. cluster ou composant
	mode: 'exclusive' | 'shared-plane';
	computeRole?: 'master' | 'workload' | 'hypervisor';
}

export interface HardwareSliceSpec {
	name: string;
	environment: string;
	componentTenant?: string;
	kind: 'vm-group' | 'vlan' | 'storage-pool' | 'hsm-partition' | 'firewall-vdom';
	quota?: Record<string, string | number>;
}

/**
 * Actif matériel typé d'un site, indépendant du compute (§3.3.3 / §3.3.4).
 * Le rôle compute vit sur l'arête cluster→asset (`claims[].computeRole`), jamais sur l'asset seul.
 */
export interface HardwareAssetSpec {
	name: string;
	type: HardwareAssetType;
	site: string;
	rackRef: string;
	positionU: number;
	heightU: number;
	manufacturer: string;
	model: string;
	firmware?: Record<string, string>;
	availabilityZoneRef: string;
	power?: {
		feeds: HardwarePowerConnectionSpec[];
	};
	claims?: HardwareClaimSpec[];
	slices?: HardwareSliceSpec[];
	/** Champ dérivé en lecture seule calculé depuis `claims` + `slices` (§3.3.3 rule 2b). */
	participation?: {
		environments: string[];
	};
}

/** Zone de disponibilité modélisée d'un site (§3.3.4 rules 5-7). */
export interface AvailabilityZoneSpec {
	name: string;
	site: string;
	plane: 'control' | 'data';
	purpose: string; // masters, core-services, business-apps, fabric, storage...
	members: string[]; // refs racks/assets
	pilotedByControlAz?: string;
	dependencies?: Array<{ targetAz: string; class: DependencyClass }>;
}

/** Intention de dispersion d'un module sur des classes de domaines de panne (§3.3 rule 8). */
export interface AvailabilityGroupSpec {
	name: string;
	spreadAcross: Array<'dc' | 'az' | 'rack' | 'powerFeed' | 'srlg'>;
	minDomains: number;
}

/** Pattern transverse de cluster d'appliances stateful (HSM, FW pair, MC-LAG, Storage, §12). */
export interface ApplianceClusterSpec {
	name: string;
	assetType: Exclude<HardwareAssetType, 'compute-server'>;
	members: string[]; // refs HardwareAsset
	placement: {
		redundancyGroup: string;
		spreadAcross: Array<'dc' | 'az' | 'rack' | 'powerFeed' | 'srlg'>;
	};
	ha: {
		role: 'active-active' | 'active-standby';
		syncCableRef?: string;
		failoverPolicy: 'automatic' | 'manual';
	};
}

/** Topologie de cluster compute : standard, stretched (quorum multi-sites) ou twin (`siblingOf`, §3.3.4 rules 8-11). */
export interface ClusterTopologySpec {
	name: string;
	mode: 'standard' | 'stretched' | 'replicated';
	securityZone: string;
	siblingOf?: string; // pour mode: replicated (twin clusters)
	rackAntiAffinity?: boolean;
	voterSites?: Array<{ site: string; voters: number; isWitness?: boolean }>;
	maxIntersiteLatencyMs?: number;
}

/** Flotte mixte déclarée lors d'un rolling upgrade ou canary (§3.3.0). */
export interface MixedFleetSpec {
	upgradePlanRef: string;
	mixedReplicas: Array<{
		version: string;
		count: number;
		role?: 'baseline' | 'canary' | 'upgrading';
	}>;
	expiresAt?: string;
}

// --- Couche Transport Physique, Optique & Visibilité (§3.2.9) ---

export interface SrlgSpec {
	name: string;
	kind: 'corridor' | 'tray' | 'conduit' | 'operator' | 'power-feed';
	members: string[];
}

export interface WdmGridSpec {
	name: string;
	band: 'C' | 'L' | 'C+L';
	spacingGhz: 50 | 100 | 75 | 37.5;
	channels: string[];
}

export interface PhysicalSlotSpec {
	name: string;
	kind: 'fiber' | 'wdm-channel' | 'port';
	boundCarrierRef?: string;
}

export interface CableLinkSpec {
	name: string;
	kind: 'intersite-fiber' | 'wdm-system' | 'intra-bay-patch' | 'ha-sync';
	endpointA: string; // device:port
	endpointB: string; // device:port
	speedGbps: number;
	speed?: string; // notation Dédale YAML ex. "100G"
	srlgRefs?: string[];
	corridor?: string;
	tray?: string;
	redundancyGroup?: string;
	/** Protection explicite 1:1 acyclique : nom du lien primaire protégé (§3.2.9 rules 20-22). */
	backupOf?: string;
	/** Services/VRFs/LAGs transportés (entrée pour le calcul dérivé `carriedBy`). */
	clients?: string[];
}

export interface CarriedByIndexEntry {
	carrier: string;
	carriedEntities: string[];
}

/** Test Access Point inline (§3.2.9 rule 26). */
export interface TapDeviceSpec {
	name: string;
	mode: 'passive-optical' | 'regenerative';
	inlineCableA: string;
	inlineCableB: string;
	monitorPorts: string[];
}

/** Network Packet Broker (§3.2.9 rule 27). */
export interface NpbDeviceSpec {
	name: string;
	modelRef: string;
	capabilities: Array<
		'filtering' | 'dedup' | 'slicing' | 'aggregation' | 'load-balancing' | 'gre' | 'erspan' | 'vxlan' | 'ipsec' | 'macsec' | 'dtls'
	>;
	feeds: Array<{
		consumer: string;
		flowRef: string;
		encrypted: boolean;
		intersite?: boolean;
	}>;
}

// =============================================================================
// 3. Réseau, Domaines, Crossing, Landing Zone, NAT/PAT, Trust & PAM (§3.2.3–3.8, §8.11–8.13)
// =============================================================================

export type NetworkDomainName =
	| 'user'
	| 'application'
	| 'infrastructure'
	| 'devsecops'
	| 'supervision'
	| 'admin';

export interface NetworkDomainCatalogEntry {
	name: NetworkDomainName;
	description: string;
	subdomains: string[];
}

export type HopDeviceClass = 'proxy' | 'firewall' | 'protocol-break' | 'load-balancer';

/** Équipement de traversée bi-face entre deux VRFs/zones (§3.2.3 rule 8). */
export interface HopDeviceSpec {
	name: string;
	class: HopDeviceClass;
	sideA: { vrf: string; zone: string };
	sideB: { vrf: string; zone: string };
}

/** Zone transverse Management / Landing Zone (§3.3.5). */
export interface ManagementZoneSpec {
	name: string;
	transverse: true;
	hostedConsoles: string[];
	globalRepositories: GlobalRepositorySpec[];
}

export interface GlobalRepositorySpec {
	name: string;
	type: 'oci' | 'helm' | 'generic' | 'maven';
	stages: Array<'lab' | 'preprod' | 'prod'>;
	promotionGateRequired: boolean;
}

export interface NatPatEntrySpec {
	name: string;
	type: 'static' | 'snat' | 'pat' | 'dnat' | 'masquerade';
	ownerComponent: string;
	justifyingFlowRef: string;
	sourcePoolRef: string;
	translatedPoolRef: string;
	firewallRef: string;
}

export interface TrustAnchorSpec {
	name: string;
	scope: 'internal' | 'external' | 'ssh' | 'vendor-pinned';
	importMethod: 'two-person-ceremony' | 'internal-ca' | 'pinned-bundle';
	expiresAt?: string;
}

export type HsmPartitionDomain = 'identity' | 'secrets' | 'execution';

/** Partition HSM matérielle (topologie 3 partitions §10.1). */
export interface HsmPartitionSpec {
	name: string;
	domain: HsmPartitionDomain;
	applianceClusterRef: string;
	custodianRole: string;
	shamirBackup?: { threshold: number; shares: number };
}

export interface BreakGlassWindowSpec {
	id: string;
	reason: string;
	approver: string;
	openedAt: string;
	closesAt: string;
	reconcileOnClose: true;
}

export interface PamSessionPolicySpec {
	bastionOnly: true;
	recordSessions: true;
	sshCertificateTtlMinutes: number;
	vendorChaperoneRequired?: boolean;
}

// =============================================================================
// 4. Contrats Applicatifs, Capacité, Licences, RAMS, Plan Batch & Chaos (§3.15–3.24, §8.14)
// =============================================================================

export type AvailabilityClass = 'critical' | 'veryHigh' | 'high';
export type DependencyClass = 'hard' | 'soft-buffered' | 'soft-deferred' | 'external';
export type RedundancyMode = 'active-active' | 'geo-stateful' | 'active-standby' | 'local-n+1';

export interface ComponentRamsSpec {
	availabilityClass: AvailabilityClass;
	redundancyMode: RedundancyMode;
	dependencies?: Array<{
		target: string;
		class: DependencyClass;
	}>;
	soakDuration?: string; // ex. "5m" (§8.6.7)
	waitStatus?: Array<'UP' | 'READY'>;
}

/** `kind: ProcedureVerification` — Vérification ordonnée d'une chaîne de flux E2E (§3.5.6). */
export interface ProcedureVerificationSpec {
	apiVersion: 'archinex.io/v1alpha1' | 'imp.example.io/v1';
	kind: 'ProcedureVerification';
	metadata: {
		name: string;
		description?: string;
	};
	spec: {
		steps: Array<{
			name: string;
			flowRef: string;
			expectedVerdict: 'open' | 'blocked';
		}>;
	};
}

export interface ValuesContractEntry {
	key: string;
	valueRef: string; // ex. ref(network.subnets[app].reserved[vip])
	secret?: boolean;
}

/** Déploiement applicatif consommant l'infra via un contrat de valeurs (IRIS, §3.17). */
export interface AppDeploymentSpec {
	name: string;
	chartRef: string;
	version: string;
	rancherCatalogRef?: string;
	valuesContract: ValuesContractEntry[];
}

/** Contrat consommateur exposé par un service d'infrastructure (§3.22). */
export interface ServiceOfferSpec {
	name: string;
	serviceManager: string;
	tiers: Array<{
		name: string;
		availabilityClass: AvailabilityClass;
		supportHours: string;
	}>;
	onboardingProcedure?: string;
	deprecationNoticeDays?: number;
}

/** Entité licence intégrée à l'inventaire unifié d'expiration & capacité (§3.18). */
export interface LicenseSpec {
	name: string;
	vendor: string;
	metric: 'cores' | 'seats' | 'nodes' | 'throughput-gbps' | 'instances';
	limit: number;
	used?: number;
	expiresAt: string; // ISO date
	renewalOwner: string;
}

/** KPI de capacité restante par famille de ressources (§3.19). */
export interface HeadroomMetricSpec {
	family: 'cpu' | 'memory' | 'storage' | 'ip-subnet' | 'vlan' | 'vni' | 'license' | 'power';
	scope: string;
	total: number;
	allocated: number;
	reservedNPlus1?: number;
	warnThresholdPercent: number;
	criticalThresholdPercent: number;
}

/** Planification des tâches récurrentes (backup, AV, patch) avec respect des blackouts (§3.24). */
export interface PlanBatchSpec {
	name: string;
	family: 'backup' | 'av-scan' | 'patch' | 'key-rotation' | 'reconcile';
	cron: string;
	spreadAcrossDcs: boolean;
	maxConcurrentInstances: number;
	blackoutWindows?: string[];
}

/** Expérience de chaos engineering vérifiant une redondance déclarée (§8.14). */
export interface ChaosExperimentSpec {
	name: string;
	targetComponent: string;
	faultClass: 'kill-instance' | 'cut-wdm-lambda' | 'close-firewall-group' | 'revoke-cert' | 'expire-license';
	scopeEnvironment: 'lab' | 'preprod' | 'prod';
	cadence: string;
	killSwitchEnabled: true;
	lastVerifiedAt?: string;
	lastVerdict?: 'passed' | 'failed' | 'unproven';
}

// Alias canoniques alignés sur les noms d'entités de la spécification Dédale v0.73 (Epic #529)
export type EnvironmentTenant = EnvironmentTenantSpec;
export type SynthesisRule = SynthesisRuleSpec;
export type DeclaredVariance = DeclaredVarianceSpec;
export type Documentation = DocumentationSpec;
export type HardwareAsset = HardwareAssetSpec;
export type LocationCatalog = LocationSiteCatalogEntry;
export type Rack = RackSpec;
export type AvailabilityZone = AvailabilityZoneSpec;
export type AvailabilityGroup = AvailabilityGroupSpec;
export type ApplianceCluster = ApplianceClusterSpec;
export type MixedFleet = MixedFleetSpec;
export type SRLG = SrlgSpec;
export type WDMGrid = WdmGridSpec;
export type PhysicalSlot = PhysicalSlotSpec;
export type CableLink = CableLinkSpec;
export type TAP = TapDeviceSpec;
export type NPB = NpbDeviceSpec;
export type NetworkDomain = NetworkDomainCatalogEntry;
export type HopDevice = HopDeviceSpec;
export type ManagementZone = ManagementZoneSpec;
export type GlobalRepository = GlobalRepositorySpec;
export type NatPatEntry = NatPatEntrySpec;
export type TrustAnchor = TrustAnchorSpec;
export type HsmPartition = HsmPartitionSpec;
export type BreakGlassWindow = BreakGlassWindowSpec;
export type PamSession = PamSessionPolicySpec;
export type ProcedureVerification = ProcedureVerificationSpec;
export type AppDeployment = AppDeploymentSpec;
export type ValuesContract = ValuesContractEntry;
export type ModelValues = Record<string, unknown>;
export type ServiceOffer = ServiceOfferSpec;
export type License = LicenseSpec;
export type Headroom = HeadroomMetricSpec;
export type PlanBatch = PlanBatchSpec;
export type ChaosExperiment = ChaosExperimentSpec;

// =============================================================================
// 5. Validateurs purs Dédale v0.73 (Invariants structurants)
// =============================================================================

export type DedaleV073IssueCode =
	| 'missing-accepted-origins'
	| 'composition-binding-mismatch'
	| 'invalid-synthesis-variance'
	| 'invalid-hardware-claim'
	| 'power-feed-single-domain'
	| 'vrf-dns-bijection-violation'
	| 'transit-vrf-not-empty'
	| 'invalid-cable-backup'
	| 'headroom-critical-exceeded'
	| 'stretched-quorum-violation';

export interface DedaleV073LintIssue {
	entity: string;
	path: string;
	code: DedaleV073IssueCode;
	message: string;
}

/** Dérive automatiquement `participation.environments` d'un HardwareAsset (§3.3.3 rule 2b). */
export function deriveHardwareParticipationEnvironments(asset: HardwareAssetSpec): string[] {
	const envs = new Set<string>();
	for (const c of asset.claims ?? []) envs.add(c.environment);
	for (const s of asset.slices ?? []) envs.add(s.environment);
	return [...envs].sort();
}

/** Dérive les unités d'isolation `(environment, componentTenant)` depuis une EnvironmentComposition (§5). */
export function deriveEnvironmentTenants(composition: EnvironmentComposition): EnvironmentTenantSpec[] {
	const env = composition.metadata.environment;
	return composition.spec.components.map((entry) => ({
		id: `${env}:${entry.componentTenant}`,
		environment: env,
		componentTenant: entry.componentTenant,
		component: entry.component,
		status: entry.status
	}));
}

/** Calcule l'index inverse `carriedBy` à partir des liens de transport déclarés (§3.2.9 rule 24). */
export function deriveCarriedByIndex(links: CableLinkSpec[]): CarriedByIndexEntry[] {
	return links.map((link) => ({
		carrier: link.name,
		carriedEntities: [...new Set(link.clients ?? [])].sort()
	}));
}

/** Vérifie l'atomicité Composition Map ↔ Bindings (`EnvironmentComposition` vs `EnvironmentOverlay`, §4.1 rule 3). */
export function validateEnvironmentCompositionPair(
	composition: EnvironmentComposition,
	boundComponentsInEnv: string[],
	overlayRawSubstitutions?: Record<string, Record<string, unknown>>
): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];
	const mapComponents = new Set(composition.spec.components.map((c) => c.component));
	const boundSet = new Set(boundComponentsInEnv);

	for (const entry of composition.spec.components) {
		if (!boundSet.has(entry.component)) {
			issues.push({
				entity: composition.metadata.name,
				path: `spec.components[${entry.component}]`,
				code: 'composition-binding-mismatch',
				message: `Le composant "${entry.component}" est déclaré dans la composition "${composition.metadata.environment}" sans bindings associés.`
			});
		}
	}

	for (const bound of boundSet) {
		if (!mapComponents.has(bound)) {
			issues.push({
				entity: composition.metadata.name,
				path: `bindings[${bound}]`,
				code: 'composition-binding-mismatch',
				message: `Fichier de bindings orphelin pour "${bound}" : absent de la composition "${composition.metadata.environment}".`
			});
		}
	}

	// §4.1 rule 2 : un fichier bindings ne doit jamais porter de décision de composition (`instances`, `contracts`, `status`)
	if (overlayRawSubstitutions) {
		for (const [comp, subs] of Object.entries(overlayRawSubstitutions)) {
			for (const forbidden of ['instances', 'contracts', 'status']) {
				if (forbidden in subs) {
					issues.push({
						entity: comp,
						path: `bindings.${comp}.substitutions.${forbidden}`,
						code: 'composition-binding-mismatch',
						message: `La clé de composition "${forbidden}" est interdite dans les bindings de "${comp}" (doit vivre dans EnvironmentComposition).`
					});
				}
			}
		}
	}

	return issues;
}

/** Valide les désengagements de règles de synthèse HESTIA (§4.10 rule 3). */
export function validateSynthesisDisengagement(
	componentName: string,
	config: ComponentSynthesisConfig,
	catalogRules: SynthesisRuleSpec[]
): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];
	const ruleIndex = new Map(catalogRules.map((r) => [r.metadata.name, r]));

	for (const [ruleName, disengagement] of Object.entries(config.rules)) {
		const rule = ruleIndex.get(ruleName);
		if (rule?.spec.guards.override === 'forbidden') {
			issues.push({
				entity: componentName,
				path: `spec.synthesis.rules.${ruleName}`,
				code: 'invalid-synthesis-variance',
				message: `La règle de synthèse "${ruleName}" porte override: forbidden et ne peut pas être désengagée.`
			});
		}
		if (!disengagement.reason?.trim() || !disengagement.variance?.approver?.trim() || !disengagement.variance?.expires?.trim()) {
			issues.push({
				entity: componentName,
				path: `spec.synthesis.rules.${ruleName}`,
				code: 'invalid-synthesis-variance',
				message: `Le désengagement de "${ruleName}" exige obligatoirement reason, variance.approver et variance.expires.`
			});
		}
	}

	return issues;
}

/** Valide les revendications (claims exclusifs) et l'alimentation A/B des HardwareAssets (§3.3.3 rules 2 & 8). */
export function validateHardwareAssets(assets: HardwareAssetSpec[]): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];

	for (const asset of assets) {
		const exclusiveEnvs = new Set(
			(asset.claims ?? []).filter((c) => c.mode === 'exclusive').map((c) => c.environment)
		);
		if (exclusiveEnvs.size > 1) {
			issues.push({
				entity: asset.name,
				path: `hardwareAssets[${asset.name}].claims`,
				code: 'invalid-hardware-claim',
				message: `Collision de claims exclusifs sur "${asset.name}" entre plusieurs environnements : ${[...exclusiveEnvs].join(', ')}.`
			});
		}

		// Vérifier que les rôles compute ne sont assignés qu'à des assets de type compute-server
		for (const claim of asset.claims ?? []) {
			if (claim.computeRole && asset.type !== 'compute-server') {
				issues.push({
					entity: asset.name,
					path: `hardwareAssets[${asset.name}].claims`,
					code: 'invalid-hardware-claim',
					message: `L'asset "${asset.name}" de type "${asset.type}" ne peut pas porter le rôle compute "${claim.computeRole}".`
				});
			}
		}

		// Vérifier la diversité des alimentations A/B (N PSUs sur N feeds distincts)
		const feeds = asset.power?.feeds ?? [];
		if (feeds.length >= 2) {
			const distinctFeeds = new Set(feeds.map((f) => f.feedRef));
			if (distinctFeeds.size < feeds.length) {
				issues.push({
					entity: asset.name,
					path: `hardwareAssets[${asset.name}].power.feeds`,
					code: 'power-feed-single-domain',
					message: `L'asset "${asset.name}" branche plusieurs alimentations (PSU) sur le même powerFeed : redondance électrique illusoire.`
				});
			}
		}
	}

	return issues;
}

/** Valide la diversité physique (SRLG/corridor/tray) et l'acyclicité de `backupOf` sur les câbles (§3.2.9 rules 20-22). */
export function validateCableBackupDiversity(links: CableLinkSpec[]): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];
	const byName = new Map(links.map((l) => [l.name, l]));

	for (const link of links) {
		if (!link.backupOf) continue;
		if (link.backupOf === link.name) {
			issues.push({
				entity: link.name,
				path: `transportLinks[${link.name}].backupOf`,
				code: 'invalid-cable-backup',
				message: `Le lien "${link.name}" ne peut pas être son propre backupOf.`
			});
			continue;
		}
		const primary = byName.get(link.backupOf);
		if (!primary) {
			issues.push({
				entity: link.name,
				path: `transportLinks[${link.name}].backupOf`,
				code: 'invalid-cable-backup',
				message: `Le lien primaire "${link.backupOf}" référencé par backupOf de "${link.name}" est introuvable.`
			});
			continue;
		}
		if (primary.backupOf === link.name) {
			issues.push({
				entity: link.name,
				path: `transportLinks[${link.name}].backupOf`,
				code: 'invalid-cable-backup',
				message: `Cycle backupOf détecté entre "${link.name}" et "${primary.name}".`
			});
		}
		const sharedSrlg = (link.srlgRefs ?? []).filter((s) => (primary.srlgRefs ?? []).includes(s));
		const sameCorridor = Boolean(link.corridor && primary.corridor && link.corridor === primary.corridor);
		const sameTray = Boolean(link.tray && primary.tray && link.tray === primary.tray);
		if (sharedSrlg.length > 0 || sameCorridor || sameTray) {
			issues.push({
				entity: link.name,
				path: `transportLinks[${link.name}].backupOf`,
				code: 'invalid-cable-backup',
				message: `Protection illusoire : "${link.name}" partage une SRLG/corridor/chemin de câble avec le lien primaire "${primary.name}".`
			});
		}
	}

	return issues;
}

/** Valide la bijection 1 VRF = 1 domaine DNS et la vacuité des VRFs de transit (§3.2.3 rules 6 & 9). */
export function validateVrfDnsBijectionAndTransit(
	vrfs: Array<{ name: string; domain?: string; dnsDomain?: string; type?: 'standard' | 'transit' }>,
	subnets: Array<{ name: string; vrf: string }>
): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];
	const seenDns = new Map<string, string>();
	const transitVrfs = new Set<string>();

	for (const vrf of vrfs) {
		const dns = (vrf.dnsDomain ?? vrf.domain ?? '').trim();
		if (!dns) {
			issues.push({
				entity: vrf.name,
				path: `network.vrfs[${vrf.name}].dnsDomain`,
				code: 'vrf-dns-bijection-violation',
				message: `La VRF "${vrf.name}" ne déclare aucun domaine DNS (bijection 1 VRF = 1 domaine DNS).`
			});
		} else if (seenDns.has(dns)) {
			issues.push({
				entity: vrf.name,
				path: `network.vrfs[${vrf.name}].dnsDomain`,
				code: 'vrf-dns-bijection-violation',
				message: `Le domaine DNS "${dns}" est partagé par "${seenDns.get(dns)}" et "${vrf.name}" (bijection violée).`
			});
		} else {
			seenDns.set(dns, vrf.name);
		}
		if (vrf.type === 'transit') transitVrfs.add(vrf.name);
	}

	for (const subnet of subnets) {
		if (transitVrfs.has(subnet.vrf)) {
			issues.push({
				entity: subnet.name,
				path: `network.subnets[${subnet.name}]`,
				code: 'transit-vrf-not-empty',
				message: `Le subnet workload "${subnet.name}" est attaché à la VRF de transit "${subnet.vrf}" (interdit : une transit VRF ne porte aucun workload).`
			});
		}
	}

	return issues;
}

/** Valide le quorum d'un cluster étendu (`mode: stretched`) : aucune perte de site unique ne doit casser la majorité (§3.3.4 rule 8). */
export function validateStretchedClusterQuorum(cluster: ClusterTopologySpec): DedaleV073LintIssue[] {
	if (cluster.mode !== 'stretched') return [];
	const sites = cluster.voterSites ?? [];
	const totalVoters = sites.reduce((acc, s) => acc + s.voters, 0);
	const majority = Math.floor(totalVoters / 2) + 1;

	if (totalVoters < 3 || totalVoters % 2 === 0) {
		return [
			{
				entity: cluster.name,
				path: `clusters[${cluster.name}].voterSites`,
				code: 'stretched-quorum-violation',
				message: `Le cluster stretched "${cluster.name}" a ${totalVoters} votants (doit être impair >= 3 pour garantir un quorum).`
			}
		];
	}

	for (const site of sites) {
		if (totalVoters - site.voters < majority) {
			return [
				{
					entity: cluster.name,
					path: `clusters[${cluster.name}].voterSites[${site.site}]`,
					code: 'stretched-quorum-violation',
					message: `La perte du site "${site.site}" (${site.voters}/${totalVoters} votants) casse la majorité etcd (${majority}) du cluster stretched "${cluster.name}".`
				}
			];
		}
	}

	return [];
}

/** Évalue le seuil critique de capacité restante (`Headroom`, §3.19). */
export function evaluateHeadroomGate(metrics: HeadroomMetricSpec[]): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];
	for (const m of metrics) {
		if (m.total <= 0) continue;
		const effectiveUsed = m.allocated + (m.reservedNPlus1 ?? 0);
		const usagePct = (effectiveUsed / m.total) * 100;
		if (usagePct >= m.criticalThresholdPercent) {
			issues.push({
				entity: m.scope,
				path: `headroom[${m.family}:${m.scope}]`,
				code: 'headroom-critical-exceeded',
				message: `Headroom critique dépassé pour ${m.family} (${m.scope}) : ${usagePct.toFixed(1)}% >= ${m.criticalThresholdPercent}% (N+1 inclus).`
			});
		}
	}
	return issues;
}

/** Vérifie la présence explicite de `acceptedOrigins` sur les flux/règles firewall soumis à l'invariant Dédale v0.73 #4 (§3.5 / §4.10). */
export function validateFirewallAcceptedOrigins(
	componentName: string,
	rules: Array<{ id: string; acceptedOrigins?: string[]; derived?: boolean }>,
	options?: { enforceAllRules?: boolean }
): DedaleV073LintIssue[] {
	const issues: DedaleV073LintIssue[] = [];
	const enforceAll = options?.enforceAllRules ?? false;

	for (const [idx, rule] of rules.entries()) {
		if (!enforceAll && !rule.derived) continue;
		if (!rule.acceptedOrigins || rule.acceptedOrigins.length === 0) {
			issues.push({
				entity: componentName,
				path: `spec.firewall.rules[${idx}].acceptedOrigins`,
				code: 'missing-accepted-origins',
				message: `La règle firewall "${rule.id}" de "${componentName}" ne déclare aucune acceptedOrigins explicite (invariant Dédale v0.73 §3.5).`
			});
		}
	}
	return issues;
}
