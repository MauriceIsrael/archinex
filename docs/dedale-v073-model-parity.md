# Parité Métamodèle Dédale / IMP v0.73 (Epic #529)

Ce document recense les extensions apportées au métamodèle EDP/Terrain d'Archinex afin d'atteindre la parité complète avec la spécification **Dédale / IMP v0.73**.

## 1. Objets intégrés (`src/lib/domain/edp/dedaleV073Model.ts` & `src/lib/domain/edp/componentCatalog.ts`)

| Domaine | Objets / Types ajoutés | Validateurs déterministes |
| :--- | :--- | :--- |
| **Overlays & Manifestes (§4–§5)** | `EnvironmentComposition`, `EnvironmentTenant` (`EnvironmentTenantSpec`), `ComponentBlueprint`, `SynthesisRuleSpec`, `DeclaredVarianceSpec`, `ComponentSynthesisConfig`, `ManifestIncludeSpec`, `DocumentationSpec`, `componentTenant` | `validateEnvironmentCompositionPair`, `validateSynthesisDisengagement`, `deriveEnvironmentTenants` |
| **Matériel & Sites (§3.3.3–3.3.4)** | `HardwareAssetSpec`, `HardwareClaimSpec`, `HardwareSliceSpec`, `HardwarePowerConnectionSpec`, `LocationSiteCatalogEntry`, `RackSpec`, `PowerFeedSpec`, `AvailabilityZoneSpec`, `AvailabilityGroupSpec` | `validateHardwareAssets`, `deriveHardwareParticipationEnvironments` |
| **Clusters & Flottes (§3.3.0, §3.3.4)** | `ApplianceClusterSpec`, `ClusterTopologySpec` (`standard`, `stretched`, `replicated`/`siblingOf`, `rackAntiAffinity`), `MixedFleetSpec` | `validateStretchedClusterQuorum` |
| **Transport Physique & Visibilité (§3.2.9)** | `SrlgSpec`, `WdmGridSpec`, `PhysicalSlotSpec`, `CableLinkSpec` (`backupOf`, `speedGbps`), `CarriedByIndexEntry`, `TapDeviceSpec`, `NpbDeviceSpec` | `validateCableBackupDiversity`, `deriveCarriedByIndex` |
| **Réseau, Sécurité & HSM (§3.2.3–3.8, §10.1)** | `NetworkDomainCatalogEntry`, `VrfSpec.type` (`transit`), `VrfSpec.dnsDomain`, `HopDeviceSpec`, `ManagementZoneSpec`, `GlobalRepositorySpec`, `NatPatEntrySpec`, `FirewallRuleSpec.acceptedOrigins`, `TrustAnchorSpec`, `HsmPartitionSpec`, `BreakGlassWindowSpec`, `PamSessionPolicySpec` | `validateVrfDnsBijectionAndTransit`, `validateFirewallAcceptedOrigins` |
| **Contrats, Capacité, RAMS & Vérification (§3.15–3.24)** | `ProcedureVerificationSpec`, `AppDeploymentSpec`, `ValuesContractEntry`, `ServiceOfferSpec`, `LicenseSpec`, `HeadroomMetricSpec`, `PlanBatchSpec`, `ComponentRamsSpec`, `ChaosExperimentSpec` | `evaluateHeadroomGate`, `validateDedaleV073Integrity`, `lintBaseComponentNoHardcodedEnv` |

## 2. Les 8 nouveaux axes de refinement (`src/lib/domain/edp/togafTaxonomy.ts`)

Pour instancier et gouverner ces objets dès la Phase 4 (Refinement) sans dupliquer les 45 axes existants, 8 briques de référence et axes ontologiques orthogonaux ont été ajoutés :

1. `urn:archinex:ontology:axis:environment_composition` (`platform-compute`) — `EnvironmentComposition`, split Composition/Bindings, `ComponentBlueprint`
2. `urn:archinex:ontology:axis:synthesis_governance` (`security-trust`) — `SynthesisRule` (HESTIA) et `DeclaredVariance`
3. `urn:archinex:ontology:axis:site_hardware_inventory` (`facilities-sovereignty`) — `HardwareAsset`, `Rack`, `LocationCatalog`, `AvailabilityZone`, `AvailabilityGroup`, `Claim`/`Slice`, `power.feeds`
4. `urn:archinex:ontology:axis:physical_transport_optical` (`network-connectivity`) — `SRLG`, `WDMGrid`, `CableLink` (`backupOf`, `carriedBy`), `TAP`, `NPB`
5. `urn:archinex:ontology:axis:cluster_ha_topology` (`platform-compute`) — `ApplianceCluster`, `StretchedCluster`, `TwinCluster` (`siblingOf`), `MixedFleet`
6. `urn:archinex:ontology:axis:network_domains_crossing` (`network-connectivity`) — `NetworkDomain`, `TransitVrf`, `HopDevice`, `ManagementZone`, `NatPatEntry`, `acceptedOrigins`
7. `urn:archinex:ontology:axis:capacity_licensing_batch` (`operations-observability`) — `ServiceOffer`, `License`, `Headroom`, `PlanBatch`, `AppDeployment`/`ValuesContract`
8. `urn:archinex:ontology:axis:procedure_e2e_verification` (`security-trust`) — `ProcedureVerification`, `TrustAnchor`, `HsmPartition`, `BreakGlassWindow`, RAMS (`availabilityClass`, `redundancyMode`, `soak`)
