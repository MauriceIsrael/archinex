# Changelog

Journal des évolutions d'Archinex, reconstitué à partir de l'historique git.
Les lots (`A0`…`A30`) correspondent aux issues GitHub du projet. Le journal d'ArcKit
(outil de méthode embarqué) est conservé dans [`.arckit/CHANGELOG.md`](.arckit/CHANGELOG.md).

Aucune version n'a encore été publiée : tout figure sous *Non publié*.

## Non publié

### Parité métamodèle Dédale / IMP v0.73 & 8 nouveaux axes de refinement (#529)
- **Métamodèle EDP (`src/lib/domain/edp/dedaleV073Model.ts`, `src/lib/domain/edp/componentCatalog.ts`)** :
  - Ajout complet et rétro-compatible des objets Dédale v0.73 : `EnvironmentComposition` (split Composition Map / Bindings), `ComponentBlueprint`, `SynthesisRuleSpec` & `DeclaredVarianceSpec` (HESTIA), `DocumentationSpec`, `HardwareAssetSpec` (`Claim`/`Slice`, `power.feeds`, `participation.environments`), `LocationSiteCatalogEntry`/`RackSpec`, `AvailabilityZoneSpec`/`AvailabilityGroupSpec`, `ApplianceClusterSpec`, `ClusterTopologySpec` (`stretched`/`replicated`), `MixedFleetSpec`, couche transport physique (`SrlgSpec`, `WdmGridSpec`, `CableLinkSpec` + `backupOf`/`carriedBy`, `TapDeviceSpec`, `NpbDeviceSpec`), `NetworkDomainCatalogEntry`, `TransitVrf`/`HopDeviceSpec`, `ManagementZoneSpec`/`GlobalRepositorySpec`, `NatPatEntrySpec`, `acceptedOrigins`, `TrustAnchorSpec`, `HsmPartitionSpec`, `BreakGlassWindowSpec`, `PamSessionPolicySpec`, `ProcedureVerificationSpec`, `AppDeploymentSpec`/`ValuesContractEntry`, `ServiceOfferSpec`, `LicenseSpec`, `HeadroomMetricSpec`, `PlanBatchSpec`, `ComponentRamsSpec` et `ChaosExperimentSpec`.
  - Ajout des validateurs purs déterministes correspondants (`validateDedaleV073Integrity`, atomicité composition/bindings, `deriveEnvironmentTenants`, variances HESTIA, claims exclusifs et redondance A/B, diversité SRLG `backupOf`, bijection VRF/DNS, `validateFirewallAcceptedOrigins`, quorum stretched cluster, seuil critique Headroom, extension `lintBaseComponentNoHardcodedEnv`).
- **Axes de refinement (`src/lib/domain/edp/togafTaxonomy.ts`)** :
  - Ajout de 8 nouveaux axes de refinement orthogonaux dans `TOGAF_REFERENCE_BUILDING_BLOCKS` couvrant tous les nouveaux objets Dédale v0.73.
- **Tests & Documentation** :
  - Ajout de `tests/unit/dedaleV073Model.test.ts` et de `docs/dedale-v073-model-parity.md`.
  - Mise à jour de la documentation cœur Archinex (`README.md`, `ARCHITECTURE.md`, `docs/architecture-contracts.md`, `docs/concepts.md`, `docs/user-guide.md`).

- **Nettoyage des bundles temporaires (`tmp-demo-bundles/`)** : suppression de l'archive temporaire `tmp-demo-bundles/demo-bundles.zip` après récupération sur le PC de démo.

- **Archive temporaire des bundles de démo (`tmp-demo-bundles/demo-bundles.zip`)** : ajout temporaire des bundles Git `ipfm.bundle` et `docengine.bundle` compressés pour récupération sur le PC de démo.

- **Stabilisation hebdomadaire (`fix/weekly-review-stabilization`)** : correction des 42 erreurs TypeScript/Svelte 5 (`Statement.subjectId` / `'retracted'`, import `ResolvedComponentInstance` depuis `refResolver`, `LogicalComponent.metadata.name`, fixtures de tests), correction des 13 suites Vitest en échec (idempotence `manufacturers` & `locations` Nautobot, `$app/environment` dans `MermaidViewer`, property test rétractation DAG, date d'expiration relative dans `drift-lifecycle`, base `prisma/dev.db` dans `decision-metadata-migration`, timeout PDF 194 pages), alignement OPA `v1.21.4` dans `Dockerfile`, ajout des tests unitaires `nautobotPlannedAxesSync` et `DecisionDependencyGraphView`, et synchronisation complète de la documentation (parcours 6 phases, `Phase6ReconciliationHub`, ADR-021, `docs/metrics.md`).

- **Mise à jour de la documentation (`README.md`, `ARCHITECTURE.md`, `docs/concepts.md`, `docs/user-guide.md`)** : alignement sur le parcours en **6 phases** (séparation Phase 5 *Consolidation & Récap Design* et Phase 6 *Build & Réconciliation*), documentation de l'analyse **RAMS / FMECA & HA multi-couches**, de la **chaîne de dépendances transitive**, et synthèse des **sorties d'Archinex** (IPFM ARM 1.6, Nautobot 3.x `Planned`, Sylva GitOps `HelmRelease`/FluxCD et HLD).

- **Amélioration du graphe de dépendances (`DecisionDependencyGraphView`)** : propagation transitive amont/aval sur les dépendances inter-sujets lors du filtrage par sujet (`filterSubjectId`), suppression des `subgraph` Mermaid redondants pour les sujets à nœud unique, calcul exact de `antecedentCount` / `dependentCount` et libellés de maturité lisibles (`L0 Brut` à `L5 Scellé`).

- **Graphe des Dépendances (`decisionDependencyGraph`)** : Prise en compte des champs normalisés `requirement_ids`, `dependent_subject_ids` et `parent_subject_id` de `MaturitySubject` afin de relier effectivement tous les sujets partageant des exigences ou des dépendances structurelles.

- **UI Phase 4 & Phase 5 (`HaRamsFmecaView`)** : Ajout de la vue dédiée d'analyse **RAMS / FMECA (AMDEC) & Haute Disponibilité Multi-Couches** en Phase 5 (`Phase5ConsolidationHub`, matrice complète + réactivité sur le profil Twin) et en résumé compact en Phase 4 (`Phase4RefinementHub`).

- **UX Phase 4 (`projectWideHydration`, `Phase4RefinementHub`)** : Ajout de pointeurs cliquables (`🎯 §X · Sujet →` et `Aller à l'axe`) directement dans l'encart rouge des violations OPA pour ouvrir instantanément le sujet et scroller vers l'axe de refinement en conflit.

- **Phase 6 · Build & Réconciliation (`Phase6ReconciliationHub`, `phaseNavigation`, `ProjectEngagementHeader`)** : Séparation claire entre les Phases 1 à 5 (Design, Consolidation & Scellement `architecture.lock` dans `Phase5ConsolidationHub`) et la **Phase 6 · Build & Réconciliation** (`Phase6ReconciliationHub` hébergeant `Phase5RealizationPanel` et `Phase5DriftView`) dédiée au suivi du déploiement réel (`Planned → Active`) et à la détection de dérive terrain.

- **IP Flow Manager (`ipfmSync`)** : Remplacement du booléen `viaBastion` sur `serviceEndpoints` par la chaîne `mediationMode` (`'bastion' | 'direct'`) afin de respecter strictement le contrat ARM 1.6 d'IPFM (qui n'accepte que chaînes, nombres et listes, évitant le refus `422`).

- **UX Phase 4 & Phase 5 (`Phase4RefinementHub`, `Phase5ConsolidationHub`)** : Ajout d'un indicateur visuel de chargement (`Loader2 animate-spin` + libellé `Hydratation & OPA en cours…`) sur les boutons d'hydratation globale du projet.

### Correctif de l'erreur lors de l'hydratation globale projet
- **Hydratation globale (`src/lib/server/edp/projectWideHydration.ts`, `src/routes/api/projects/[projectId]/edp/hydrate-project/+server.ts`)** :
  - Suppression de l'inclusion Prisma invalide `edpSnapshots` sur `Subject` (remplacée par une requête sur `ExecutableDecisionPackage`), alignement des champs sur le schéma Prisma (`maturityLevel`, `problemStatement`, `options` + `decision.rationale` / `complianceRationale`), et correction de l'appel à `evaluateMultiAxisOracle` (passage direct de `catalog` en 3e argument).
  - Ajout d'un bloc `try/catch` sur `POST /api/projects/[projectId]/edp/hydrate-project` retournant le message d'erreur explicite en JSON `{ success: false, error }`.
- **Tests** :
  - Ajout du test d'intégration `tests/integration/project-wide-hydration.test.ts` couvrant `hydrateAndVerifyProject` sur base SQLite/Prisma réelle.

- **Hydratation globale projet (`projectWideHydration`)** : Correction de l'erreur Prisma 500 (`Unknown field edpSnapshots on model Subject`) en utilisant `loadPersistedEdpSnapshot(subj.id)` au lieu d'un `include: { edpSnapshots }` inexistant.

- **Performance Docker (`Dockerfile`, `.dockerignore`, `docker-entrypoint.sh`)** : Découplage du stage `prod-deps` avant `COPY . .` pour mettre en cache `npm ci` et `npm prune`, exclusion de `docs/`, `changelog.d/`, `*.md` et `.worktrees/` dans `.dockerignore`, et invocation directe de `./node_modules/.bin/prisma` / `./node_modules/.bin/tsx` au démarrage.

- **Graphe des Dépendances (`decisionDependencyGraph`, `DecisionDependencyGraphView`)** : Enrichissement du graphe avec les dépendances structurelles inter-sujets (`depends_on_subject_ids`) et les exigences partagées (`requirementRefs`), avec propagation visuelle en rouge sur toute la chaîne des sujets impactés et navigation directe au clic.

- **Hydratation & Évaluation OPA Globale Projet (`projectWideHydration`, `POST /api/projects/[projectId]/edp/hydrate-project`)** : Agrégation de tous les sujets décidés (`L3_decided` / `L4_specified` / `L5_archived`) du projet, hydratation multi-axes + FMECA + évaluation OPA/Rego consolidée sur l'ensemble du programme, et synchronisation unique vers Nautobot & IPFM depuis la Phase 4 (`Phase4RefinementHub`) et la Phase 5 (`Phase5ConsolidationHub`).

- **Synchronisation Nautobot (`nautobotSync`, `oobVrfReconciliation`)** : Remplacement des Route Distinguishers (`rd`) indexés (`65001:100+zIdx`) par un RD déterministe dérivé du nom de VRF (`deterministicVrfRd`) afin d'éviter les collisions d'unicité `(namespace, rd)` dans Nautobot 3.x entre zones ou projets.

- **Docker (`Dockerfile`)** : Embarquement du binaire statique officiel **OPA** (`openpolicyagent/opa:1.4.2-static` → `/usr/local/bin/opa`) et copie des politiques Rego (`edp/policies/*.rego`) dans l'image de production `runner` afin de rendre l'Oracle OPA multi-axes opérationnel dans les conteneurs.

- **Synchronisation Nautobot 3.x (`nautobotPlannedAxesSync`, `plannedDcimIpamBuilder`)** : Correction du filtre GET `/api/dcim/racks/` (`location=` au lieu de `location_id=`), du type fibre de câble (`/api/dcim/cables/` `smf` au lieu de `smf-single-mode`) et tolérance du `404` sur `/api/ipam/asns/` lorsque le plugin `nautobot-bgp-models` n'est pas installé.

- **Refinement & UI Phase 4 (`refinementMultiAxisHydration`, `Phase4RefinementHub`)** : Paramétrage du nombre de datacenters (`datacentersCount` / `datacenters`) par projet via `LldHydrationOverrides`, sélecteur `1 | 2 | 3 | 4` DCs + bouton `Hydrater SSoT` directement en Phase 4, propageant dynamiquement les DCs vers Racks, Équipements HA, IPAM, Sylva et IPFM.

- **Haute Disponibilité & RAMS/FMECA (`haRamsFmeca`, `plannedDcimIpamBuilder`, `ipfmSync`, `nautobotPlannedAxesSync`)** : Ajout du moteur déterministe d'analyse RAMS/FMECA multi-couches (`HW`, `Network`, `MDW`, `SW`) avec détection des SPOF, calcul RPN et disponibilité composite, génération des paires HA (`haproxy`, `firewall`, `glb`, `hot-spare`) vers Nautobot (`Planned`), des `RedundancyGroup`s + VIP/GLB endpoints vers IPFM, et des paramètres HA (`haproxy-ingress`, `pod_disruption_budgets`, `topology_spread_inter_dc`, `hot_spares_per_dc`) dans Sylva GitOps (Epic #510).

- **Documentation (`docs/edp/customization-guide.md`)** : Ajout du guide complet de personnalisation d'Archinex (nomenclature projet, catalogue matériel via `ComponentCatalogEditor`, datacenters/IPAM, granularité `capacity_sizing` vs `lld_allocated`, protection de l'existant `#376` et checklist d'onboarding Infra).

- **IP Flow Manager (`ipfmSync`)** : Enrichissement complet de l'enveloppe ARM 1.6 (`buildArmEnvelopeFromHydrated`) avec la hiérarchie multi-datacenters & racks (`sites`), les équipements réseau & sécurité planifiés (`planned_network_devices` : Spine, Leaf, OOB, Firewall, HSM, Bastion, Storage), les services logiciels transverses (`extended_domains`), les `serviceEndpoints` (`applications` + `access_paths`), et les flux issus de `access_paths`, tout en respectant strictement la clause G2.

- **Refinement & Synchronisation Nautobot (`plannedDcimIpamBuilder`, `nautobotPlannedAxesSync`)** : Ajout complet des 3 axes manquants dans l'inventaire hydraté (`planned_racks`, `planned_network_devices`, `planned_cables`, `planned_ipam_plan`) et synchronisation idempotente vers Nautobot 3.x (`dcim.rack`, `dcim.device` Spine/Leaf/OOB/Firewall/HSM/Bastion/Storage, `dcim.cable`, `ipam.rir`, `ipam.asn`, `ipam.prefix`) avec `status: Planned`.

- **Synchronisation Nautobot (`nautobotSync`)** : Synchronisation idempotente des Datacenters (`dcim.location` et `dcim.location-type` `Site`) issus de `resolved_components_by_dc` et `nautobot_planned_devices`, et rattachement de chaque serveur planifié à son datacenter cible (fonctionnel y compris sur une instance Nautobot vierge sans Location préalable).

- **Phase 2 & Phase 5 (`DecisionDependencyGraphView`)** : Ajout d'une vue visuelle interactive du **Graphe des Dépendances entre Décisions** (`src/lib/domain/decisionDependencyGraph.ts` + `DecisionDependencyGraphView.svelte`) en Phase 5 (`Phase5ConsolidationHub`, bouton `Dépendances & Cascade`) et en modale depuis la Phase 2 (`SubjectDiscussionPane`, bouton `Voir le graphe`), avec mise en évidence **en rouge** de toute la chaîne de dépendance issue d'une décision réfutée.

- **UI & Documentation (`SubjectDiscussionPane`, `docs/demo-guide.md`)** : Remplacement des termes « graphe causal épistémique » / « Chaîne causale épistémique » / « énoncés épistémiques » par des formulations plus simples (« graphe des dépendances entre décisions », « Chaîne d'impact des décisions », « décisions tracées »).

- **Documentation (`docs/demo-guide.md`)** : Enrichissement du pitch exécutif (comparaison Archinex vs génération HLD directe par IA, chirurgie d'impact sans régression via le graphe causal épistémique, présentation du méta-modèle issu du Refinement Phase 4).

- **Documentation (`docs/demo-guide.md`)** : Mise à jour complète du guide de démonstration Demolulu Lot 3 (services avec Knowledge Hub, export HLD PDF avec Mermaid headless & vues `diagram-design`, cascade épistémique inter-sujets, ré-arbitrage `DH-21-ECP521` en 1 clic) et ajout d'un **Pitch Exécutif** structuré pour démontrer l'ensemble des 5 phases d'Archinex.

- **Démo Lot 3 (`seed-demo.ts` & `docs/demo-guide.md`)** : Remplacement du placeholder `"c'est la bonne"` par une justification architecturale ANSSI RGS / NIS2 ; pré-chargement et pré-évaluation d'une option corrective `Durcissement PFS DH-21-ECP521 + AES-256-GCM & médiation DEA-Lot1 (ANSSI PPDR)` sur `§14` pour un ré-arbitrage en 1 clic lors de l'Acte 4.

- **Réconciliation Nautobot (`driftService`)** : Aligne `findPlannedObjectInFrozenIntent` sur `collectPlannedObjectsFromEdp` (prise en compte de `reconciliation_graph.external_shadow_nodes`, `internal_mediation_nodes`, `ip_underlay_links`, `oob_segments` et des IPs/préfixes des interfaces de `nautobot_planned_devices`) pour éliminer les faux positifs `unplanned_object`.

- **Cascade épistémique & Démo Lot 3 (`retractation.ts`, `SubjectDiscussionPane.svelte`, `seed-demo.ts`)** : Prise en compte de `subjectId` et `section` dans `executeRetractionCascade` pour rétrograder tous les sujets dépendants sur le tableau de maturité ; affichage direct des sujets à retravailler (`⚡ Propagation détectée`) dans `Délibération & Cadrage` ; ajout des dépendances causales inter-sujets vers `rich-SUBJ-LULU-05` et `rich-SUBJ-LULU-06` dans `scripts/seed-demo.ts`.

- **UI Délibération (`SubjectDiscussionPane`)** : Affichage direct des énoncés épistémiques du sujet dans `Délibération & Cadrage` (`Chaîne causale épistémique`) avec ouverture en 1 clic de l'inspecteur `WhyInspector` (`Contester et Rétracter l'Énoncé` + propagation en cascade), et mise à jour de `docs/demo-guide.md`.

- **Démo Lot 3 (`seed-demo.ts` & `docs/demo-guide.md`)** : Pré-chargement sur `§14` d'une chaîne causale de 3 énoncés épistémiques (`tun-ipsec-esp-lot3-secgw1` → `secgw-lot1-01` → `sla-lot3-hosting-s6a`) et de 2 arguments de délibération dans `Délibération & Cadrage`, et alignement du guide de démonstration sur les libellés exacts de l'interface (`Graphe d'impact` → `Contester et Rétracter l'Énoncé` / `Délibération & Cadrage` → `Objecter (@challenger)`).

- **Export HLD (`mermaidServerRenderer`)** : Détection automatique de Chrome / Edge sur Windows et macOS en plus de Chromium Alpine / Playwright pour que le rendu SVG Mermaid serveur fonctionne aussi hors Docker.

- **Export HLD (Document Engine)** : Rendu serveur des diagrammes Mermaid natifs (`targetArchitectureMermaid` et `deploymentSequenceMermaid`) via Chromium headless (`playwright-core` + `chromium` Alpine dans `Dockerfile`) avec `htmlLabels: false` et assainissement SVG inerte pour incorporation directe dans les livrables PDF/DOCX/Markdown.

- **Export HLD (Document Engine)** : Suppression des blocs `type: 'figure'` (boîtes elkjs/Mermaid tronquées) au profit des diagrammes éditoriaux `diagram-design` (`TraceableBlockTree` pour l'architecture fonctionnelle & logicielle par sujet et transverse, `DecisionHeatmap`, `DecisionRadar`, `RequirementTraceability`, `CoverageUnitGrid`, `DeploymentSequenceSvg`) et d'un tableau structuré des flux d'architecture.

- **Réconciliation Nautobot (`reconciliationJob` & `nautobotLivePull`)** : Filtre les équipements transmis à `pullAndEvaluateOobVrfDrift` par `subjectId` (et équipements planifiés de l'EDP) afin qu'un sujet disposant d'une VRF OOB ne soit plus marqué `stale` à cause d'équipements appartenant à d'autres sujets ; réhabilite automatiquement les EDP `stale` lorsqu'aucun écart bloquant ne subsiste après résolution.

- **UI Délibération (`SubjectThreadView`)** : Encapsule `loadArgumentsAndContext` dans `untrack()` et déduplique par clé `projectId:subjectId` dans `$effect` pour éviter toute boucle infinie d'appels `/cascade` et `/workbench` (`net::ERR_INSUFFICIENT_RESOURCES`).

### Désactivation de la planification nocturne Playwright
- **CI (`.github/workflows/playwright-nightly.yml`)** :
  - Suspension du déclencheur `schedule` (cron nocturne) qui échouait systématiquement depuis sa création (`POST /api/rfp/shred-to-candidates` absent de `tests/helpers/fakeLlmops.ts` pour `regulatory-to-capitalization.spec.ts`, et dérive de sélecteur `h1` sur `/workspaces/new` dans `second-rfp-reuse.spec.ts`).
  - Conservation du déclenchement manuel `workflow_dispatch`.
- **Documentation (`docs/testing.md`)** :
  - Mise à jour du statut du workflow `.github/workflows/playwright-nightly.yml` (manuel uniquement).

- **Démo Lot 3 (`nautobot-seed`)** : Rend idempotente la création du préfixe `192.0.2.0/24` et de l'IP `192.0.2.10/24` dans `deploy/integrator-tools/seed-nautobot.py` en filtrant par `namespace` / `parent` pour éviter `MultipleObjectsReturned` lors des redémarrages.

- **Export HLD (Document Engine)** : Intégration des diagrammes SVG éditoriaux non vides (`DecisionRadar`, `RequirementTraceability`, `DeploymentSequenceSvg`) dans les livrables PDF/DOCX/Markdown via `authoredFigures` / `authored-figure`, en omettant strictement les vues éditoriales sans données.

### Added
- Stack Docker Compose de démonstration complète (`deploy/demo-lot3/compose.yml`, `.env.example`, `README.md`) démarrant Archinex pré-traité par le Mode Turbo (`seed-demo.ts` + `turbo-agent.ts`), Nautobot 3.x pré-hydraté, IP Flow Manager (`IPFLOW_DEMO_MODE=1`), Document Engine et OPA.

### Changed
- Refonte de `docs/demo-guide.md` autour de la trame principale « Demolulu · Lot 3 » (complétude HLD, modification chirurgicale de politique cryptographique, rétropropagation des impacts, décision rapide et ré-alignement vers Nautobot et IP Flow Manager) avec documentation de la stack Docker.

### Export HLD Document Engine en PDF par défaut avec sélecteur de format
- **Interface HLD (`src/lib/components/deliberation/HldFragmentView.svelte`)** :
  - Ajout d'un sélecteur de format (`PDF (.pdf)` par défaut, `Word (.docx)`, `Markdown (.md)`) pour la compilation via Document Engine.
- **API & Passerelle (`src/routes/api/projects/[projectId]/hld-document-engine/+server.ts`, `src/lib/server/projects/documentEngineBridge.ts`)** :
  - Passage du format par défaut à `pdf` lorsque le paramètre `format` n'est pas spécifié.
- **Tests (`tests/contract/document-engine-bridge.test.ts`)** :
  - Vérification du format `pdf` par défaut et de la présence du sélecteur `PDF / DOCX / Markdown`.

### Délai de compilation Document Engine étendu et diagnostic de conflit de port
- **Passerelle Document Engine (`src/lib/server/projects/documentEngineBridge.ts`)** :
  - Utilisation directe de `node:http` / `node:https` avec un plafond d'en-têtes de 256 Ko et un timeout configurable via `DOCUMENT_ENGINE_TIMEOUT_MS` (15 min par défaut) pour éviter le `headersTimeout` fixe de 300 s d'`undici` sur les dossiers volumineux.
  - Message de diagnostic explicite en cas de réponse `404` signalant un éventuel conflit de port (ex. Forgejo sur `127.0.0.1:3001`) et invitant à vérifier `DOCUMENT_ENGINE_URL`.
- **Tests (`tests/contract/document-engine-bridge.test.ts`)** :
  - Vérification de `DOCUMENT_ENGINE_TIMEOUT_MS` et du diagnostic `404`.

### Refactoring & Performance

- **Modularisation des fichiers EDP & Store** : découpage de `src/lib/server/edp/refinementCoverage.ts` (en `refinementCoverageTypes.ts`, `refinementConceptMatcher.ts`, `refinementMultiAxisHydration.ts`, `refinementOracleEvaluator.ts` et cœur `refinementCoverage.ts`), de `src/lib/server/edp/nautobotSync.ts` (en `nautobotClient.ts`, `nautobotLivePull.ts` et `nautobotSync.ts`) et extraction des helpers purs de `src/lib/stores/deliberationStore.svelte.ts` (`src/lib/stores/deliberation/projectionHelpers.ts`, `llmopsSyncHelpers.ts`), avec préservation intégrale des exports publics.
- **Allègement du bundle serveur `/deliberation`** : chargement paresseux (dynamic `import()`) des hubs de postures secondaires (Phases 1, 3, 4, 5), sous-vues Phase 2 (`graph`, `coverage`, `conversation`) et modales dans `src/routes/deliberation/+page.svelte`.

### Résilience Document Engine face aux en-têtes HTTP volumineux (`UND_ERR_HEADERS_OVERFLOW`)
- **Passerelle Document Engine (`src/lib/server/projects/documentEngineBridge.ts`)** :
  - Détection explicite des erreurs de débordement d'en-têtes HTTP (`UND_ERR_HEADERS_OVERFLOW` / `HPE_HEADER_OVERFLOW` / `HeadersOverflowError`) lors de l'appel `fetch()` vers `/compile/*`, avec repli automatique sur `node:http` / `node:https` configuré avec un plafond `maxHeaderSize` de 256 Ko au lieu de masquer l'erreur sous `DocumentEngineUnavailableError`.
- **Tests (`tests/contract/document-engine-bridge.test.ts`)** :
  - Ajout d'un test de contrat simulant un débordement `UND_ERR_HEADERS_OVERFLOW` avec un en-tête `X-Render-Warnings` > 16 Ko et vérifiant la réussite du repli `node:http`.

### Refonte & Connecteurs derrière Nautobot (`#381`)

- **Connecteur de référence Sylva GitOps (`connectors/sylvaGitopsConnector.ts`, `connectors/sylvaBundleBuilder.ts`)** :
  - Lecture des objets Nautobot marqués `archinex_*` (REST paginé et GraphQL `_custom_field_data`), dés-scoping dynamique `<scope>--` et filtrage strict ignorant les objets non marqués, sans aucun import depuis `src/` ou `$lib/`.
  - Génération déterministe et assainie anti-secrets de `workload-clusters/<cluster>/values.yaml`, `workload-clusters/<cluster>/workload-cluster.yaml` (conforme au schéma `SylvaWorkloadCluster` et aux 15 Golden Rules OPA Rego) et `workloads/tenants/<tenant>/namespace.yaml`.
  - Remontée de preuve via le contrat de write-back `#399` (`realized_status`, `realized_revision`, `realized_by`, `evidence_ref` = URL de PR/MR) avec jeton dédié au moindre privilège (`NAUTOBOT_TOKEN_SYLVA_GITOPS_CONNECTOR`), en omettant `status` sur `tenancy.tenant`.
- **Parité multi-forges (`connectors/gitopsForgeAdapter.ts`)** : ajout des fournisseurs `github` et `gitlab` en plus de `forgejo` (`forgejo_pr` / `github_pr` / `gitlab_mr`) dans `GitopsForgeAdapter` et `buildWriteBackPayload`.
- **Kit de conformité `#399` (`connectors/complianceKit.ts`, `scripts/verify-connector-compliance.ts`)** : ajout de `wrapSylvaGitopsConnectorForCompliance` et support de `--connector all | gitops-forge | sylva-gitops` (`all` par défaut, 7/7 checks PASS pour les deux connecteurs).
- **Dépréciation de l'ouverture directe dans le cœur (`src/lib/server/edp/sylvaGitopsExport.ts`)** : conservation de `local_bundle` par défaut ; l'ouverture directe GitHub/GitLab est désormais bloquée par défaut avec `deprecationWarning` et `deprecatedDirectPushBlocked: true` sauf opt-in explicite (`allowDeprecatedDirectGitops: true` ou `SYLVA_ALLOW_DEPRECATED_DIRECT_GITOPS=1`).

### Contrat de write-back des connecteurs & kit de conformité (#399)
- **Schéma JSON versionné v1.0 & validation Ajv (`connectors/write-back-contract.v1.schema.json`, `src/lib/schemas/write-back-contract.v1.schema.json`, `connectors/writeBackContract.ts`, `src/lib/domain/edp/realizationStatus.ts`)** :
  - Publication du contrat Draft-07 (`additionalProperties: false`, champs obligatoires `schema_version`, `realized_status`, `realized_at`, `realized_revision`, `realized_by`, `evidence_ref`) et validation stricte côté connecteur (`validateWriteBackPayload`) et côté lecture Archinex (`validateWriteBackRecord`).
- **Garde stricte couverture & UI (`src/routes/api/projects/[projectId]/coverage/+server.ts`, `src/lib/server/edp/driftOverviewService.ts`, `src/lib/domain/coverageModel.ts`, `src/lib/components/deliberation/Phase5RealizationPanel.svelte`)** :
  - Réconciliation de la couverture via `getProjectRealizationCoverage` et `resolveCoveragePlannedObjectsForEdp` (suppression de la confiance au booléen brut `realizedProven` du JSON EDP).
  - Affichage explicite de l'état `Déclaré, non prouvé` (`declared_unproven`) dans `Phase5RealizationPanel.svelte`, alimenté en direct par `Phase5ConsolidationHub.svelte`.
- **Moindre privilège Nautobot & champs `realized_*` (`connectors/connectorAuth.ts`, `src/lib/domain/edp/fieldOwnership.ts`, `src/lib/server/edp/traceMarkers.ts`, `src/lib/server/edp/nautobotSync.ts`, `deploy/integrator-tools/seed-nautobot.py`)** :
  - Enregistrement idempotent des 5 champs personnalisés `realized_*` / `evidence_ref` (classification `realized` pour `evidence_ref`).
  - Résolution dédiée des jetons connecteurs (`NAUTOBOT_TOKEN_<CONNECTEUR>` / `NAUTOBOT_CONNECTOR_TOKENS`) refusant le jeton admin partagé, garde PATCH moindre privilège et sonde RBAC non destructive + seeding RBAC Nautobot.
- **Détection des connecteurs muets & configuration (`src/lib/domain/edp/realizationStatus.ts`, `src/lib/server/edp/reconciliationJob.ts`, `src/lib/components/deliberation/Phase5DriftView.svelte`)** :
  - Bascule vers `unverified` des objets bloqués en `staged`/`provisioning` ou absents de Nautobot au-delà de `connectorSilentDays`, rejet des `realized_at` malformés vers `declared_unproven`, réévaluation immédiate à la lecture et ajout du champ accessible `Silence connecteur (jours)`.
- **Kit de conformité exécutable (`connectors/complianceKit.ts`, `scripts/verify-connector-compliance.ts`, `npm run check:connector-compliance`)** :
  - Suite automatisée à 7 vérifications validée sur `GitopsForgeAdapter` et tests négatifs dans `tests/contract/connector-compliance-kit.test.ts`.

### Modifié
- **Schéma Prisma `Decision` & migration réversible (#387)** : ajout des colonnes dédiées `complianceStatus`, `complianceRationale`, `portability`, `decisionMode` et `fastTrackRationale` sur `Decision` ; `acceptedViolations` ne contient désormais strictement que les violations acceptées. Ajout du module et script de migration réversible `scripts/migrate-decision-metadata.ts` (`--up` / `--down` / `--dry-run`) testé sur copie de la base de démo.
- **Injection de dépendance & configuration explicite hors production (#387)** : suppression des branchements `process.env.VITEST` et `process.env.NODE_ENV === 'test'` dans `src/` (`ontologyClient.ts`, `hooks.server.ts`, `localLlmClient.ts`, `transport.ts`, `agentConfig.ts`) au profit d'options injectables et de variables de configuration explicites dans `vitest.config.ts`.
- **Documentation d'architecture (#387)** : ajout de [ADR-021](docs/adr/ADR-021-normalisation-colonnes-json-prisma.md) formalisant le plan incrémental de normalisation des colonnes JSON prioritaires (`dependsOn`, `requirementRefs`, `rejected`).

### Refactoring

- **Source de vérité unique relationnelle pour sujets, décisions et maturité (`#386`)** :
  - Suppression complète de la double vérité JSON (`overlayServerSubjects` et toute lecture/écriture `prisma.engagement` dans `src/`) au profit des tables relationnelles Prisma (`Project`, `ProjectMember`, `Subject`, `SubjectDraft`, `DialogueMessage`, `Statement`, `Decision`).
  - Centralisation du calcul de maturité dans `src/lib/server/projects/maturitySelector.ts` (adossé à `computeMaturity` et `buildUnifiedMaturitySnapshot`), câblé sur l'ensemble des services et routes `/api/projects/...` afin qu'aucune vue (`SubjectThreadHeader`, `MaturityStepper`, `ArbitrationPanel`, `DecisionSurveyCard`, `TelegraphicDraftView`, `MaturityBoardTable`, `SubjectConversationList`, `Phase3SubjectSelector`) ne puisse afficher de niveau divergent.
  - Alignement K16 : une décision enregistrée par un non-Lead sans affirmation reste au palier `L2_decomposed` (`awaitingReview: true`) jusqu'à validation par un pair habilité, y compris lors d'une révision postérieure à un `DECISION_ASSERTED`, avec garde non-rétrogradation sur `saveEngagementToDb`/`updateEngagementInDb`, calcul relationnel des sous-sujets dérivés (`derived_subjects_l1`), et cohérence Hub-cutover sur toutes les surfaces.
  - Mise à jour de `scripts/migrate-json-engagements.ts` (`scripts/migrate-engagement-ssot.ts`, incluant `variante_b` / `is_provisional`), `scripts/seed.ts` et `scripts/seed-demo.ts` (suppression de l'incohérence `L1_framed`/`L3_decided` dans la démo), avec suite d'intégration complète (`tests/integration/migrate-engagement-ssot.test.ts` et `tests/integration/maturity-ssot-transitions.test.ts`).

### Correctifs (#417)

- **Synchronisation ontologie Hub (`LLMOps`) & garde anti-vacuité** : resynchronisation de `tests/fixtures/edp/ontology_export.json` (114 entités, 225 triplets, 55 `rule_cards`) et ajout de `findLeavesWithOracleRulesWithoutProjections()` dans `src/lib/server/edp/refinementCoverage.ts` pour forcer `verdict: 'insufficient_input'` lorsqu'une feuille liée déclare des `oracle_rules` sans `projections` exploitable.
- **VRF OOB planifiée et preuve en dérive (`src/lib/server/edp/oobVrfReconciliation.ts`)** : création idempotente de la VRF OOB depuis `oob_segments`, rattachement `Interface.vrf` et `/api/ipam/vrf-prefix-assignments/` dans `nautobotSync.ts`, et détection de dérive VRF/interface/préfixe OOB dans `pullLiveInventoryFromNautobot()` et `reconcileProject()`.
- **Règle OAM sans accès direct hors bastion** : ajout de `deny_direct_oam_access_outside_bastion` (et garde `insufficient_inputs`) dans `edp/policies/multi_axis_refinement.rego` sur les chemins `access_paths` hydratés par `composeMultiAxisHydration()`.

### Cycle de vie de la dérive : EDP `stale`, notifications & résolutions humaines tracées (#378)
- **Caducité automatique (`stale`) & traçabilité (`DomainEvent`)** : tout `DriftFinding` ouvert de sévérité $\ge$ `high` marque désormais l'EDP associé `stale` avec un `staleReason` référençant le finding (sans altérer `content`, `policyHash` ni `revision`), émet les événements `EDP_MARKED_STALE` et `DRIFT_DETECTED`, et notifie le fil du sujet ainsi que les rôles responsables (`KbNotification`).
- **3 résolutions humaines tracées** : implémentation de **Remédier** (`remediated`), **Amender** (`amended` via `promoteSlotToDeliberationSubject` ou création contextualisée de sujet d'amendement, puis réhydratation de la nouvelle révision EDP et rétractation de l'EDP caduc) et **Déroger** (`waived` avec date d'expiration obligatoire `waiverExpiresAt`, préservation des dérogations actives et réouverture automatique à expiration via `reopenExpiredWaivedFindings`).
- **Invariants & Porte G4** : interdiction stricte de toute résolution ou réhydratation `llm-derived` ; la Porte G4 (`capitalizationDb.ts`) exige une décision validée par un humain et un EDP non `stale`/`retracted`.
- **API & UI** : endpoints `POST /api/projects/[projectId]/drift/[findingId]/resolve` et `/rehydrate`, enrichissement de `/workbench` (`driftAlerts`, `driftEvents`), actions *Remédier / Amender / Déroger / Réhydrater* dans `Phase5DriftView.svelte` et bandeau d'alerte dans `SubjectThreadView.svelte`.

### Montée de version Nautobot 2.2 → 3.2 & parité `IP-flow-mngt` (#454)
- **Stack Docker & Seed (`deploy/integrator-tools/compose.yml`, `seed-nautobot.py`, `tools.sh`)** :
  - Mise à niveau de `nautobot` et `nautobot-worker` vers `ghcr.io/nautobot/nautobot:3.2-py3.12` (migration PostgreSQL directe depuis `2.2.9` validée, `LocationType.content_types` et `Status["Planned"].content_types` configurés idempotemment, garde sur `Namespace`).
- **Adaptateur EDP Nautobot 3.x (`src/lib/server/edp/nautobotSync.ts`, `reconciliationJob.ts`, `nautobotPlannedExtract.ts`, `nautobot_planned_extract.graphql`)** :
  - Migration du module VPN vers l'application native `nautobot.vpn` 3.x (`vpn-phase-1-policies`, `vpn-phase-2-policies`, `vpn-profiles` + assignments Phase 1/2, `vpn-tunnels`) avec normalisation des chaînes VPN compactes et composées (`normalizeVpnEncryptionChoices`, `normalizeVpnDhGroupChoices`).
  - Ajout de `&depth=1` sur `getOrCreateByQuery`, `pullLiveInventoryFromNautobot` et `reconciliationJob.ts` pour résoudre les relations imbriquées (`{id, object_type, url}` à `depth=0`) sans faux positifs `ORPHAN_NO_TENANT` ni perte de statut/modèle, et comparaison `r750`/`dl380` à frontières de jeton.
  - Repli idempotent de création de `vlan-groups` projet (`vg-<scope>`) sans `location` lorsque `LocationType` rejette `ipam.vlangroup` en HTTP 400.
  - Correction de `ensureTraceCustomFields` (`/api/extras/custom-fields/?limit=200` compatible `STRICT_FILTERING = True`) et de la requête GraphQL (`status: ["Planned"]`, `vrfs { name }`, version `'3.2.0'`).
- **Tests & Documentation** :
  - Mise à jour des tests de contrat/intégration Nautobot 3.x (isolation VLAN group sans `location`, normalisation VPN, frontières `r750`/`dl380`), ajout des assertions de parité `IP-flow-mngt` (`POST /netbox/sync`) et mise à jour de `deploy/integrator-tools/README.md` et `docs/`.

### Added
- **Mode Turbo (peuplement rapide CMDB & HLD)** : Ajout du service `runTurboModeForProject` (`src/lib/server/turbo/turboAgent.ts`), de l'endpoint `POST /api/projects/:projectId/turbo` et du script CLI `npm run turbo:run -- --project-id <id>` (`scripts/turbo-agent.ts`) permettant d'automatiser les transitions L3 (`[TURBO-AUTO]`), l'homologation L4 (`L4_specified`), la synthèse EDP, l'hydratation Nautobot et l'export HLD.

### Validation de l'ADR-017 (Nautobot, point unique de réconciliation)
- **Documentation (`docs/adr/ADR-017-nautobot-point-unique-reconciliation.md`)** :
  - Passage du statut de l'ADR-017 de `Proposé` à `Accepté` (validation mainteneur du 2026-11-28, clôture de #375).
  - Formalisation des 5 décisions actées en §11 : Nautobot 2.2+ / migration 3.x (#454), hébergement des connecteurs dans `connectors/` (#411), installation idempotente des champs `archinex_*` (#376) et contrat `realized_*` (#399), seuil de sévérité déclenchant la caducité (`stale`, #378), maintien du jumeau numérique Sylva hors ligne CI et re-cadrage du registre d'état IMP V2 (#307) sur Nautobot.

### Ajouté
- **Export ARM 1.6 & synchronisation synchrone vers IP Flow Manager (`src/lib/server/edp/ipfmSync.ts`, `src/lib/server/edp/actions/hydrationAndSynthesis.ts`)** : lors de l'hydratation Phase 4 (`handleHydrateEdp`), Archinex génère désormais un manifeste ARM 1.6 canonique (sans clé réseau interdite G2) et le pousse vers `POST /catalog/import-manifest` d'IP Flow Manager tout en déclenchant le rafraîchissement Nautobot (`POST /netbox/sync`).
- **Supervision IPFM dans le header (`src/lib/components/IPFMStatusBadge.svelte`, `src/routes/api/ipfm/health/+server.ts`, `src/routes/+layout.svelte`)** : ajout d'IP Flow Manager dans le menu **Services techniques** du header d'Archinex avec contrôle de disponibilité temps réel.

### Correction du filtrage par tag Nautobot 2.x lors de la réconciliation et du pull live
- **Synchronisation & Réconciliation Nautobot (`src/lib/server/edp/nautobotSync.ts`, `src/lib/server/edp/reconciliationJob.ts`)** :
  - Remplacement du paramètre de filtre obsolète `&tag=` (Nautobot 1.x / NetBox, rejeté en HTTP 400 `Unknown filter field` sous Nautobot 2.x avec `STRICT_FILTERING = True`) par le filtre Nautobot 2.x `&tags=` via le helper mutualisé `resolveProjectTagFilter`.
  - Vérification préalable de l'existence du tag projet (`project-<scope>`) et de ses `content_types` dans `/api/extras/tags/` afin d'éviter un HTTP 400 (`Select a valid choice`) sur un projet jamais encore synchronisé ou sur un modèle non couvert, avec maintien de l'isolation côté client (préfixe de scope, marqueurs `archinex_*`, namespace / VLAN group).
  - Ajout de `ipam.vlan` et `ipam.ipaddress` aux `content_types` du tag d'isolation projet et rattachement du tag projet aux VLANs et adresses IP synchronisés.
- **Tests** :
  - Durcissement des mocks Nautobot dans `tests/contract/edp-nautobot-project-isolation.test.ts` et `tests/integration/reconciliation-job.test.ts` pour simuler `STRICT_FILTERING = True` (rejet HTTP 400 de `tag` singulier et de `tags` inconnus/hors `content_types`) et ajout de cas de non-régression dédiés.

### Correctif métriques ontologiques & comblement des écarts de couverture (P1)
- **Métriques documentaires (`scripts/generate-doc-metrics.mjs`, `docs/metrics.md`)** :
  - Prise en charge de `Object.values(raw.entities)` lorsque `raw.entities` est un dictionnaire URN → entité (format Hub 1.42) en plus du format tableau historique, et régénération de `docs/metrics.md` (6 concepts HLD, 45 axes, 63 feuilles, 207 triplets).
- **Tests & Couverture** :
  - Ajout des tests de contrat unitaires pour `connectors/writeBackContract.ts` (`tests/contract/write-back-contract.test.ts`).
  - Ajout des tests de contrat de rendu Svelte et contrôles Playwright pour `ComplianceCheckBanner.svelte` et `EditorialDiagramViewer.svelte` (`tests/contract/compliance-check-banner.test.ts`, `tests/contract/editorial-diagram-viewer.test.ts`, `tests/e2e/browser/deliberation-components-check.spec.ts`).
  - Ajout des tests de branches ciblés pour `src/lib/domain/rfpNarrativeAssembler.ts` (`tests/unit/rfp-narrative-assembler.test.ts`) et `src/lib/domain/edp/emergentColdStart.ts` (`tests/unit/emergent-cold-start.test.ts`).
  - Extension de `tests/contract/doc-links-and-metrics.test.ts` pour valider les deux formats `raw.entities` et la non-nullité des compteurs ontologiques.

### Documentation — Consolidation du Guide Utilisateur & alignement Hub 1.42
- **Retrait de `GUIDE.md` et consolidation de `USER_GUIDE.md` dans `docs/user-guide.md`** :
  - Suppression du fichier `GUIDE.md` hérité du boilerplate `template-app`.
  - Fusion complète de `USER_GUIDE.md` dans `docs/user-guide.md` (source unique de vérité) et ajout de la documentation des capacités **RFP War Room** (#442–#450 : Fast-Track G3, triage de sévérité et acquittement en lot des objections, vagues Q&R / errata CCTP, Cold Start ontologique pour briques émergentes, granularité CMDB `Planned-Capacity` vs `Planned-Allocated`, valorisation FinOps BOM / BPU, co-signature inter-lots et assembleur narratif RFP).
- **Alignement Hub LLMOps 1.42 (`docs/llmops-integration.md`, `docs/hub-parity.md`)** :
  - Mise à jour de `schema_version` vers `1.42` avec synthèse des évolutions `1.25` → `1.42` (chaîne déclarée K17 `1.35`, assertions signées EdDSA `1.37`/`1.39`, instantané de conformité `4.0` + `RequirementRef` `1.41`, ontologie fédératrice dans le contrat `1.42`).

### Added
- **Vagues Q&R Acheteur / Errata CCTP & Matrice de Conformité Contractuelle (#443)** : ajout de `src/lib/domain/rfpErrata.ts` permettant d'importer des vagues Q&R (`parseBuyerQaWaveCsv`), de propager automatiquement les amendements disruptifs (`modifies` / `withdraws`) via le moteur de rétractation causale `executeRetractionCascade` (rétrogradation `L3_decided` → `L2_decomposed` et marquage `stale` des EDP), et d'exporter la Matrice de Conformité Contractuelle Acheteur en CSV (compatible Excel) et Markdown.
- **Accompagnement du Cold Start ontologique pour briques émergentes (#444)** : ajout de `src/lib/domain/edp/emergentColdStart.ts` fournissant 5 archétypes TOGAF génériques (`EMERGENT_ARCHETYPES`), l'évaluation déterministe de 6 garde-fous transverses (`evaluateEmergentBaselineGuards`) sans écriture Rego manuelle pendant le RFP, et la génération automatique d'un candidat Porte G4 (`new_asset`) contenant le squelette ontologique pour LLMOps.
- **Moteur de valorisation BOM / BPU dynamique FinOps (#446)** : ajout de `src/lib/domain/edp/finopsBom.ts` calculant dynamiquement CAPEX, OPEX annuel, TCO, U de baie, puissance (kW) et jours-hommes d'intégration depuis l'inventaire hydraté et les profils du Jumeau Numérique Sylva (`computeDynamicBomFromHydration`, `compareTopologyProfilesBom`, `exportBomToBpuCsv`).
- **Co-signature d'interfaces inter-lots & Assembleur narratif du mémoire technique RFP (#448)** : ajout de `src/lib/domain/interLotCollaboration.ts` (contrats d'interface inter-lots avec double signature humaine par acteurs distincts et barrière de gel `evaluateInterLotCoSignatureGate`) et `src/lib/domain/rfpNarrativeAssembler.ts` (`assembleRfpTechnicalMemo` assemblant sans dérive documentaire les décisions scellées, la matrice de conformité Q&R, les co-signatures et la synthèse BOM FinOps).

### Added
- **Mode Fast-Track G3 (#442)** : possibilité d'arbitrer directement un sujet standard ou une hypothèse structurante (`fastTrack: true`, `fastTrackRationale` $\ge 10$ caractères) sans imposer une 2e option « homme de paille » ni une matrice multicritères complète (`MISSING_CRITERIA`, `INSUFFICIENT_OPTIONS`, `UNEVALUATED_OPTION` levés), tout en maintenant les barrières critiques (`MISSING_PROBLEM_STATEMENT`, `OPEN_OBJECTION` bloquante, `OPEN_BLOCKING_QUESTION`, `UNRESOLVED_VIOLATION` et contrôle KB fail-closed).
- **Qualification de sévérité & acquittement motivé en lot des objections (#445)** : distinction entre objections bloquantes (`blocking`) et consultatives (`advisory` émises en avertissement `ADVISORY_OBJECTION` non bloquant dans `computeMaturity`), et fonction `batchResolveObjections` (avec barre d'acquittement motivé en lot dans `PinnedObjections.svelte`) respectant la Règle du Silence.
- **Granularité CMDB Nautobot `Planned-Capacity` vs `Planned-Allocated` (#447)** : distinction dans `composeMultiAxisHydration`, `syncHydratedInventoryToNautobot` et `Phase4NautobotPlanPreview.svelte` entre le dimensionnement avant-vente RFP (`capacity_sizing` / `Planned-Capacity`, qui verrouille la topologie, les équipements et les interfaces tout en différant l'allocation des adresses IP/MAC nominales au LLD) et le paramétrage LLD (`lld_allocated` / `Planned-Allocated`).

### OOB et OAM : règles et vocabulaire du Hub, isolement comparé par rang (LLMOps#192, Archinex#417)
- **Isolement du plan OOB (`edp/policies/multi_axis_refinement.rego`, `refinementCoverage.ts`)** : nouvelle règle `deny_shared_oob_network` (fiche du Hub). L'inventaire hydraté porte `oob_segments` et le rattachement de chaque interface à sa VRF ; une interface de gestion hors de la VRF OOB dédiée, une VRF OOB qui porte une interface de données, ou une VRF absente sont des violations. Avant, rien ne vérifiait l'isolement du plan lui-même.
- **Niveau d'isolement comparé par rang** : le Hub porte une énumération ordonnée (`shared` < `segmented` < `strict` < `air-gap-logical` < `air-gap-physical`). `deny_weak_oam_isolation` et la règle ADR-015 du plan usager comparent par rang (plus isolé = conforme) au lieu de l'égalité de texte ; une exigence hors échelle est refusée à l'ingestion ; l'échelle entre dans l'empreinte compilée.
- **Bastion** : le paramètre de zone `proxy_required` devient `bastion_required` (hydratation, export GitOps Sylva, description des VRF poussées vers Nautobot : l'empreinte d'intention de ces objets change). « Proxy » désignait aussi le proxy de sortie DMZ.
- **Suppression de `ontology_pending_conflicts.json`** : les feuilles `oob` et `oam` n'ont plus qu'un seul jeu de règles, celui du Hub. Fixture resynchronisée.
- **Hors périmètre, à faire** : preuve en dérive de la VRF OOB dans Nautobot et création de la VRF en statut planifié ; règle d'absence d'accès direct à la zone OAM hors bastion (suppose de représenter les chemins d'accès) ; rattachement des URN de clauses aux contrôles de la base de connaissance.
- **D5, vocabulaire du bastion (commit séparable)** : `deny_unproxied_oam_access` devient `deny_oam_without_bastion_requirement` (la zone impose un bastion) et `deny_direct_oam_without_bastion` devient `deny_bastion_session_not_recorded` (ce que la règle vérifie : l'enregistrement des sessions du bastion). Le nom du bastion reste à confirmer par les experts.

### Durcissement de la suite de tests : couverture v8, tests par propriétés, bootstrap OPA et résumé CI (#394)
- **Bootstrap automatique `pretest` & OPA (`scripts/ensure-test-env.mjs`, `package.json`, `scripts/verify.mjs`, `vitest.config.ts`)** :
  - `npm test` et `npm run verify` fonctionnent désormais sur un clone propre sans étape manuelle préalable : installation automatique d'OPA v1.21.4 (avec vérification SHA-256) ou échec explicite et lisible, génération du client Prisma, création de `prisma/dev.db` si absent (`DATABASE_URL=file:./dev.db` par défaut dans `vitest.config.ts`) et `svelte-kit sync`.
- **Couverture v8 & comptage explicite des tests ignorés en CI (`vitest.config.ts`, `scripts/ci-test-summary.mjs`, `.github/workflows/verify.yml`)** :
  - Activation de `@vitest/coverage-v8` avec seuils progressifs sur `src/lib/domain/**`, publication du rapport en artefact CI (`vitest-coverage-report`) et affichage systématique dans `$GITHUB_STEP_SUMMARY` du nombre de tests passés, échoués et **ignorés** (par fichier).
- **Tests par propriétés (`fast-check`) & correction d'un bogue de rétractation (`tests/property/*.property.test.ts`, `src/lib/domain/retractation.ts`)** :
  - Ajout de 4 suites `fast-check` sur le DAG de rétractation causale, `computeMaturity`, l'unicité/bornes IPv4 (`refResolver`) et l'idempotence du push Nautobot (`traceMarkers` / `nautobotSync`).
  - Correction du faux positif préfixe dans `executeRetractionCascade` découvert par `fast-check` (`SUBJ-1` ne rétrograde plus `SUBJ-12`).
- **Playwright nocturne & tests comportementaux (`.github/workflows/playwright-nightly.yml`, `src/lib/domain/navigation.ts`, `tests/contract/*.test.ts`)** :
  - Ajout du workflow nocturne Playwright exécutant deux parcours complets avec LLM simulé (`USE_FAKE_LLMOPS=1`, `FAKE_LLM_DETERMINISTIC=1`).
  - Remplacement des tests de contrat qui lisaient le code source `.svelte`/`.ts` comme du texte par des tests de comportement (rendu SSR `svelte/server` et fonctions pures extraites dans `src/lib/domain/navigation.ts`).
- **Documentation (`docs/testing.md`)** :
  - Suppression de la contradiction sur l'exécution CI des tests live et documentation complète de la couverture, des tests par propriétés, du bootstrap clone propre et du workflow Playwright nocturne.

### Correctif du statut d'hydratation Nautobot lorsque l'instance est arrêtée
- **Client Nautobot (`src/lib/server/edp/nautobotSync.ts`)** :
  - Enregistrement explicite de l'erreur de connexion dans `errors` (`Nautobot injoignable (...)`) lors de l'échec du probe `/api/status/` dans `syncHydratedInventoryToNautobot` et `pullLiveInventoryFromNautobot`.
- **Endpoint EDP (`src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`)** :
  - Pour `action === 'hydrate'`, retourne `success: false`, `notificationType: 'warning'` et un message explicite (`Nautobot injoignable (...) — synchronisation SSoT non effectuée`) lorsque Nautobot est inaccessible ou en erreur partielle, au lieu d'un faux message de succès.
- **Atelier Phase 4 (`src/lib/components/deliberation/Phase4RefinementHub.svelte`)** :
  - Utilisation du niveau de notification `'warning'` dans `triggerEdpAction` lorsque `nautobotSynced === false` ou `notificationType === 'warning'`, et affichage d'un bandeau d'état persistant (`phase4-nautobot-sync-warning` / `phase4-nautobot-sync-ok`) dans le bloc d'hydratation LLD.
- **Tests** :
  - Ajout de `tests/contract/edp-nautobot-hydration-status.test.ts` couvrant l'indisponibilité Nautobot sur le client et l'API EDP.

### Documentation & Qualité (#395)
- **Modèle unique de parcours (`docs/concepts.md`)** : création de la page de référence unique pour les 5 phases d'un engagement (alignée sur l'IHM), les niveaux de maturité (`L0`–`L5`), les portes de gouvernance (`G3`–`G7`), les invariants constitutionnels et le glossaire ; `README.md`, `ARCHITECTURE.md` et `docs/user-guide.md` y renvoient.
- **Scission d'`ARCHITECTURE.md`** : séparation en vue d'ensemble (`ARCHITECTURE.md`, numérotation corrigée sans doublon), contrats détaillés par lot (`docs/architecture-contracts.md`) et feuille de route (`docs/roadmap.md`).
- **ADRs structurants (`docs/adr/`)** : ajout de `ADR-018` (Knowledge Hub souverain & découplage 3 tiers), `ADR-019` (oracles déterministes EDP sur OPA/Rego), `ADR-020` (politique fail-closed sans repli silencieux en production) et de l'index `docs/adr/README.md` (5 ADRs au total avec `ADR-016` et `ADR-017`).
- **Vérificateur de liens CI (`scripts/check-doc-links.mjs`)** : suppression de tous les liens absolus `file:///` et correction des chemins source cassés (`automationMarkers.ts`, `artifactProjections.ts`, `EdpCard.svelte`, `OntologyTripletsEditor.svelte`) ; intégration dans `npm run check:docs`, `npm run verify` et `.github/workflows/verify.yml`.
- **Métriques générées (`scripts/generate-doc-metrics.mjs` → `docs/metrics.md`)** : génération automatique des compteurs de tests Vitest/Playwright, règles OPA/Rego, ADRs et ontologie en remplacement des chiffres écrits à la main.
- **Démarrage rapide** : ajout du prérequis Open Policy Agent (OPA v1.21.4) et de ses scripts d'installation (`install-opa.sh` / `install-opa.ps1`) dans `README.md` et `docs/fresh-install.md`.

### Navigation à états par phase, i18n française cohérente, libellés normalisés et audit accessibilité (#393)
- **Stepper à états par phase (`src/lib/domain/phaseNavigation.ts`, `src/lib/components/deliberation/ProjectEngagementHeader.svelte`)** :
  - Chaque phase (Phase 1 à Phase 5) calcule et affiche un état explicite (`not_started` / `in_progress` / `ready` / `blocked`) assorti d'une infobulle explicative et d'un `aria-label` décrivant la raison.
  - Ajout d'une « Prochaine action » unique (`data-testid="next-action-cta"`) guidant l'utilisateur vers l'étape recommandée, avec allègement visuel des outils secondaires (`Assistant Exigences`, `Architecture Lockée`).
- **Cohérence linguistique française (`src/app.html`, `src/lib/i18n.ts`, `src/lib/stores/i18n.svelte.ts`, `src/routes/+layout.svelte`, `src/routes/login/+page.svelte`, `src/routes/api/auth/login/+server.ts`, `src/lib/components/ThemeSelector.svelte`, `src/lib/locales/fr-FR.json`)** :
  - Retrait du sélecteur de langue (`LanguageSwitcher`) et verrouillage de l'interface en français (`fr-FR`, `<html lang="fr">`).
  - Traduction complète de la page `/login`, des messages d'erreur de `/api/auth/login` et des libellés de repli de la navigation.
- **Normalisation des noms générés (`src/lib/domain/edp/resourceNaming.ts`, `src/lib/server/edp/refinementCoverage.ts`, `src/lib/domain/edp/refResolver.ts`, `src/lib/server/edp/sylvaGitopsExport.ts`)** :
  - Suppression des doubles tirets (`--`, ex. `srv--proposes-89-01` → `srv-proposes-89-01`) et garantie d'identifiants propres pour les hôtes, clusters et règles.
- **Tests, Accessibilité & CI (`tests/contract/issue393-ux-navigation-i18n-naming.test.ts`, `tests/e2e/browser/accessibility.spec.ts`, `playwright.a11y.config.ts`, `.github/workflows/verify.yml`, `docs/testing.md`)** :
  - Ajout de la suite d'audit `axe-core` autonome (`npm run test:a11y`) couvrant `/login`, `/`, `/deliberation` (Tableau, Phase 2, Phase 4, Phase 5), `/kb/dashboard`, `/kb/reviews` et le viewport mobile 390 px, intégrée au workflow CI `verify.yml`.

### Découpage modulaire du client LLMOps, de la route EDP et de SubjectThreadView (#396)
- **Routes & service EDP (`src/lib/server/edp/actions/`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/`)** :
  - Extraction de toute la logique métier dans une couche service testable validée par Zod (`schemas.ts`, `context.ts`, `getEdpState.ts`, `validateAndChallenge.ts`, `bindingActions.ts`, `axisScopeActions.ts`, `hydrationAndSynthesis.ts`, `verificationAndExport.ts`).
  - Création de 11 endpoints dédiés par action (`/edp/validate`, `/edp/challenge`, `/edp/bind-aspect`, `/edp/unratify`, `/edp/dismiss-axis`, `/edp/restore-axis`, `/edp/hydrate`, `/edp/synthesize`, `/edp/verify`, `/edp/simulate-drift`, `/edp/export-sylva-gitops`) ; la route `/edp/+server.ts` (44 lignes) délègue via une table de dispatch typée sans aucune chaîne `if (action === ...)`.
  - Remplacement des chaînes `if (action === ...)` restantes dans les routes API (`ontology`, `llmops`, `catalog`, `cascade/actions`) par des tables de handlers typées.
- **Client LLMOps (`src/lib/server/llmops/`)** :
  - Découpage de `client.ts` en une couche transport avec négociation de version (`transport.ts`, `X-Hub-Contract-Version`) et 6 modules de domaine (`domains/doctrine.ts`, `frameworks.ts`, `knowledge.ts`, `knowledgeAdmin.ts`, `evaluations.ts`, `engagements.ts`), composés par la façade `LLMOpsClient` à 100 % rétrocompatible.
  - Ajout du contrat OpenAPI du Hub (`contract/hub-openapi.json`) et du générateur de types déterministe (`scripts/generate-llmops-types.mjs` / `npm run llmops:gen-types`).
- **Vue délibération (`src/lib/components/deliberation/thread/`)** :
  - Extraction des sous-composants `SubjectThreadHeader.svelte`, `SubjectDiscussionPane.svelte`, `SubjectMatrixPane.svelte`, `SubjectDoctrinePane.svelte` et `SubjectCascadePane.svelte` depuis `SubjectThreadView.svelte`.
- **Garde-fou lint, tests & documentation** :
  - Ajout de `scripts/check-file-size.mjs` (`npm run lint:size`, intégré à `npm run verify`) : erreur bloquante sur toute route serveur > 300 lignes ou contenant une chaîne `if (action === ...)`, avertissement sur les fichiers `src/` > 600 lignes.
  - Ajout de `tests/contract/issue396-modularization.test.ts` et mise à jour de `ARCHITECTURE.md`.

- **Source projet du graphe de réconciliation — Modèle (Hub) × Instances (Projet) (#414)** :
  - Séparation formelle entre le **modèle** porté par la feuille d'ontologie (`hydration_template.reconciliation_model` : classes requises, relations référentielles, standards normatifs, zéro identifiant concret) et les **instances** fournies par le projet (`lldOverrides.reconciliationInstances` / `composeReconciliationGraph(..., { instances })`). Le fragment historique `hydration_template.reconciliation_graph` reste accepté pour la compatibilité et les fixtures de test.
  - Validation d'intégrité stricte (`validateReconciliationInstances` / `ReconciliationIntegrityError`) vérifiant l'unicité des identifiants (par classe et inter-nœuds), la présence et la résolution de `pivot_tenant_id`, les classes requises par le modèle et la résolution de toutes les références (`tenant_ref`, extrémités des liens, tunnels, bonds de médiation, contrats SLA).
  - Garde anti-vacuité (`insufficient_input`) dans `evaluateMultiAxisOracle()` et `edp/policies/multi_axis_refinement.rego` : un projet sans instance lié à une feuille exigeant un graphe de réconciliation n'obtient jamais `compliant` par vacuité ; `insufficient_input` bloque également le scellement `architecture.lock` et l'export GitOps.
  - Contrat JSON Schema (`src/lib/schemas/reconciliation-graph.schema.json`) et documentation complète avec exemple hors télécom (Santé / HDS) dans `docs/edp/reconciliation-graph-contract.md`.

### Feuille de route réordonnée, gel des connecteurs directs et recadrage du positionnement (#397)
- **Documentation d'architecture (`ARCHITECTURE.md` §16)** :
  - Réécriture complète de la section §16 selon l'ordre de priorité : P0 sécurité/intégrité → épique « Décision éclairée » (#373) → réconciliation Nautobot (#372 : tranche minimale puis cadre des connecteurs) → cœur Archinex couverture & visuels (#400, en parallèle) → généralisation (#374) → extensions aval derrière Nautobot (gelées).
  - Formalisation de la politique de gel des connecteurs directs et des appels d'écriture directe vers les outils d'implémentation jusqu'à mise en production de la tranche minimale Nautobot sur un projet réel, avec renvoi au re-cadrage des issues #351–#358 (ADR-017 / #375).
  - Ajout de la gouvernance par **revue trimestrielle du périmètre** avec liste fermée « Dans le périmètre / Hors périmètre » et reclassement des anciens Horizons 1 à 3 (retrait des formulations de « preuve mathématique »).
- **Positionnement et promesses (`README.md`)** :
  - Clarification du positionnement comme **couche d'assurance de décision**, de l'hydratation comme **interface** avec garanties explicites sur la provenance (`défaut` / `catalogue` / `réel`), et de Nautobot comme unique point de réconciliation bidirectionnel.
  - Reformulation des promesses (« énoncés arbitrés et traçables », « traçabilité vérifiable », « une annotation n'est pas une preuve ») et alignement du diagramme de boucle fermée.

### Relocalisation des 6 adaptateurs Port/Adapter hors du cœur d'Archinex (#411)
- **Connecteurs derrière Nautobot (`connectors/`)** :
  - Relocalisation des 6 adaptateurs (`batfishAdapter.ts`, `openbaoAdapter.ts`, `keycloakAdapter.ts`, `ociSupplyChainAdapter.ts`, `ddiDnsAdapter.ts`, `gitopsForgeAdapter.ts`) et de `adapterTypes.ts` hors de `src/lib/server/edp/adapters/` vers `connectors/`, sans aucun import depuis `src/`.
  - Ajout du contrat de write-back Nautobot (`connectors/writeBackContract.ts`, aligné #399) et implémentation sur le socle GitOps Forgejo (`GitopsForgeAdapter.buildWriteBackPayload` / `reportRealizationToNautobot`).
- **Modules neutres conservés dans le cœur (`src/lib/server/edp/`)** :
  - Déplacement de `sanitizeManifests` et `transformSylvaManifestsToRefinedInput` vers `src/lib/server/edp/manifestSanitizer.ts`.
  - Déplacement de l'extraction GraphQL en lecture seule vers `src/lib/server/edp/nautobotPlannedExtract.ts` (+ `nautobot_planned_extract.graphql`), avec paramétrage de `$site_slug: [String]` (suppression du site par défaut codé en dur).
  - Suppression complète du répertoire `src/lib/server/edp/adapters/`.
- **Tests & Documentation** :
  - Migration des suites `tests/contract/edp-sylva-stack-adapters.test.ts` et `tests/integration/edp-sylva-docker-stack.test.ts` vers `connectors/`, avec ajout des tests de contrat du write-back et de l'invariant d'isolation de `src/`.
  - Publication du tableau de classement des 6 adaptateurs dans `docs/edp/connectors-classification.md`, `docs/adr/ADR-017-nautobot-point-unique-reconciliation.md`, `connectors/README.md` et mise à jour de `ARCHITECTURE.md` et `docs/edp/integrator-guide.md`.

### Recentrage Archinex : délibération, complétude de couverture et justification visuelle (#400, #401, #402, #403, #404, #405)
- **Modèle unique de complétude de couverture (`src/lib/domain/coverageModel.ts`, `GET /api/projects/[projectId]/coverage`)** :
  - Calcul déterministe et monotone des 6 étapes de couverture (`non qualifiée` → `qualifiée` → `rattachée` → `décidée` → `planifiée` → `réalisée prouvée`) avec dénominateurs explicites ventilés par criticité, domaine et sujet.
  - Renommage de `coverageRate` en `extractionCharCoverage` dans `src/lib/domain/rfpExtractionReport.ts` et `RfpExtractionVerification.svelte`.
  - Garde-fou de scellement dans `POST /api/projects/[projectId]/subjects/[subjectId]/freeze` (refus HTTP 409 si une exigence bloquante n'est pas décidée sans acceptation tracée, ou en cas d'évacuation sans motif) et synchronisation avec la RTM exportée (`src/lib/domain/traceability.ts`).
- **Vue de couverture visuelle (`CoverageMatrixView.svelte`, `src/lib/domain/coverageExport.ts`)** :
  - Matrice exigences × étapes accessible (icône + texte, clavier, repli liste 390 px), filtres, regroupements, fenêtrage performant pour 1 000+ exigences, fraîcheur de réconciliation Nautobot et exports SVG / PNG / CSV.
- **Carte de décision sur un seul écran (`DecisionCard.svelte`, `src/lib/domain/decisionCard.ts`)** :
  - Synthèse déterministe de ce que l'arbitre signe (sources, contraintes KB avec distinction `non vérifié` / `inconnu` / `brouillon`, matrice thermique options × critères, arguments humain/agent, écarts acceptés, plan dry-run Nautobot) avec exports SVG, Markdown et impression.
- **Schémas dérivés d'un modèle de décision unique (`src/lib/domain/decisionDiagramModel.ts`)** :
  - Projections Mermaid, Structurizr DSL, C4X DSL et Graphe d'impact générées d'un modèle unique avec provenance obligatoire par élément, liens cliquables vers la source, empreinte anti-dérive et validation syntaxique CI. Retrait du diagramme de scénario codé en dur dans `src/lib/domain/artifactProjections.ts`.
- **Recentrage Phases 4 et 5 (`Phase4RefinementHub.svelte`, `Phase4NautobotPlanPreview.svelte`, `Phase4DriftDemoDrawer.svelte`, `Phase5ConsolidationHub.svelte`, `Phase5RealizationPanel.svelte`)** :
  - Phase 4 recentrée sur l'intention et le plan dry-run Nautobot (retrait des actions d'hydratation multi-outils et raccourcis directs, lien unique vers Nautobot, simulateur de dérive isolé dans un tiroir de démonstration replié).
  - Phase 5 enrichie d'une vue en lecture seule de la réalisation Nautobot (`Planifié`, `Réalisé prouvé`, `Non vérifié`) avec actions limitées à *Remédier / Amender / Déroger*.
- **Tests & Documentation** :
  - Ajout de `docs/concepts.md`, mise à jour de `USER_GUIDE.md` et `docs/user-guide.md`, et ajout des suites de contrat `coverage-model.test.ts`, `coverage-matrix-view.test.ts`, `decision-card.test.ts`, `decision-diagram-model.test.ts` et `phase4-phase5-refocus.test.ts`.

### Fiabilisation du vérificateur, réserves de couverture au scellement, provenance Oracle OPA et import unifié des sujets (#384, #385, #380, #58)
- **Verdict structuré du vérificateur (`src/lib/server/agents/verifier.ts`, `src/lib/domain/maturityRules.ts`, `src/lib/domain/maturityCriteria.ts`, `prisma/schema.prisma`, `src/lib/server/projects/debateDb.ts`)** (#384) :
  - Ajout de la colonne `Argument.verdict` (`compliant` | `violates` | `not_applicable` | `unknown`) et suppression de la propriété fantôme `violationDetected`.
  - Le blocage `UNRESOLVED_VIOLATION` s'appuie uniquement sur le verdict structuré `violates` (et sur `checkOption` validé) ; un verdict `unknown` ou absent émet un avertissement `VERIFICATION_VERDICT_UNKNOWN` et ne vaut jamais « conforme ».
  - En cas de sortie JSON invalide ou de modèle hors ligne, `runVerifierAgentWithStatus` renvoie un état `not_evaluated` sans fabriquer d'argument fictif.
- **Réserves de couverture réglementaire au scellement (`src/lib/domain/options.ts`, `src/lib/server/projects/arbitrationDb.ts`, `src/lib/domain/freezeExport.ts`, `src/lib/server/edp/decisionSlotRegistry.ts`, `src/lib/domain/bundleAssembly.ts`, `src/lib/domain/complianceMatrix.ts`)** (#385) :
  - Enregistrement des `coverageReserves` sur `Decision.complianceCheck` lors de l'arbitrage, et report systématique dans le dossier HLD (`bundleAssembly`) et la matrice RTM (`complianceMatrix`).
  - Refus du scellement (`canFreezeSection` avec `COVERAGE_RESERVE_UNACCEPTED` et `generateArchitectureLockManifest`) si un référentiel applicable est `missing` ou `unknown` sans acceptation explicite tracée.
  - Alignement de `ARCHITECTURE.md` §3 sur la règle réelle (alerte à l'arbitrage, opposable au scellement).
- **Provenance du verdict Oracle OPA et garde Phase 4 (`src/lib/server/edp/refinementCoverage.ts`, `src/lib/server/edp/decisionSlotRegistry.ts`, `src/lib/components/deliberation/Phase4RefinementHub.svelte`)** (#380) :
  - Ajout de `source` (`defaults` | `catalogue` | `inventaire_reel`), `evaluatedAt` et `ontologyRevision` sur `MultiAxisOracleEvaluationResult`.
  - Refus de `generateArchitectureLockManifest` lorsque `source === 'defaults'` (simulation non opposable).
  - En Phase 4, affichage d'un bandeau « Mode Exploration / Simulation » et du libellé « SIMULATION, NON OPPOSABLE » (jamais « CONFORME ») avant `L3_decided` ou sur `defaults`, avec désactivation des actions opposables de ratification avant `L3_decided`.
  - Correction du nommage généré des hôtes/clusters via `sanitizeHostnameSegment` (élimine les doubles tirets tels que `srv--proposes-89-01`).
- **Import unifié des sujets (`src/lib/domain/engagements.ts`, `src/lib/components/deliberation/CorpusAppropriationHub.svelte`)** (#58) :
  - Préservation de `coveredClauseRefs` même sans `requirementAudit` (passe directe / dépouillement clause par clause).
  - Chemin d'import commun `buildImportedSubjects` préservant `problemStatement`, `expertQuestions`, `proposal`, `nature` et `dependsOn`, avec identifiants de sujets uniques préfixés par le projet (`generateProjectScopedSubjectId`).
- **Tests** :
  - Ajout de `tests/contract/issues-384-385-380-58.test.ts` et mise à jour des suites `verifier-agent.test.ts`, `maturity-rules.test.ts`, `maturity-criteria.test.ts` et `wave1-semantic-matching.test.ts`.

### Réconciliation périodique Nautobot & Vue « Dérive » (#379)

- **Job de réconciliation périodique par projet** (`src/lib/server/edp/reconciliationJob.ts`, modèles Prisma `ProjectReconciliationState` et `ReconciliationRun`) : intervalle et seuil de péremption configurables, verrou atomique anti-concurrence, idempotence stricte avec auto-résolution des écarts disparus, reprise après panne Nautobot en conservant `lastSuccessAt`.
- **Distinction stricte « Non vérifié » vs « Aucune dérive »** (`src/lib/domain/edp/driftMetrics.ts`) : une panne Nautobot, une absence de réconciliation ou une donnée périmée produit systématiquement l'état `unverified` (jamais vert).
- **État de réalisation (#399) et socle de couverture (#402)** (`src/lib/domain/edp/realizationStatus.ts`, `getProjectRealizationCoverage`) : lecture et validation des preuves `realized_revision` + `evidence_ref` (`planifié`, `réalisé prouvé`, `déclaré non prouvé`, `non vérifié`).
- **Vue « Dérive » & pastille d'en-tête** (`Phase5DriftView.svelte`, `ProjectEngagementHeader.svelte`, API `GET /api/projects/[projectId]/drift` et `POST /api/projects/[projectId]/drift/reconcile`) : indicateurs (sévérités, âge, délai moyen de détection/résolution, ratio hors décision), décisions `stale`, ancienneté de dernière réconciliation, liens directs vers les objets Nautobot, et test d'accessibilité `axe-core` (`tests/e2e/browser/drift-view-a11y.spec.ts`).

### L'ontologie vient du Knowledge Hub : fixture générée, extensions de projet, oracle OPA corrigé (LLMOps#192, #417)
- **Fixture d'ontologie (`tests/fixtures/edp/ontology_export.json`, `scripts/sync-ontology-fixture.mjs`)** : n'est plus écrite à la main ; copie générée de l'export du Hub (114 entités, 205 triplets), avec fichier de provenance et empreinte. Test de provenance hors-ligne (retouche à la main) et en ligne dans `hub-live` (fixture périmée si le Hub change). Doc : `docs/edp/ontology-source.md`.
- **Extensions de projet (`ontologyClient.ts`, `OntologyProjectOverlay`)** : la donnée de projet (identifiants `REQ-…`, graphe de réconciliation du scénario) n'est plus dans l'ontologie commune ; elle se déclare dans un fichier appliqué par-dessus (`ARCHINEX_ONTOLOGY_PROJECT_OVERLAY`), fusion explicite, `$replace`, erreur si l'entité ciblée a disparu du Hub. Les écarts de doctrine non tranchés (`oob`, `oam`) sont isolés dans un fichier à part.
- **Oracle OPA (`edp/policies/multi_axis_refinement.rego`)** : `get_clause_urn` et `get_req_id` plantaient (`eval_conflict_error`, donc `opa_runtime_error` et verdict « violated » pour tout projet) dès qu'une feuille cite plusieurs clauses, cas normal des feuilles du Hub. Sélection déterministe du premier élément.
- **Raffinement (`refinementCoverage.ts`)** : une feuille n'est plus liée automatiquement sur un simple mot de son titre (libellé éditorial du Hub) mais sur un mot-clé, un lien fort ou un standard par défaut.
- **Démo et tests** : les liaisons d'ontologie lisent la révision courante du catalogue au lieu de figer des numéros.

### Finalisation des Vues Éditoriales SVG & Directeur Éditorial LLM (#421, #423, #424, #427)
- Ajout de la vue **Architecture Delta** (`Before · Changes · After` sur grille `4px` synchronisée, stabilité des coordonnées `unchanged` et registre central `ADDED/REMOVED/CHANGED/MOVED/REWIRED`, #421), intégrée en parallèle de Mermaid dans `ImpactGraphExplorer.svelte`.
- Ajout des vues de délibération & conformité KB (#423) : **Traces KB Appariées** (avec marqueur de 1re divergence et distinction explicite de `UNVERIFIED`), **Couches Compensatoires** (avec risque résiduel explicite), **Matrice Thermique de Décision** pondérée et **Radar Multi-Critères** (`decisionRadar.ts`), intégrées dans `ArtifactRegenerationHub.svelte`.
- Ajout de 3 vues complémentaires à forte valeur ajoutée : **Cycle de Vie de Maturité L0–L5** (`lifecyclePhaseMap.ts`, patron §9 avec bande d'interruption/reprise et issues terminales), **Séquence d'Homologation & Déploiement** (`deploymentSequenceSvg.ts`, avec fragment combiné `ALT`), et **Grille d'Unités de Couverture** (`coverageUnitGrid.ts`, 1 tuile cliquable = 1 exigence pour les dossiers denses).
- Ajout du **Directeur Éditorial assisté par LLM** (`editorialRecommenderAgent.ts` + endpoint authentifié `POST /api/projects/[projectId]/subjects/[subjectId]/editorial-recommendations`, #427) avec validation stricte des `focalId` et repli déterministe automatique.
- Enrichissement des vérificateurs CI (`verifyArchitectureDeltaSvg`, `verifyRequirementTraceabilitySvg`) et de l'empaquetage HLD (`buildEditorialHldPackage`, #424).

### Vues Éditoriales SVG Déterministes (Pilote `diagram-design` — #418, #419, #420, #422)
- Ajout du moteur de rendu SVG éditorial déterministe `src/lib/domain/editorialSvg/` (grille stricte `4px`, zéro ombre, connecteurs orthogonaux à coudes arrondis, rôles de couleurs WCAG AA ≥ 4.5:1 en thèmes `light`, `dark` et `full-editorial`, contrat d'accessibilité `role="img"` + `<title>`/`<desc>`, et les 4 Cadrans d'adaptation `Size` / `Detail` / `Audience` / `Skin` avec *Fidelity Ledger*).
- Implémentation de deux vues pilotes déterministes : **Décomposition en blocs traçables (TOGAF)** avec attributs `data-block-*` et export sidecar `.registry.json`, et **Traçabilité Exigences × Conception × Preuve** avec contrat explicite `data-trace-missing="true"` pour tout maillon absent.
- Ajout d'un **Directeur Éditorial** déterministe (`recommender.ts`) qui évalue les signaux disponibles sur le sujet pour recommander les vues les plus pertinentes.
- Ajout du composant `EditorialDiagramViewer.svelte` (inspection interactive de la provenance au clic, export `.svg` / `.html` hors-ligne / `.registry.json`) intégré dans un onglet **« Vues Éditoriales (SVG) »** en parallèle de Mermaid dans `ArtifactRegenerationHub.svelte`.
- Ajout des vérificateurs CI de géométrie (`4px`, connecteurs orthogonaux), contraste WCAG AA, accessibilité SVG et intégrité du registre `.registry.json` (`tests/unit/editorial-svg.test.ts`).

### Marquage de traçabilité `archinex_*` et push Nautobot idempotent, avec simulation (#376)
- **Marquage (`src/lib/server/edp/traceMarkers.ts`, `nautobotSync.ts`)** :
  - Chaque objet de la tranche minimale (Tenant, Device, Prefix, VLAN, IP) porte `archinex_project`, `archinex_subject_id`, `archinex_decision_id`, `archinex_decision_revision`, `archinex_clause_refs` et l'empreinte d'intention `archinex_intent_hash` (`v1:<sha256>` sur les seuls champs d'intention). Champs personnalisés créés de façon idempotente (`ensureTraceCustomFields`).
  - La route EDP (`action: "hydrate"`) fournit projet, sujet, décision et révision.
- **Push idempotent** : même intention = aucune écriture (création en Planned, `noop`, `update` des seuls champs d'intention). Un objet **non marqué** n'est jamais modifié, supprimé ni rattaché à des interfaces ou IP (adoption seulement sur demande, `adoptUnmarked`). Archinex ne supprime jamais d'objet.
- **Corrections** : types de site fusionnés avec l'existant au lieu d'être remplacés par une liste fixe ; IP primaire et objets de support réécrits seulement s'ils diffèrent.
- **Simulation** : `dryRun` n'envoie aucune écriture et renvoie `plan` et `planSummary` (`nautobotSyncSummary`).
- **Dérive (`driftService.ts`)** : les empreintes `v1:` se comparent champ par champ ; la comparaison de résumé complet (qui inclut identifiant et statut) ne s'applique plus qu'aux anciennes empreintes.
- **Registre (`fieldOwnership.ts`)** : `primary_ip4` / `primary_ip6` sont de l'intention tant qu'Archinex calcule l'adresse.
- **Tests & Documentation** : ajout de `tests/contract/trace-markers-idempotent-push.test.ts` (11 tests, Nautobot simulé à état) et de `docs/edp/nautobot-trace-markers.md`.

### Suppression du mode expérimental EDP : le sous-système est toujours actif
- **Code (`edpRepository.ts`, route `.../edp/+server.ts`, `deliberation/+page.server.ts`, `+page.svelte`, `ProjectEngagementHeader.svelte`, `EdpCard.svelte`)** :
  - Suppression du drapeau `ARCHINEX_EXPERIMENTAL_EDP`, de `isEdpFeatureEnabled`, de `FeatureDisabledError`, de la propriété `isExperimentalEnabled` et du paramètre `?edp=0|1`.
  - Les onglets Phase 4 et Phase 5, la route API EDP et le dépôt EDP sont désormais **toujours disponibles**, y compris en production (auparavant masqués ou inactifs en production sans le drapeau). Retrait du badge « EXPÉRIMENTAL » de la carte EDP.
- **Tests** : `edp-ontology-and-persistence`, `edp-palier-5`, `edp-ui-integration`, `phase5-header-and-pillars` adaptés ; un test vérifie l'absence de toute référence au drapeau.
- **Documentation** : `USER_GUIDE.md` §13, `ARCHITECTURE.md` §12, `docs/edp/evaluation-plan.md`, exemple de workflow, amendement de l'ADR-016 (condition « feature flag » caduque).

### Propriété des champs Nautobot et cycle de vie des statuts : le push ne régresse plus la réalité (#398)
- **Domaine (`src/lib/domain/edp/fieldOwnership.ts`)** :
  - Registre déclaratif versionné de propriété des champs (intention / réalisé / opérationnel) pour la tranche minimale (Tenant, Device, Prefix, VLAN, IP) ; champ ou type inconnu = opérationnel ; `archinex_*` = intention, `realized_*` = réalisé.
  - Table des statuts et des transitions autorisées par acteur (Archinex : création en `planned` et mise hors service décidée ; connecteur : progression, panne, retrait) ; évaluation d'un statut observé (`progress` / `regression` / `unexpected`).
  - `guardIntentPush` : sur un objet existant, seuls les champs d'intention sont réécrits.
- **Nautobot (`nautobotSync.ts`, `driftService.ts`)** :
  - **Correction** : un nouveau push ne renvoie plus `status: Planned` ni de champ réalisé sur un objet existant (il faisait régresser un équipement déjà promu par un connecteur).
  - **Correction** : une progression légitime (ex. `planned` → `active`) n'est plus signalée comme écart `attribute_mismatch` ; un recul ou une panne reste `status_regression` ; un statut inconnu reste signalé.
  - `isStatusRegression` délègue au registre (définition unique).
- **Hypothèses de portée** : tranche minimale seule couverte ; `tags` et `custom_fields` sont traités comme des métadonnées d'intention (une balise ajoutée par un tiers est écrasée au prochain push) ; `comments` d'un équipement porte l'intention OOB/PDU.
- **Tests & Documentation** : ajout de `tests/contract/field-ownership.test.ts` (16 tests, dont deux qui échouent sans le correctif) et de `docs/edp/field-ownership.md`.

### ADR-017 : Nautobot, point unique de réconciliation bidirectionnelle (#375)
- **Documentation (`docs/adr/ADR-017-nautobot-point-unique-reconciliation.md`, `ARCHITECTURE.md` §12, §13, §15, §16)** :
  - Nouvel ADR (statut : proposé) : règles de décision, tranche minimale et types d'écart, liste fermée hors périmètre, sécurité, répartition des responsabilités, emplacement des oracles, dégradation si Nautobot est indisponible.
  - Tableau « outil → alimentation depuis Nautobot → code » et classement des composants existants (adaptateurs non câblés, export GitOps direct, jumeau numérique, registre d'état IMP V2) ; sort des issues #351 à #358 ; questions ouvertes pour les mainteneurs.
  - Renvois vers l'ADR depuis `ARCHITECTURE.md`.

### Hydratation générique : plus aucun scénario de projet codé en dur dans `src/` (#388, #389)
- **Graphe de réconciliation (`src/lib/server/edp/reconciliationGraph.ts`, `refinementCoverage.ts`)** :
  - Le graphe (organisations partenaires, nœuds, liens, tunnels, flux, contrats) est désormais composé à partir de `hydration_template.reconciliation_graph` des feuilles d'ontologie liées ; il est **vide** quand aucune feuille liée n'en déclare (nouveau champ `sources`).
  - Les données du scénario d'exemple migrent dans la fixture `tests/fixtures/edp/ontology_export.json`.
  - Les surcharges de simulation de dérive (`s6aDirectBypassDea`, `orphanPartnerTenant`) s'appliquent de façon générique (retrait du dernier bond obligatoire ; retrait de l'organisation partenaire et de ses contrats).
- **Nautobot (`nautobotSync.ts`)** :
  - Fournisseur, type de circuit, VLAN, rôle et objets VPN dérivés des données du graphe (`vpnObjectLogicalNames`) ; plus de tenant pivot, de nom de fournisseur ni de clause codés en dur ; détection de dérive fondée sur les bonds de médiation déclarés par le flux.
  - **Changement de noms** : les objets VPN sont nommés à partir de l'identifiant du tunnel (`ike-prop-<tunnel>`, `ipsec-prop-<tunnel>`, `vpn-prof-<tunnel>`), le fournisseur `provider-<tenant pivot>`, le type de circuit `Interco-WAN`, le rôle `mediation-core-cnf`. Les objets déjà créés sous les anciens noms ne seront plus retrouvés.
- **Export GitOps, jumeau, interface (`sylvaGitopsExport.ts`, `sylvaTwin.ts`, `Phase4RefinementHub.svelte`, `SubjectThreadView.svelte`, `engagements.ts`, `RfpShredderDialog.svelte`)** : `reconciliation_pivot` émis seulement s'il existe ; libellés et identifiants génériques ; panneau « graphe de réconciliation » masqué quand il est vide.
- **Contrôle de couplage (`scripts/check-scenario-coupling.mjs`, `.scenario-coupling-denylist`, `.scenario-coupling-exceptions`)** : nouvelle porte, intégrée à `npm run check:denylist` et à `npm run verify` ; hors commentaires ; dérogations déclarées avec raison et issue, et rejet des dérogations obsolètes.
- **Tests & Documentation** : ajout de `tests/contract/hydration-generalization.test.ts` (deux scénarios sans rapport, projet sans graphe, absence de fuite) et `tests/contract/scenario-coupling-guard.test.ts` ; mise à jour de `tests/contract/edp-horizon1-gitops-diffsync-vpn.test.ts` pour les noms dérivés.

### Feuille de route recentrée : Nautobot point unique de réconciliation, Archinex sur la délibération (#397)
- **Documentation (`ARCHITECTURE.md` §16, `README.md`)** :
  - Ajout d'une orientation révisée (Nautobot seul point de réconciliation bidirectionnel, connecteurs derrière Nautobot, gel des connecteurs directs, ordre de réalisation).
  - Ajout d'une section « Positionnement » et remplacement de la formulation « preuve mathématique » par « traçabilité vérifiable ».

### Sécurité API : refus par défaut sur `/api/**` et isolation des vues anonymes (#391)
- **Hook serveur (`src/hooks.server.ts`)** :
  - Remplacement de la liste d'inclusion partielle par une politique de **refus par défaut (401)** sur l'ensemble de `/api/**`, avec liste blanche explicite minimale (`/api/auth/*`, `/api/invite/accept`, `/api/invite/activate`).
  - Les routes `/api/engagements`, `/api/corpus`, `/api/llmops`, `/api/projects/*/events`, `/api/invite` racine et `/api/webhooks/nautobot` (non encore signé HMAC, #377) répondent désormais `401` sans session.
- **Contrôle d'accès projet (`src/lib/server/projects/projectAccess.ts`, `src/routes/api/**`)** :
  - Ajout de `getAccessibleProjectIds(session)` comme source de vérité unique alignée sur `authorizeProjectAccess`.
  - Application de `authorizeProjectAccess` sur `engagements`, `engagements/[id]`, `engagements/[id]/export-bundle`, `corpus` (lecture/écriture), `frugality-opportunities`, `invite`, `projects` et sur 100 % des handlers (`GET`, `POST`, `PATCH`, `PUT`, `DELETE`) sous `/api/projects/[projectId]/**` (dont `events`).
  - Protection de `/api/llmops` par session, rôle valide et contrôle d'accès projet sur le paramètre `engagement`, sans relayer le jeton de service à un anonyme.
- **Isolation SSR & en-tête (`src/routes/+page.server.ts`, `src/routes/+page.svelte`, `src/routes/+layout.svelte`, `src/lib/stores/deliberationStore.svelte.ts`)** :
  - Aucune donnée de projet, d'engagement ou de corpus n'est renvoyée dans le HTML servi à un visiteur anonyme ; la pilule d'engagement actif et le menu Services sont masqués sans session.
- **Tests de contrat (`tests/contract/api-default-deny.test.ts`)** :
  - Énumération automatique de tous les `+server.ts` sous `src/routes/api/**` vérifiant le `401` anonyme hors liste blanche, la couverture intégrale de `authorizeProjectAccess` sur `/api/projects/[projectId]/**` et l'absence de fuite projet sur `/` et `+layout.server.ts`.

### Détection de dérive typée (`DriftFinding`) et webhook Nautobot authentifié par HMAC (#377)
- **Persistance Prisma (`prisma/schema.prisma`)** :
  - Ajout des modèles `DriftFinding` (`drift_findings`), `WebhookEventReceipt` (`webhook_event_receipts`) et `EdpOracleVerdict` (`edp_oracle_verdicts`) pour persister les écarts typés (`missing`, `unexpected`, `attribute_mismatch`, `status_regression`), l'idempotence webhook par identifiant d'événement et les verdicts oracle à côté de l'EDP sans jamais modifier l'intention figée.
- **Service de dérive et authentification HMAC (`src/lib/server/edp/driftTypes.ts`, `driftService.ts`, `nautobotWebhookAuth.ts`, `nautobotWebhookProcessor.ts`, `nautobotSync.ts`)** :
  - Comparaison générique entre l'intention figée (EDP, `intent_hash`) et l'état Nautobot observé, avec distinction explicite des objets non marqués `archinex_*` (`outOfDecision: true`).
  - Vérification cryptographique HMAC (SHA-512 / SHA-256 en temps constant) par secret de projet (`strategy.nautobot.webhookSecret` ou variable d'environnement par projet), échec fermé en `401` sans effet de bord.
  - Enrichissement de `pullLiveInventoryFromNautobot` avec `findings: DriftFindingDraft[]` typés en plus de `detectedDrifts`.
- **Route Webhook & Garde Hooks (`src/routes/api/webhooks/nautobot/+server.ts`, `src/hooks.server.ts`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`)** :
  - Ajout du préfixe `/api/webhooks/` aux exigences d'authentification (`requiresWebhookSignature` / `requiresAuthentication`), réponse rapide (`202 Accepted`) avec évaluation oracle asynchrone, suppression complète du couplage S6a et des `catch` silencieux (remontée journal + `500` sur erreur de persistance).
- **Tests & Documentation** :
  - Ajout de `tests/integration/nautobot-drift-webhook.test.ts`, extension du test d'énumération dans `tests/contract/actor-from-session.test.ts` et mise à jour de `ARCHITECTURE.md`.

### Correctif KPI « NaN » sur le tableau de bord de délibération (#392)
- **Normalisation unifiée serveur → store (`src/lib/domain/maturityBoard.ts`, `src/lib/server/engagementsDb.ts`, `src/lib/stores/deliberationStore.svelte.ts`)** :
  - Ajout du mapper typé `normalizeMaturitySubject` / `normalizeMaturitySubjects` et de `toSafeCount` pour convertir de façon homogène les sujets issus du serveur (clés camelCase Prisma `unlocksCount`/`blockingCount` ou objets JSON partiels) en `MaturitySubject` canoniques avec compteurs finis garantis.
  - Application systématique de la normalisation à la lecture DB (`mapPrismaToEngagementProfile`, `overlayServerSubjects`) et à la frontière du store (`initFromDb`, `switchEngagement`), ainsi que de valeurs par défaut sûres dans `totalUnlocks`, `totalBlocking`, `sortMaturityBoard`, `resolveSubjectArbitration` et `retractation.ts`.
- **Garde d'affichage & seed démo (`src/lib/components/deliberation/DeliberationDashboardKpis.svelte`, `scripts/seed-demo.ts`)** :
  - Garde `Number.isFinite` sur l'affichage des KPI `totalUnlocks` et `totalBlocking` pour prévenir tout affichage `NaN`.
  - Complétion des champs de maturité par défaut sur le sujet de démonstration dans `scripts/seed-demo.ts`.
- **Tests** :
  - Ajout de `tests/contract/deliberation-kpi-subject-normalization.test.ts` couvrant la normalisation camelCase/partielle, le calcul des agrégats du store et la garde d'affichage KPI.

### Plafonnement épistémique des arguments `llm-derived` (invariant `verified × llm-derived`)
- **Domaine & Persistance (`src/lib/domain/debate.ts`, `src/lib/server/projects/debateDb.ts`, `src/lib/server/prismaFactory.ts`, `src/lib/server/agents/verifier.ts`)** :
  - Ajout de `capArgumentConfidence` (`LLM_DERIVED_MAX_CONFIDENCE = 'designed'`) et rejet explicite de la combinaison `confidence='verified'` × `productionMode='llm-derived'` dans `validateArgument`.
  - Plafonnement automatique à `designed` avec avertissement journalisé (`console.warn`) dans `createArgument` lorsqu'un agent (`llm-derived`) retourne `confidence: 'verified'`.
  - Ajout d'un garde-fou Prisma (`$extends`) dans `createPrismaClient` bloquant tout contournement direct (`create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `upsert`) de l'invariant `verified × llm-derived` sur `Argument`.
  - Alignement du prompt système de `verifier.ts` afin de ne plus demander `"confidence": "verified"` au modèle.
- **Tests & Documentation** :
  - Ajout de `tests/contract/epistemic-argument-confidence.test.ts` couvrant le domaine, le plafonnement + journalisation dans `createArgument` et le garde-fou Prisma.
  - Mise à jour de `ARCHITECTURE.md` (§2) précisant que l'invariant `verified × llm-derived` couvre à la fois les énoncés et les arguments.

### Vérification réglementaire KB en échec fermé et trace opposable sur la décision (#382)
- **Persistance et contrôle fail-closed (`prisma/schema.prisma`, `src/lib/server/compliance/complianceService.ts`, `src/lib/server/projects/arbitrationDb.ts`, `src/lib/schemas/decisionApiSchemas.ts`)** :
  - Ajout du bloc `complianceCheck` persisté sur `Decision` (`status: checked | partial | not_checked`, `hubRevision`, `checkedAt`, `unassessedRuleIds[]`, `frameworks[]`, `derogation?`).
  - Passage en **échec fermé (fail-closed)** lors de l'arbitrage (Porte G3) : si le Hub KB est injoignable (`not_checked`) ou laisse des règles applicables non évaluées (`partial`), `recordArbitrationDecision` refuse la décision (`COMPLIANCE_CHECK_INCOMPLETE`) sauf dérogation explicite motivée de l'arbitre (`complianceCheckDerogation`).
- **Traçabilité dans le dossier scellé et la matrice de conformité (`src/lib/domain/engagementBundle.ts`, `src/lib/domain/bundleAssembly.ts`, `src/lib/domain/bundleVerifier.ts`, `src/lib/domain/complianceMatrix.ts`, `src/lib/server/bundleExportService.ts`)** :
  - Export de `compliance_check` sur les décisions du bundle (conforme au schéma 1.1) et génération d'une lacune dédiée « Vérification KB incomplète » lorsque le statut est `not_checked` ou `partial`.
  - Classement automatique en `Provisional` dans la matrice de conformité (Markdown et CSV) avec signalement explicite « Vérification KB incomplète » et motif de dérogation.
- **Interface utilisateur d'arbitrage (`src/lib/components/deliberation/ComplianceCheckBanner.svelte`, `ArbitrationPanel.svelte`, `OptionsMatrix.svelte`, `DecisionSurveyCard.svelte`)** :
  - Affichage de l'état de la vérification KB **avant** de trancher avec distinction explicite entre « Hub KB non connecté » et « Hub KB connecté · aucune violation », et saisie guidée de la dérogation explicite motivée.
- **Tests & Documentation** :
  - Extension de `tests/integration/rfp-to-decision.test.ts` et `tests/contract/compliance-matrix.test.ts`, et mise à jour de `ARCHITECTURE.md` et `USER_GUIDE.md`.

### Corrigé
- **Critère L2 → L3 « Vérificateur d’architecture passé » en multi-options (`src/lib/domain/maturityCriteria.ts`, `src/lib/server/projects/maturityCriteriaService.ts`, `src/lib/components/deliberation/SubjectThreadView.svelte`)** :
  - Une non-conformité détectée par `@verifier` sur une option concurrente (ou rejetée) ne bloque plus le passage au vert du critère tant qu'au moins une option candidate vérifiée est conforme (et que l'option retenue, lorsqu'une décision existe, ne présente pas de violation ouverte).

### Corrigé
- **Critère L2 → L3 « Vérificateur d’architecture passé » (`src/lib/domain/maturityCriteria.ts`, `src/lib/server/projects/maturityCriteriaService.ts`)** : introduction du prédicat partagé `hasVerifierPassed()` afin qu'un constat `verification` conforme (`resolution: 'open'`) valide bien le critère, tandis qu'une violation/non-conformité ouverte le maintient bloqué jusqu'à résolution (`answered` ou `accepted_risk`).
- **Résolution des non-conformités dans le fil (`src/lib/components/deliberation/SubjectMessageBubble.svelte`)** : affichage des actions de clôture / acceptation de risque sur les constats `verification` signalant une non-conformité.
- **Agents interactifs de délibération (`src/lib/server/agents/verifier.ts`, `proposer.ts`, `challenger.ts`, `synthesizer.ts`, `agentConfig.ts`, `debateOrchestrator.ts`)** :
  - Délai dédié `INTERACTIVE_AGENT_TIMEOUT_MS` (2 min par défaut, surchargeable par variable d'environnement) et `effort: 'medium'` pour éviter les attentes silencieuses prolongées.
  - Bascule sur le repli déterministe lorsque le filtrage `optionId`/`kbRefs` vide les résultats LLM (au lieu de renvoyer silencieusement `[]`), avec résolution tolérante de `optionId` par titre d'option.
  - Enrichissement du contexte doctrinal avec les règles locales du `CorpusDocument` si LLMOps ne remonte aucune règle.
- **Retour UI et garde-fous (`src/lib/components/deliberation/MaturityStepper.svelte`, `SubjectThreadView.svelte`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/debate/+server.ts`)** :
  - État de chargement (spinner + bouton désactivé) sur les boutons d'action agent du stepper L2 → L3.
  - Timeout client (`AbortController`), garde de changement de sujet, notification d'avertissement explicite si 0 constat est produit, et correction de `actor.userId` (`sessionUser?.id` au lieu de `'current-user'`).

### Corrigé
- **Diagnostic `OntologyClient` (`src/lib/server/edp/ontologyClient.ts`)** : inclut désormais `err.message` dans le log de repli lorsqu'un service distant répond en erreur sur le port `8000`.
- **Test `sylva-digital-twin.test.ts`** : normalisation `\r\n` → `\n` pour la compatibilité Windows.

### Corrigé
- **Port hôte `sushy-emulator` (`deploy/integrator-tools/compose.yml`, `.github/workflows/twin-ci.yml`)** : déplacement du port hôte `8000` (qui entrait en conflit avec le Knowledge Hub LLMOps sur `http://127.0.0.1:8000`) vers `8001` (`127.0.0.1:8001:8000`), avec mise à jour de `tools.ps1`, `tools.sh`, `README.md`, `USER_GUIDE.md` et `tests/contract/edp-integrator-tools-docker.test.ts`.

### Corrigé
- **Port DNS hôte Technitium (`deploy/integrator-tools/compose.yml`)** : déplacement du port hôte `5353` (réservé par mDNS sous Windows) vers `15353` (UDP et TCP).

### Ajouté
- **Commande `reset-nautobot` (`deploy/integrator-tools/tools.ps1`, `tools.sh`)** : réinitialise uniquement la base PostgreSQL de Nautobot (`nautobot-db-data`) et relance les migrations avec le superuser/token par défaut pour obtenir une base vierge prête à ré-hydrater sans toucher aux autres conteneurs.

### Correctif du rendu des fragments HLD en phase 3 (`Cannot read properties of undefined (reading 'replace')`)
- **Chargement du fragment HLD (`src/lib/server/projects/hldFragmentDb.ts`)** :
  - Propagation de `axisUrn` (avec repli sur `slotId` / `urn` / `axisTitle`) et des métadonnées associées lors du mapping des `decisionSlots` et `ontologyAxes` issus de `refinementCoverage` de l'EDP.
- **Projections Mermaid & Rendu Markdown (`src/lib/domain/artifactProjections.ts`, `src/lib/domain/hldFragment.ts`)** :
  - Sécurisation de `safeMmdId`, de la clé d'axe dans `buildMultiAxisTargetArchitectureDiagram`, de `cell()` et de `decision.rationale` contre les valeurs `undefined` ou `null`.
- **Tests** :
  - Ajout d'un test de non-régression dans `tests/contract/hld-fragment.test.ts`.

### Ajouts
- **Connecteurs Port/Adapter de la stack Sylva (`src/lib/server/edp/adapters/`)** (#362) :
  - `batfishAdapter.ts` (#353) : soumission de snapshots réseau et vérification d'atteignabilité / ACL (`buildBatfishOpaInput`).
  - `openbaoAdapter.ts` (#354) : validation et provisionnement des montages/chemins KV v2 et des rôles PKI X.509.
  - `keycloakAdapter.ts` (#357) : validation et provisionnement des realms, clients OIDC, rôles et groupes via l'API Admin.
  - `ociSupplyChainAdapter.ts` (#355) : vérification d'artefacts OCI / signatures Cosign sur Zot et scan CVE via `trivy server`.
  - `ddiDnsAdapter.ts` (#352) : vérification et réservation de zones DNS et d'enregistrements FQDN sur Technitium DNS.
  - `gitopsForgeAdapter.ts` (#356) : création de branche, push du bundle `sylvaGitopsExport.ts` et ouverture de PR sur Forgejo.
  - Mode dégradé propre (`mode: 'degraded'`, `reachable: false`) lorsque les services Docker sont hors-ligne, avec suite de tests contractuels et d'intégration (`SYLVA_STACK_LIVE=1`).

### Ajouté
- **Écosystème Docker Sylva dans `deploy/integrator-tools/compose.yml`** : ajout des services conteneurisés légers pour compléter l'environnement local d'intégration EDP :
  - **OpenBao** (`:8200`, `#354`) pour la validation des secrets et profils PKI X.509 ;
  - **Keycloak** (`:8085`, `#357`) pour la fédération OIDC / IAM ;
  - **Zot** (`:5000`) et **Trivy Server** (`:4954`, `#355`) pour le registre OCI compatible Cosign/ORAS et le scan CVE/SBOM ;
  - **Technitium DNS Server** (`:5380` / DNS `:5353`, `#352`) pour le service DDI/DNS programmable ;
  - **Forgejo** (`:3001` / SSH `:2222`, `#356`) pour l'automatisation GitOps locale.
- Mise à jour de `deploy/integrator-tools/tools.ps1`, `deploy/integrator-tools/tools.sh`, `deploy/integrator-tools/README.md` et des tests de contrat `tests/contract/edp-integrator-tools-docker.test.ts`.

### Isolation multi-projets & configuration par projet pour Nautobot 2.x SSoT
- **Configuration par projet (`src/lib/domain/engagements.ts`)** :
  - Ajout de `ProjectNautobotConfig` sur `ProjectStrategy.nautobot` (`url`, `token`, `isolationPrefix`, `isolateByProject`).
- **Isolation logique & résolution de scope (`src/lib/server/edp/nautobotSync.ts`)** :
  - Ajout de `resolveProjectNautobotOptions`, `normalizeProjectScope`, `scopedNautobotName`, `unscopeNautobotName`, `belongsToProjectScope` et `projectTagName`.
  - Lorsque `projectScope` est actif (par défaut sur une instance Nautobot partagée), `syncHydratedInventoryToNautobot` isole les objets par projet (`Namespace` IPAM `archinex-<scope>`, `VLANGroup` `vg-<scope>`, tag `project-<scope>`, préfixage `<scope>--` des Tenants, Circuits, VRFs, Devices et objets VPN) et `pullLiveInventoryFromNautobot` filtre et dépréfixe les objets du projet sans fuite entre projets.
- **Endpoints EDP & Webhook (`src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`, `src/routes/api/webhooks/nautobot/+server.ts`)** :
  - Résolution automatique des options Nautobot du projet avant les appels push/pull.
- **Tests & Documentation** :
  - Ajout de `tests/contract/edp-nautobot-project-isolation.test.ts` et mise à jour de `ARCHITECTURE.md` et `USER_GUIDE.md`.

### Allégement visuel de l'en-tête global et du workbench de délibération
- **Workbench de délibération (`MaturityStepper.svelte`, `SubjectThreadView.svelte`)** :
  - Repli par défaut de la timeline de critères `MaturityStepper` (`initialExpanded = false`) avec compteur synthétique `Critères (X/Y)` pour libérer l'espace de lecture.
  - Passage par défaut de `SubjectThreadView` en mode onglets pleine largeur (`isSplitView = false`), la vue split côte-à-côte restant accessible via le bouton dédié.
- **En-têtes et services techniques (`+layout.svelte`, `ProjectEngagementHeader.svelte`)** :
  - Suppression de la répétition du titre d'engagement dans `ProjectEngagementHeader` (déjà affiché dans la pilule globale).
  - Regroupement des badges techniques `LLMOps` et `DocEngine` sous un indicateur compact « Services » dans l'en-tête global.
- **Tests** :
  - Mise à jour des tests de contrat dans `tests/contract/deliberation-conversation.test.ts` et `tests/contract/deliberation-header-refactor.test.ts`.

### Added
- **Représentation C4X (`.c4x` / blocs Markdown ` ```c4x `)** : ajout du générateur pur TypeScript sans dépendance externe (`src/lib/domain/c4xDsl.ts`, licence MIT) projetant le modèle C4 partagé avec Structurizr DSL, avec support optionnel des métadonnées épistémiques (`%% @meta`) et des indices de positionnement (`$x`, `$y`).
- **Sous-onglet C4X dans `ArtifactRegenerationHub.svelte`** : intégration d'un sélecteur `C4X (.c4x / Markdown)` / `Structurizr DSL (.dsl)` dans l'onglet C4, avec aperçu graphique via `MermaidViewer`, copie en bloc Markdown ` ```c4x ` et téléchargement `.c4x`.
- **Export Bundle & Snapshots scellés** : ajout de la projection `c4x` dans `SubjectProjections`, `BundleArchitectureProjections`, `bundleAssembly.ts` et `FrozenSnapshot.projections` (sans modification des empreintes `sealSha256` existantes).

### Continuité Bout-en-Bout RFP → HLD → LLD Pré-Hydraté en Statut `"planned"` & Cohérence Inter-Objets (#344, #345, #346, #347, #348)
- **Continuité Phase 1 → Phase 2 / Phase 5 (#345)** :
  - `deriveProjectHydrationContextFromEntries()` et `loadProjectHydrationContextFromDb()` préservent désormais les exigences évacuées (`disposition === 'evacuated'`) et détectent les capacités émergentes (`detectEmergentCapabilityNeed`).
  - `CorpusAppropriationHub.svelte` et `deliberationStore.addMaturitySubject()` conservent l'intégralité des propositions d'options/critères (`proposal`), `problemStatement`, `nature` et le graphe de dépendances `dependsOn` ; la spécification détaillée L4 (`detailedSpec`) est persistée dans `TelegraphicDraft`.
  - Synchronisation bidirectionnelle entre `Engagement.statements` et la table relationnelle `prisma.statement` (`saveEngagementToDb` et `overlayServerSubjects`).
  - `promoteSlotToDeliberationSubject()` matérialise le `Subject` et ses `Option`s candidates dans Prisma et `LiveArchitectureLockView.svelte` expose un bouton de promotion Type 1 (`↗ Promouvoir en Sujet`).
- **Unification du Statut `"planned"` & Contexte Prisma Phase 4 (#346)** :
  - `EntityLifecycleStatus` supporte `'planned'` ; `nautobotSync.ts` synchronise VLANs, préfixes et adresses IP en statut `Planned`.
  - `loadSubjectContext` dans `GET/POST /api/projects/[projectId]/subjects/[subjectId]/edp` lit les colonnes Prisma réelles (`sectionRef`, `problemStatement`, option retenue via `retainedOptionId`, `statements` et `requirementRefs`) et injecte `structuredFacts` dans `computeRefinementCoverage`.
  - `composeMultiAxisHydration()` alloue des adresses IPv4 distinctes par nœud Bare-Metal pré-hydraté, résout les composants sur l'ensemble des datacenters (`resolved_components_by_dc`) et propage les références d'exigences du sujet dans `satisfied_clauses`.
- **Unicité IPv4 Inter-Composants, Intégrité Référentielle & CiliumNetworkPolicy (#347)** :
  - `createEmergentLogicalComponent()` dérive un offset IPv4 déterministe par nom de composant et `verifyResolvedIpUniqueness()` vérifie l'absence de collision IPv4 sur l'ensemble du catalogue résolu.
  - Ajout des groupes `ext-mme-lot3` et `secgw-lot1` et des règles `S6a` (`SCTP/3868`) sur `core-network` ; extension de `verifyCatalogDanglingReferences()` aux références `svmRef`, `ref(component:*)` et segments `LogicalInterfaces`.
  - `buildSylvaTenantWorkloadManifests()` enrichit les `CiliumNetworkPolicy` avec les annotations `archinex.io/from` et `archinex.io/to` ainsi que les sélecteurs `toEndpoints` et `endpointSelector`.
- **Convergence HLD Serveur, Document Engine & Dossier Scellé (#348)** :
  - `loadHldFragment()` et `buildHldFragment()` intègrent les énoncés actifs, les emplacements de décision de l'EDP et les composants logiques du projet dans les diagrammes Mermaid d'architecture cible et de séquence.
  - `GET /api/projects/[projectId]/hld-document-engine` injecte automatiquement `transverseEnrichment` (`components`, `ratifiedSlots`, `architectureLock`) dans `compileDossierWithDocumentEngine()`, et `exportEngagementBundle()` enrichit le dossier scellé avec les composants logiques actifs du projet.

### Correctif de ratification en Phase 5 sans `coverageInput` explicite
- **API Decision Slots (`src/routes/api/projects/[projectId]/decision-slots/+server.ts`)** :
  - Hydratation automatique du contexte projet depuis Prisma (`loadProjectHydrationContextFromDb`) dans `POST` lorsque `body.coverageInput` est absent (parité avec `GET`), évitant l'erreur « Aucun emplacement éligible à la ratification en lot n’a été trouvé. » lors de la ratification unitaire ou en lot depuis la Vue Architecture Lockée.
- **Tests** :
  - Ajout de `tests/contract/decision-slots-post-hydration.test.ts` couvrant la ratification unitaire, la ratification en lot et la révocation sans `coverageInput`.

### Hydratation sémantique Prisma → Phase 5 & affichage des composants résolus en Phase 4
- **Pont Prisma → Phase 5 par matching sémantique (`src/lib/server/edp/projectHydrationContext.ts`, `src/lib/server/similarity/togafSemanticResolver.ts`, `src/routes/api/projects/[projectId]/decision-slots/+server.ts`, `src/routes/api/projects/[projectId]/catalog/+server.ts`, `src/lib/domain/edp/togafTaxonomy.ts`)** :
  - Ajout de `matchAllBuildingBlocksSemantically` et `loadProjectHydrationContextFromDb` pour agréger automatiquement les exigences, sujets et énoncés du projet et hydrater les blocs TOGAF pertinents dès la Phase 5.
- **Interface Phase 4 (`src/lib/components/deliberation/Phase4RefinementHub.svelte`)** :
  - Affichage dédié des composants applicatifs et logiques hydratés (`resolved_components`) ciblés par les axes du sujet.
- **Tests** :
  - Extension de `tests/contract/edp-architecture-view-hydration-scope.test.ts` (matching sémantique + repli lexical).

### Portée stricte d'hydratation des vues Phase 5 et de la vue d'architecture lockée
- **Catalogue projet & instanciation ontologique (`src/lib/domain/edp/componentCatalog.ts`, `src/lib/server/edp/componentCatalogRepository.ts`)** :
  - `loadProjectComponentCatalog` démarre désormais un projet vierge avec `components: []` (opt-in) au lieu d'injecter l'intégralité de `DEFAULT_COMPONENT_CATALOG`.
  - `instantiateCatalogFromOntologyBindings` applique un filtrage strict : seuls les composants liés aux `boundUrns`, leurs dépendances transitives (`dependsOn`, `vault-cluster`, `pki-ca`, `siem-soc`) et les composants marqués comme propres au projet (`emergent-slot` / `projectScoped`) sont retenus (avec option `preserveBaseCatalog` pour les catalogues projet déjà persistés).
- **Vues Phase 5 & Architecture Lockée (`src/lib/server/edp/decisionSlotRegistry.ts`, `src/routes/api/projects/[projectId]/catalog/+server.ts`, `src/lib/components/deliberation/Phase5ConsolidationHub.svelte`, `src/lib/components/deliberation/LiveArchitectureLockView.svelte`)** :
  - `GET /api/projects/[projectId]/catalog` hydrate la topologie, les scénarios What-If et le Jumeau Sylva à partir des composants actifs du projet et expose un paramètre `includeReferenceCatalog=true` (désactivé par défaut).
  - `buildLiveArchitectureLockSnapshot` marque chaque composant avec `isHydratedInProject` et l'UI Phase 5 / Architecture Lockée masque par défaut les composants tiers non hydratés avec un bouton de bascule explicite.
- **Tests** :
  - Ajout de `tests/contract/edp-architecture-view-hydration-scope.test.ts`.

### Ergonomie Délibération : Graphe d'Impact en Phase 5 & Assistant Exigences centré
- **En-tête Projet (`ProjectEngagementHeader.svelte`) & Phase 5 (`Phase5ConsolidationHub.svelte`)** :
  - Déplacement de la vue **Graphe d'Impact & Décisions (What-If)** hors du niveau 1 de l'en-tête projet vers une section dédiée `#phase5-impact-graph` dans **Phase 5 · Consolidation**, avec bouton d'accès rapide dans l'en-tête de la Phase 5 (la route URL `?mode=graph` reste supportée pour rétrocompatibilité).
  - Positionnement du déclencheur du chatbot au centre de l'en-tête, entre l'échelle Projet (Niveau 1) et l'échelle Sujet (Niveau 2), et renommage de « Exigences » / « Quick-Ask Exigences » en **« Assistant Exigences »** (`RequirementsQuickAskModal.svelte`) avec sous-titre précisant son périmètre (clauses RFP/CCTP et citations `[clauseRef]`).
- **Tests** :
  - Mise à jour de `tests/contract/phase5-header-and-pillars.test.ts`.

### Vagues 2 et 3 — Remplacement des matchs syntaxiques RFP, Doctrine, Knowledge Graph & UI (#332, #333) et câblage complet #331
- **Chaînon manquant #331 (`src/lib/domain/hldFragment.ts`, `src/lib/server/projects/hldFragmentDb.ts`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/projection-pattern/+server.ts`, `src/lib/stores/deliberationStore.svelte.ts`)** :
  - Appel de `resolveProjectionPatternSemantically()` dans `loadHldFragment()` et via le endpoint `GET/POST .../projection-pattern` consommé par `deliberationStore.fetchDecisionContext()`, afin de propager `context.resolvedPattern` jusqu'à `generateTargetArchitectureDiagram()`.
- **Vague 2 — RFP, Doctrine & Knowledge Graph (`src/lib/domain/rfpConfrontation.ts`, `src/lib/server/similarity/rfpSemanticClassifier.ts`, `src/lib/server/llm/rfpFactorizer.ts`, `src/lib/server/doctrine/doctrineService.ts`, `src/lib/server/similarity/knowledgeGraphSemanticMatcher.ts`)** :
  - Généralisation de `computeKeywordOverlap()` par extraction générique de termes discriminants (suppression de la liste statique biaisée télécom) et centralisation de `inferLotFromText()`.
  - Ajout de `classifyClauseCriticalitySemantically()`, `classifyArchitectRoleSemantically()`, `inferLotSemantically()` et `confrontClausesSemantically()` basés sur `SemanticAnchorClassifier` et `matchEntitiesSemantically()`.
  - Ajout de `doctrineService.detectRecallsFromRulesAsync()` et `matchKnowledgeAssetsSemantically()` par comparateur cosinus sur embeddings.
- **Vague 3 — Composants Svelte & Helpers partagés (`src/lib/domain/clauseMatching.ts`, `DomainsPicker.svelte`, `SubjectProblemCard.svelte`, `SubjectConversationList.svelte`, `SubjectMessageBubble.svelte`, `SplitSubjectDialog.svelte`, `RfpFactorizationReview.svelte`)** :
  - Mutualisation de `matchClausesToSubject()` et `isDomainInPack()` avec motifs bornés (`\b...\b`), suppression de la duplication de `inferLotFromText()`, et support des `semanticTags` sur les bulles de débat.
- **Tests** :
  - Ajout de `tests/contract/wave2-3-semantic-matching.test.ts`.

### Uniformisation des rôles (`admin` vs `lead_architect`) et séparation auteur/arbitre sur les objections
- **Résolution du rôle projet (`src/lib/server/projects/actorHelper.ts`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/arguments/[argumentId]/resolve/+server.ts`, `src/lib/components/deliberation/DeliberationWorkbench.svelte`)** :
  - `resolveProjectActor` résout désormais systématiquement le rôle du membre sur le projet (`participants` / `project_members`), même lorsque son rôle global de session est `admin`.
  - Côté UI, `DeliberationWorkbench.svelte` priorise le rôle projet (`deliberationStore.currentRole`) sur le rôle de session (`sessionRole`).
- **Séparation stricte des pouvoirs (`src/lib/domain/options.ts`, `src/lib/server/projects/arbitrationDb.ts`, `src/lib/domain/maturityCriteria.ts`)** :
  - Retrait du rôle `admin` des fonctions d'arbitrage projet (`canDecideAlone`, `canArbitrateSubject`, `maturityCriteria`) : l'`admin` gère la plateforme (utilisateurs/groupes/droits), le `lead_architect` prend les décisions sur le projet.
- **Séparation auteur/arbitre sur les objections (`src/lib/domain/debate.ts`, `src/lib/server/projects/debateDb.ts`, `src/lib/components/deliberation/SubjectMessageBubble.svelte`, `src/lib/components/deliberation/PinnedObjections.svelte`)** :
  - L'auteur d'une objection ne peut plus la clore lui-même (`answered` / `accepted_risk`), mais conserve le droit de la retirer (`withdrawn`). Un autre `lead_architect` ou `domain_expert` du projet doit statuer.
- **Tests** :
  - Ajout de `tests/contract/role-unification-and-objection-separation.test.ts`.

### Propositions initiales dans la matrice de décision (passe directe & `@proposer`)
- **Factorisation directe (`src/lib/server/llm/rfpFactorizer.ts`, `src/lib/domain/factorization.ts`)** :
  - Génération et normalisation (`normalizeProposal`) du bloc `proposal` (`options`, `criteria`, `evaluations`, `singleOptionRationale`) lors de la passe directe holistique et de la consolidation Map-Reduce, afin d'alimenter automatiquement la matrice de décision dès l'import d'un RFP.
- **Délibération (`src/lib/server/agents/proposer.ts`, `src/lib/server/agents/debateOrchestrator.ts`, `src/lib/server/projects/proposalSeeder.ts`, `src/lib/components/deliberation/OptionsMatrix.svelte`, `src/lib/components/deliberation/SubjectThreadView.svelte`)** :
  - Lorsqu'aucune option n'est encore formalisée sur un sujet, l'agent `@proposer` génère une proposition structurée (`options`, `criteria`, `evaluations`) matérialisée en base (`llm-proposed`) sans dupliquer les critères existants.
  - Ajout d'un bouton `Proposer options & critères (@proposer)` directement dans `OptionsMatrix.svelte` lorsque la matrice est vide.
- **Tests** :
  - Ajout de `tests/contract/proposal-matrix-seeding.test.ts` couvrant la factorisation directe, `@proposer` et `seedSubjectProposal`.

### Socle sémantique par comparateur cosinus & Vague 1 de remplacement des matchs syntaxiques (#328, #329, #330, #331)
- **Module unifié (`src/lib/server/similarity/semanticClassifier.ts`)** :
  - Ajout de `SemanticAnchorClassifier`, `matchEntitiesSemantically()` et `cosineSimilarity()` avec cache de vecteurs d'ancres et repli lexical borné explicite (`lexical-fallback`) lorsque `toy-bow` ou aucun serveur d'embeddings n'est actif.
- **Vague 1 — Règles de maturité (`src/lib/domain/maturityRules.ts`, `src/lib/server/similarity/maturitySemanticClassifier.ts`, `src/lib/server/projects/arbitrationDb.ts`)** :
  - Priorisation des champs structurés (`blocking`, `violationDetected`) et classification sémantique asynchrone des questions bloquantes et violations doctrinales, avec repli lexical sensible aux négations.
- **Vague 1 — Ontologie & Taxonomie TOGAF (`src/lib/domain/edp/togafTaxonomy.ts`, `src/lib/server/similarity/togafSemanticResolver.ts`, `src/lib/server/edp/refinementCoverage.ts`)** :
  - Suppression des sous-chaînes courtes non bornées (`'sec'`, `'net'`, `'app'`) au profit de frontières de mots et de `resolveTogafDomainSemantically()` / `matchBuildingBlockSemantically()`.
  - Ajout de `decomposeIntentionClausesAsync()` et `computeRefinementCoverageAsync()` basés sur `matchEntitiesSemantically()`.
- **Vague 1 — Projections d'architecture (`src/lib/domain/artifactProjections.ts`, `src/lib/server/similarity/projectionSemanticClassifier.ts`)** :
  - Suppression des références projet-spécifiques codées en dur (`req-lot1-22`, `req-lot1-1387`) remplacées par l'extraction dynamique des `REQ-*` et le support de `context.resolvedPattern`.
- **Tests** :
  - Ajout de `tests/unit/semantic-classifier.test.ts` et `tests/contract/wave1-semantic-matching.test.ts`.

### Extension du socle ontologique et du catalogue composants aux périmètres OSS/SMO/CMDB, eSIM SM-DP+, N3IWF/WLAN, eMBMS/Slicing & PQC (#326)
- **Taxonomie & Ontologie (`src/lib/domain/edp/togafTaxonomy.ts`, `tests/fixtures/edp/ontology_export.json`)** :
  - Ajout de 9 axes ontologiques (`esim_smdp_provisioning`, `oss_smo_mediation`, `oss_automation_hitl`, `cmdb_asset_inventory`, `service_assurance_probes`, `non3gpp_wlan_interworking`, `core_5g_network_slicing`, `embms_multicast_broadcast`, `pqc_crypto_agility`) avec leurs feuilles, variantes et prérequis transitifs.
- **Catalogue de composants (`src/lib/domain/edp/componentCatalog.ts`)** :
  - Ajout des composants logiques `esim-smdp`, `oss-smo-mediation`, `cmdb-inventory` et `n3iwf-epdg-gateway` (multi-NIC, VRF, Vault, certificats, overlays `prod`/`preprod`/`lab`) et rattachement des feuilles URN.
- **Évaluation & Oracle Rego (`src/lib/server/edp/refinementCoverage.ts`, `edp/policies/multi_axis_refinement.rego`)** :
  - Détection contextuelle des nouveaux axes, hydratation de `extended_domains.telecom_oss_smdp` et ajout des 9 règles OPA/Rego associées.
- **Tests** :
  - Ajout de `tests/contract/edp-oss-smdp-telecom-axes.test.ts`.

### Extension du socle ontologique et du catalogue composants aux périmètres Terminaux / OS / MDM-EMM (#322)
- **Taxonomie & Ontologie (`src/lib/domain/edp/togafTaxonomy.ts`, `tests/fixtures/edp/ontology_export.json`)** :
  - Ajout de 6 axes ontologiques dédiés aux terminaux, OS endpoints et MDM/EMM (`endpoint_mdm_enrollment`, `endpoint_pki_enrollment`, `endpoint_os_hardening`, `endpoint_local_encryption`, `endpoint_app_sandboxing`, `endpoint_ota_updates`) avec leurs feuilles et prérequis transitifs vers `pki_hierarchy`.
- **Catalogue de composants (`src/lib/domain/edp/componentCatalog.ts`)** :
  - Ajout des composants logiques `mdm-emm` et `endpoint-os-profile` (multi-NIC, VRF, Vault, certificats, overlays `prod`/`preprod`/`lab`) et rattachement explicite des feuilles URN vers `mdm-emm`, `endpoint-os-profile` et `pki-ca` (SCEP/EST).
- **Évaluation & Oracle Rego (`src/lib/server/edp/refinementCoverage.ts`, `edp/policies/multi_axis_refinement.rego`)** :
  - Détection contextuelle des axes `endpoint_*`, hydratation de `extended_domains.endpoint_mdm` et ajout des 6 règles OPA/Rego correspondantes (`deny_unenrolled_endpoint_mdm`, `deny_unapproved_endpoint_pki_protocol`, `deny_unverified_endpoint_os_boot`, `deny_unencrypted_endpoint_storage`, `deny_missing_endpoint_app_sandbox`, `deny_unsigned_endpoint_ota_update`).
- **Tests** :
  - Ajout de la suite de tests contractuels `tests/contract/edp-endpoint-os-mdm-emm.test.ts`.

### Phase 4 EDP : Composant cible unifié, motif d'activation et filtrage de pertinence des axes (#321)
- **Catalogue & Moteur de couverture (`src/lib/domain/edp/componentCatalog.ts`, `src/lib/server/edp/refinementCoverage.ts`, `src/lib/server/edp/decisionSlotRegistry.ts`)** :
  - Unification de la résolution du composant cible via `resolveTargetComponentsForUrns` et export de `DEFAULT_URN_TO_COMPONENT` (combinés avec les triplets `instantiates_component`, les projections et le catalogue projet), y compris sur chaque feuille (`CandidateLeafSummary.targetComponents`).
  - Ajout du motif d'activation (`activationReason`) et du score/niveau de pertinence (`relevanceScore`, `relevanceLevel`) sur chaque axe, avec correspondance lexicale sur bornes de mots (`matchEntityAgainstCorpus`) et filtrage automatique des axes hors-périmètre vers `outOfScopeAxes`.
  - Support de l'exclusion manuelle d'axes (`excludedAxisUrns`) sans polluer `composedBindings`.
- **API & IHM Phase 4 (`src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`, `src/lib/components/deliberation/Phase4RefinementHub.svelte`)** :
  - Ajout des actions `dismiss_axis` et `restore_axis` dans l'API EDP du sujet.
  - Affichage explicite du composant cible sur chaque axe, chaque feuille liée et chaque règle Rego, ainsi que du motif d'activation, du badge de pertinence, du bouton `✕ Hors-périmètre` et du panneau repliable des axes masqués.
- **Tests** :
  - Ajout de `tests/contract/edp-issue321-component-target-and-relevance.test.ts`.

### Ajouté
- **Synchronisation Nautobot enrichie pour IP Flow Manager (`src/lib/server/edp/nautobotSync.ts`)** : `syncHydratedInventoryToNautobot()` pousse désormais les tags de zone `zone-<nom>` (`/api/extras/tags/`), les plateformes (`/api/dcim/platforms/`), les VRF dérivées des zones de sécurité (`/api/ipam/vrfs/`), les interfaces des équipements (`/api/dcim/interfaces/`), les préfixes réseau dérivés (`/api/ipam/prefixes/`), les adresses IP (`/api/ipam/ip-addresses/`), leur liaison `/api/ipam/ip-address-to-interface/` et `primary_ip4`, permettant à `IP-flow-mngt` (`nautobot_adapter.py`) de consommer un instantané complet et fidèle depuis Nautobot.

### Nouveautés
- **Diagramme d'architecture cible multi-axes dynamique (Phase 3, Issue #310)** : `generateTargetArchitectureDiagram` dans `src/lib/domain/artifactProjections.ts` assemble désormais dynamiquement un diagramme Mermaid structuré par domaines TOGAF à partir des `decisionSlots` / axes ontologiques actifs et feuilles liées (Phase 4 / EDP), des `statements` actifs groupés par axe/domaine, des exigences couvertes et des composants instanciés du catalogue projet, sans couplage à des mots-clés codés en dur.
- Enrichissement de `DeliberationStore.getProjectionContext` et `fetchDecisionContext` dans `src/lib/stores/deliberationStore.svelte.ts` avec le contexte EDP et les composants du catalogue projet.

### Correctif Phase 4/5 : retrait d'une feuille ontologique et révocation de ratification (#313)
- **Exclusions explicites (`src/lib/server/edp/refinementCoverage.ts`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`)** :
  - Ajout de `excludedLeafUrns` dans `SubjectRefinementInput` et persistance dans l'EDP lors du retrait (`bindMode: 'remove'`) pour éviter la ré-inférence automatique par `autoBindFromText`.
  - Correction du message de retour lors du retrait d'une feuille ontologique et synchronisation de la révocation dans le registre projet.
- **Révocation d'un choix ratifié (`src/lib/server/edp/decisionSlotRegistry.ts`, `src/routes/api/projects/[projectId]/decision-slots/+server.ts`)** :
  - Ajout de `revokeProjectSlotRatification` et `getProjectRatificationAuditLog` avec journalisation d'audit (`revocations`), exposés en Phase 4 (`action: 'unratify'`) et en Phase 5 (`action: 'unratify_slot'`).
- **Interface Phase 4 & Phase 5 (`src/lib/components/deliberation/Phase4RefinementHub.svelte`, `src/lib/components/deliberation/LiveArchitectureLockView.svelte`)** :
  - Affichage du bouton `✕ Retirer` dès qu'une feuille est liée (même s'il n'y en a qu'une) et ajout du bouton `↺ Révoquer` avec confirmation pour revenir sur un choix ratifié.
- **Tests** :
  - Ajout de `tests/contract/edp-issue313-remove-and-unratify.test.ts`.

### Corrections

- **Contextualisation du diagramme de chaîne de déploiement & homologation (Issue #311)** : suppression des 5 archétypes télécom statiques de `generateDeploymentSequenceDiagram` dans `src/lib/domain/artifactProjections.ts` au profit du générateur dynamique `src/lib/domain/deploymentSequence.ts`, qui exploite les énoncés actifs, le brouillon télégraphique (`retenu`, `suppose`, `conflit`, `is_provisional`), les slots Phase 4 (`instantiatedComponents`, `executableOracleRules`), les environnements (jusqu'à 3 paliers), les protocoles, les contraintes de sécurité/homologation et les acteurs du sujet.

### Positionnement de l'onglet Phase 5 à droite de Phase 4 & Consolidation par 4 piliers transverses (#314)
- **Navigation (`src/lib/components/deliberation/ProjectEngagementHeader.svelte`)** :
  - Déplacement des boutons `Phase 5 · Consolidation` et `Architecture Lockée` à droite de `Phase 4 · Raffinement` pour rétablir la progression logique `Phase 2 → Phase 3 → Phase 4 → Phase 5`.
- **Ergonomie Phase 5 (`src/lib/components/deliberation/Phase5ConsolidationHub.svelte`, `LiveArchitectureLockView.svelte`)** :
  - Ajout d'un plan structuré en 4 piliers transverses (**Socle / Architecture transverse**, **Sécurité**, **Gestion / Gouvernance**, **GitOps / Exploitation**) avec statuts de verrouillage dynamiques et accès directs aux artefacts (`Vue Logique`, `Cartographie`, `Bindings Sécurité`, `architecture.lock`, `Matrice Décisions`, `Catalogue & Overlays`, `Redfish sushy`).
- **Tests & Documentation** :
  - Ajout de `tests/contract/phase5-header-and-pillars.test.ts` et mise à jour de `USER_GUIDE.md` et `ARCHITECTURE.md`.

### Projections Structurizr C4 et SysML v2 (BDD) structurées et exploitables en Phase 3 (#312)
- **Groupement dynamique par axes TOGAF (`src/lib/domain/projectionBlocks.ts`, `src/lib/domain/artifactProjections.ts`)** :
  - Structuration de `generateStructurizrVisualMermaid` par sous-graphes d'axes fonctionnels (`Axis_*`), relations typées (`structure`, `fonde`, `satisfait`) et traçabilité vers les exigences (`ReqTrace`).
  - Structuration de `generateSysMLVisualMermaid` en diagramme BDD multi-blocs (`<<system>>` composé par `*--` de blocs `<<block>>` et lié aux blocs `<<requirement>>`).
  - Modernisation de `generateSysMLv2` avec blocs `Axis_*`, composition `System_*`, dépendances `dependency from ... to ...;` et relations réelles `requirement def` / `requirement` / `satisfy ... by ...;`.
  - Ajout de liens `structure` entre l'option retenue et les conteneurs racines dans `generateStructurizrDSL`.
- **Ergonomie Phase 3 (`src/lib/components/deliberation/ArtifactRegenerationHub.svelte`, `src/lib/stores/deliberationStore.svelte.ts`)** :
  - Navigation par bloc fonctionnel (filtrage visuel + inspecteur de composants et exigences satisfaites).
  - Actions directes de téléchargement (`.dsl`, `.sysml`), copie de commande `structurizr/lite` et liens vers Structurizr DSL Playground et Eclipse SysON.
- **Tests** :
  - Ajout de `tests/contract/projection-blocks.test.ts` (6 tests couvrant le groupement TOGAF, les vues filtrées, la traçabilité et la validation structurelle SysML v2).

### Ajouté
- **Phase 2 (Délibération) — Tiroir des exigences RFP rattachées (`SubjectRequirementsDrawer`)** : expose directement dans `SubjectThreadView` les exigences RFP liées au sujet (référence de clause, titre, criticité et texte complet dépliable), alimentées par `GET /api/projects/[projectId]/subjects/[subjectId]/workbench` (`resolveSubjectRequirements`).

### Modifié
- **Phase 3 (Rendu HLD)** : recentrage de `HldFragmentView` sur le rendu et l'homologation avec une section « Traçabilité · Exigences couvertes » compacte et repliée par défaut (incluant le texte complet à la demande et un lien direct vers la Phase 2).
- **Onglet Doctrines & Brouillon** : libellé clarifié en `{doctrineItems.length} doctrines · {citedKbRefs.length} citées` pour éviter toute confusion avec les exigences RFP.

### IMP V2 Lot 1 — Modèle de données & Catalogues étendus (#302, #303)
- **Catalogues & Modèle (`src/lib/domain/edp/componentCatalog.ts`)** :
  - Extension des classes NIC (`storage`, `backup`, `oob`) et ajout des catalogues `qosClasses`, `vlanPools`, `vniPools`, `firewalls` (`interzone`, `external`, `operator-link`), `certificateProfiles` (conformes RGS) et `drivers` (`CapabilityMatrix`).
  - Ajout de l'entité `OrganizationSpec` (`kind: Organization`), de `deriveOrganizationBubble` et `validateOrganization` (§5.1).
  - Extension de `LogicalComponent` pour les blocs IMP V2 (`network.fabric`, `routePropagation`/`bgpPropagation`, `loadBalancers`, `tunnels`, `apns`, `compute.namespaces`, `compute.hardware`, `storage.objectStores`, `exposure`, `observability`, `data.databases`, `supplyChain`, `lifecycle`).
  - Ajout de `validateCertificateProfilesAndRgs` (rejet X.509 inline & RSA < 3072) et `validateDriverCapabilities`.
- **Tests (`tests/contract/imp-v2-lot1-catalogs-and-model.test.ts`)** :
  - Ajout de 6 tests de contrat couvrant les catalogues V2, `Organization`, certificats/RGS, blocs V2 et `CapabilityMatrix`.

### Allocation explicite des responsabilités composants (SIG §9.4/§11 DEMOLULU), Zéro Défaut Silencieux & Sujets RFP inédits / émergents (Phase 1 → Phase 5)
- **Ontologie & Axes Applicatifs (`tests/fixtures/edp/ontology_export.json`, `src/lib/domain/edp/togafTaxonomy.ts`, `src/lib/server/edp/projectionCompiler.ts`)** :
  - Ajout du sous-axe applicatif `urn:archinex:ontology:axis:gis_location_fusion` (*6. Fusion de Localisation Multi-Sources & Géofencing SIG*) et de ses 3 feuilles d'arbitrage (`central_fusion_hybrid_geofencing` → `gis-server` + `ptt-server`, `central_fusion_server_only_geofencing` → `gis-server`, `distributed_terminal_geofencing` → `ptt-server`), avec son prérequis `gis_tile_engine` et les triplets `instantiates_component`.
  - Ajout de la détection de capacités émergentes (`detectEmergentCapabilityNeed`) pour les sujets inédits d'un RFP (archétypes `iot-gateway` pour IoT/LoRaWAN/MQTT, `media-streaming-relay` pour vidéo RTSP/WebRTC, `ai-inference-service` pour IA/LLM, ou `<slug>-service` générique).
- **Phase 1 Ingestion sans perte silencieuse (`src/lib/server/ingest/arckitRequirementsPipeline.ts`)** :
  - Garantie qu'aucune exigence évacuée en commodité sans correspondance dans le catalogue de référence n'est ignorée silencieusement (rattachement à un emplacement ouvert `emergentSlots` dans `ArcKitAuditReport`).
  - Détection dès la Phase 1 des sujets `novel_requirement` ou émergents avec génération d'emplacements d'allocation de composants (`status: 'open'`).
- **Phase 4 Raffinement & Zéro Défaut Silencieux (`src/lib/server/edp/refinementCoverage.ts`, `src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`, `src/lib/components/deliberation/Phase4RefinementHub.svelte`)** :
  - Rattachement dynamique des axes applicatifs contextuels (`gis_location_fusion`, `gis_tile_engine`) et de l'axe `urn:archinex:ontology:axis:emergent_component_allocation` aux sujets correspondants.
  - Marquage explicite des pré-liaisons automatiques en `bindingOrigin = 'default_proposed'` (`🟠 Défaut proposé — À ratifier`) jusqu'à ratification humaine (`bindingOrigin = 'explicit'`), affichage des `🧩 Composant(s) responsable(s)` et synchronisation automatique du catalogue projet lors du `bind_aspect`.
- **Phase 5 Consolidation, Vue Architecture Lockée en Direct (`LiveArchitectureLockView`), Catalogue `Base × Overlay × DC` & Jumeau Sylva (`src/lib/domain/edp/componentCatalog.ts`, `src/lib/server/edp/decisionSlotRegistry.ts`, `src/lib/components/deliberation/LiveArchitectureLockView.svelte`, `src/lib/components/deliberation/Phase5ConsolidationHub.svelte`, `src/lib/components/deliberation/ProjectEngagementHeader.svelte`)** :
  - Ajout de `createEmergentLogicalComponent()` et de l'action API `instantiate_emergent_component` pour instancier à la volée un `LogicalComponent` conforme aux linters `Base × Overlay × DC` (0 IP en dur, 3 NICs `admin`/`business`/`events`, dépendances PKI/Vault/SIEM) et l'intégrer au Jumeau Numérique de Sylva.
  - Ajout de `buildLiveArchitectureLockSnapshot()` et `recordExplicitProjectSlotRatification()` fournissant à tout instant l'état temps réel de l'architecture verrouillée (`locked`, `emergent_locked`, `default_proposed`, `baseline`) avec empreinte SHA-256 progressive (`liveIntegritySha256`).
  - Ajout du cockpit interactif `LiveArchitectureLockView.svelte` (accessible à tout instant via le bouton **`🔒 Architecture Lockée`** de l'en-tête Projet et en Phase 5) structuré en **Matrice 2D Sylva** (**3 Plans d'Exécution Verticaux** `workloads-apps` / `workloads-core` / `caas-infra` × **3 Piliers Transverses** `transverse-security` / `transverse-observability` / `transverse-config`) avec calcul temps réel des ancrages transverses (`ComponentTransverseBindings`, `transversePillars`, `sylvaRuntimePlanes`), séparation de `siem-soc` vers l'observabilité, matrice des emplacements, JSON `architecture.lock` et graphe Mermaid structuré (`STACK_VERTICAL` + `PILLARS_TRANSVERSE`).
- **Tests & Documentation** :
  - Ajout de `tests/contract/sig-allocation-and-emergent-iot.test.ts` et mise à jour de `USER_GUIDE.md` (§13.9).

### Jumeau Numérique Sylva — Palier 2 : `sushy-emulator` & Runner KWOK CI (#292, #294)
- **Intégration `sushy-emulator` (`deploy/integrator-tools/compose.yml`, `sushy-emulator.conf`)** :
  - Ajout du service `sushy-emulator` (`quay.io/metal3-io/sushy-tools:latest`) monté avec la configuration Redfish `capm3` générée depuis le Jumeau Numérique, et mise à jour des scripts `tools.ps1` / `tools.sh` / `README.md`.
- **Moteur T2 KWOK & Calibration T1 ↔ T2 (`src/lib/domain/edp/sylvaTwin.ts`, `scripts/`)** :
  - Ajout de `generateKwokWorkloadManifests()` et `calibrateT1WithKwokResults()` pour confronter les prédictions analytiques T1 au `kube-scheduler` réel sous `kwokctl` (état nominal + panne `dc_loss_primary`).
  - Ajout des scripts `scripts/generate-twin-ci-bundle.ts` et `scripts/calibrate-twin-t1-t2.ts` ainsi que du chart Helm `edp/charts/sylva-workload-twin/`.
- **Workflow CI & Tests (`.github/workflows/twin-ci.yml`, `tests/contract/sylva-digital-twin.test.ts`)** :
  - Nouveau workflow CI exécutant `sushy-emulator` Redfish, `helm lint` / `helm template` (Sylva `LATEST`), `kwokctl` et la calibration T1 ↔ T2.
  - Extension des tests de contrat dans `tests/contract/sylva-digital-twin.test.ts`.

### Synchronisation et alignement avec LF Europe Sylva (`sylva-core` et `sylva-elements`)
- **Schémas KRM & CRD Officiels (`src/lib/schemas/`, `tests/fixtures/sylva/`)** :
  - Synchronisation de la CustomResourceDefinition officielle `SylvaWorkloadCluster` (`workloadclusteroperator.sylva/v1alpha1`) issue de `sylva-elements/workload-cluster-operator` v0.15.1.
  - Intégration du schéma JSON Schema officiel complet des valeurs du chart Helm `sylva-units` (`sylva-units.values.schema.json`) issu de `sylva-core`.
  - Mise à jour du validateur Ajv pour supporter le schéma officiel tout en assurant la rétro-compatibilité.
- **Hydratation Multi-Axes & Export GitOps (`src/lib/server/edp/`)** :
  - Mise à niveau de `composeMultiAxisHydration` (`refinementCoverage.ts`) pour générer le descripteur KRM officiel `SylvaWorkloadCluster` avec `sylvaUnitsReleasePresets`, `infrastructure: metal3`, `controlPlane: { provider: rke2 }`, `k8sVersion: 1.28`, `enabledUnits` et `clusterSettings`.
- **Règles d'Or OPA Sylva (`edp/policies/sylva_golden_rules.rego`)** :
  - Ajout de helpers Rego universels (`is_unit_active`, `get_infra_provider`, `get_bootstrap_provider`) pour évaluer avec une tolérance native les deux formats : CRD de l'opérateur et valeurs Helm directes.
- **Documentation & Contrats** :
  - Mise à jour des contrats de test `tests/contract/edp-sylva-integration-schema-and-rules.test.ts` et des références architecturales dans `ARCHITECTURE.md` et `docs/edp/integrator-guide.md`.

### Top 5 des opportunités de frugalité dans la miniapp Tableau de bord
- **Composant Miniapp Tableau de Bord (`src/lib/components/dashboard/FrugalityOpportunitiesCard.svelte`, `src/routes/+page.svelte`, `+page.server.ts`)** :
  - Déplacement du composant de la vue `/deliberation` vers la miniapp **Tableau de bord** (`/`), au sein de la vue exécutive principale du portefeuille d'architecture.
  - Calcul et hydratation serveur automatique (`+page.server.ts`), avec filtrage par projet et ouverture directe du sujet dans l'atelier de délibération via `switchEngagement()`.
- **Endpoints API Projet & Global (`/api/frugality-opportunities`, `/api/projects/[projectId]/frugality-opportunities`)** :
  - Extraction serveur et calcul à la volée du Top 5 des opportunités au niveau global (portefeuille) ou ciblé par projet.
- **Tests & Documentation** :
  - Mise à jour de `USER_GUIDE.md` (Section 14.1) et tests unitaires / intégration complets.

### Jumeau Numérique Pré-Déploiement de Sylva branché à l'hydratation (#292, #293, #294)
- **Modèle & Simulateur du Jumeau Sylva (`src/lib/domain/edp/sylvaTwin.ts`, `src/lib/server/edp/sylvaTwinEvaluation.ts`)** :
  - Cible Sylva `LATEST` avec topologie de référence **3 DCs par défaut (`3dc-active` Gold)** comparée à **2 DCs + Site Témoin/Arbiter (`2dc-witness` Silver)** et **2 DCs secs (`2dc-split` Bronze)**.
  - Simulation d'injections de pannes (`dc_loss_primary`, `dc_loss_secondary`, `host_loss_sriov`, `power_feed_loss_pdu_a`, `inter_dc_link_partition`) évaluant le quorum `etcd` RKE2, le quorum d'écriture stockage (`RF=3`), le bin-packing CPU/RAM/Hugepages/SR-IOV VFs et le RTO estimé.
  - Double mode d'arbitrage : **Mode Proposition d'équipe (`proposal`)** et **Mode Fixé par le client (`client-mandated`)**.
  - Générateur de bouchon Redfish `sushy-tools` (`generateSushyEmulatorConfig`) et de manifestes `Node` pour `KWOK` (`generateKwokNodeManifests`) exécutables en CI.
- **Oracle OPA & Intégration Phase 4 (`edp/policies/twin_resilience.rego`, `src/lib/server/edp/refinementCoverage.ts`, `src/lib/components/deliberation/Phase4RefinementHub.svelte`)** :
  - Branchement direct dans `composeMultiAxisHydration` (`sylva_twin_report`) et dans l'API `/api/projects/[projectId]/catalog`.
  - Évaluation OPA à 7 règles sur `sources.twin_report` et enrichissement de l'UI Phase 4.
- **Tests & Documentation** :
  - Ajout de `tests/contract/sylva-digital-twin.test.ts` et mise à jour de `openspec/changes/sylva-digital-twin/`, `ARCHITECTURE.md` et `USER_GUIDE.md`.

### Ajouté
- **Registre d'emplacements de décision, ratification en masse & scellement `architecture.lock`** (`src/lib/server/edp/decisionSlotRegistry.ts`, `src/routes/api/projects/[projectId]/decision-slots/+server.ts`, `openspec/constitution.md` Invariant XI) : consolidation multi-axes et commodités ArcKit (`buildProjectCompletenessLedger`), séparation en files d'attente Type 1 / Type 2, ratification en masse sécurisée par rôle (`batchRatifyProjectType2Slots`) avec persistance des composants transverses dans `.archinex-catalogs/`, promotion explicite Type 2 vers Type 1 (`promoteSlotToDeliberationSubject`), et génération d'un manifeste cryptographique SHA-256 `architecture.lock` (`generateArchitectureLockManifest`) bloqué tant qu'un défaut non ratifié, un oracle fantôme, une référence pendante ou une violation OPA subsiste.
- **Projection Document Engine du socle transverse** (`src/lib/server/projects/documentEngineBridge.ts`) : enrichissement optionnel de `buildDocumentEnginePayload()` via `transverseEnrichment` projetant les composants logiques transverses et emplacements ratifiés sur les couches `context`, `application`, `component`, `infrastructure` et `iaas`, avec relations explicites/implicites (`DependsOn`, `ObtientCertificat`, `ConsommeSecrets`, `EmetLogsAudit`), vue `view-socle-transverse` et section `sec-socle-transverse-togaf` intégrant le manifeste `architecture.lock` tout en préservant une rétrocompatibilité totale.
- **Élimination des oracles fantômes & hydratation multi-domaines complète** (`src/lib/server/edp/refinementCoverage.ts`, `edp/policies/multi_axis_refinement.rego`) : extension de `MultiAxisHydratedInventory.extended_domains` et `LldHydrationOverrides`, et implémentation des 18 règles OPA manquantes de l'Axe 9 (fabrique EVPN, isolation plan utilisateur, réplication CSI/S3, chiffrement LUKS2, sauvegarde WORM, IAM FIDO2/RBAC, mTLS SPIFFE, secrets Vault dynamiques, télémétrie OpenTelemetry/SIEM/runbooks, DRP actif-actif/actif-passif/GameDay et registre OCI Cosign) réduisant `phantomOracleCount` à `0` sur le catalogue scellé sans aucun littéral métier codé en dur.

### Ajouté
- **Taxonomie unifiée TOGAF & Référentiel des briques d'architecture** (`src/lib/domain/edp/togafTaxonomy.ts`) : consolidation des 7 domaines canoniques (`application-business`, `security-trust`, `network-connectivity`, `platform-compute`, `data-persistence`, `operations-observability`, `facilities-sovereignty`) avec 29 briques de référence et détection des angles morts architecturaux (`scanProjectArchitecturalBlindSpots`).
- **Routage des clauses « commodité » à l'ingestion** (`src/lib/server/ingest/arckitRequirementsPipeline.ts`) : conservation de l'évacuation hors débat contradictoire tout en rattachant les commodités (PKI, HSM, Vault, bastion PAM, proxy, SIG, DNS/IPAM, synchronisation temporelle) vers des emplacements de décision suivis (`commoditySlots`).
- **Conscientisation des couvertures, détection d'oracles fantômes & fermeture transitive des prérequis** (`src/lib/server/edp/refinementCoverage.ts`) : distinction explicite entre défaut proposé par heuristique (`default_proposed`) et choix humain ratifié (`bound_verified` / `bound_unverified`), audit des règles OPA réellement implémentées (`loadImplementedRegoRuleNames`), propagation transitive via `requires_prerequisite_axis` (`computeTransitivePrerequisiteAxes`) et ratification en lot (`ratifyDefaultDecisionSlots`).
- **Hydratation de la chaîne de confiance et des composants transverses** (`tests/fixtures/edp/ontology_export.json`, `src/lib/domain/edp/componentCatalog.ts`, `src/lib/domain/edp/refResolver.ts`, `edp/policies/multi_axis_refinement.rego`) : ajout de 11 axes transverses, 17 feuilles standard, 7 composants logiques transverses multi-environnements (`hsm-appliance`, `pki-ca`, `vault-cluster`, `iam-keycloak`, `admin-bastion`, `siem-soc`, `ingress-waf-proxy`), audit d'intégrité référentielle (`verifyCatalogDanglingReferences`) et 4 règles OPA de garde-fou sur la chaîne de confiance.

### Remplacement des Identifiants Obscurs par le Nom de Login en Délibération
- **Résolution Automatique des Auteurs (`src/lib/server/projects/debateDb.ts`, `src/lib/server/projects/actorHelper.ts`, `src/lib/schemas/debateApiSchemas.ts`)** :
  - `createArgument()` résout automatiquement l'auteur humain vers son nom de compte / login (`name` ou `email` du compte connecté) au lieu du CUID technique de base de données (`cmv...`).
  - `listArguments()` résout dynamiquement les arguments historiques stockés avec un identifiant technique ou CUID en interrogeant les utilisateurs associés dans la base de données.
  - `ActorInfo` et `getActorFromEvent()` / `getActorInfo()` propagent le champ `userName` extrait de la session ou des en-têtes.
- **Interface Utilisateur du Chat de Délibération (`SubjectMessageBubble.svelte`, `StructuredComposer.svelte`, `SubjectThreadView.svelte`, `DeliberationWorkbench.svelte`, `routes/deliberation/+page.server.ts`)** :
  - Transmission du nom complet et du login de la session (`sessionUser.name`, `sessionUser.email`) au composeur structuré et aux bulles de messages du fil de discussion.
  - Dérivation réactive de l'auteur affiché (`displayAuthor`, `displayTargetAuthor`) garantissant le remplacement immédiat de tout CUID résiduel par le nom du compte ou l'email du login connecté.
- **Tests de Non-Régression & Intégration** :
  - Ajout de tests de contrat dans `tests/contract/deliberation-conversation.test.ts` validant le masquage des CUID obscurs au profit du nom ou de l'email de session.
  - Ajout d'une suite d'intégration dans `tests/integration/debate-author-login-resolution.test.ts` (création avec nom, repli sur l'email, résolution dynamique des anciens arguments, préservation des rôles d'agents IA).
### Hydratation des Composants Logiques, Modèle Terrain & Export GitOps Sylva Tenant (#283–#287)
- **Lot 1 (#283 — `src/lib/domain/edp/componentCatalog.ts`, `src/lib/server/edp/componentCatalogRepository.ts`, `src/lib/components/edp/ComponentCatalogEditor.svelte`)** : Ajout du Catalogue de Composants Logiques (`Component → Module → Instance`, `Tenant`, `FunctionalDomain/Editor`, Multi-NIC par classe, VRF ↔ DNS, adressage par `offset`, `SVM + tiers`, `active/staged/inactive`), séparation `Base × EnvironmentOverlay × Datacenter` avec linter anti-valeurs en dur (`lintBaseComponentNoHardcodedEnv`) et éditeur/formulaire dédié (`core-network`, `ptt-server`, `gis-server`, `eir-proxy`, `gsma-eir`).
- **Lot 2 (#284 — `src/lib/domain/edp/refResolver.ts`)** : Résolveur `ref()`, matérialisation IP par `offset`, graphe de références pour analyse d'impact (`computeImpactRadius`), vérification de continuité `UseCase → LogicalInterface → Segments`, générateur déterministe de flux implicites (`auto-generated`) et simulation What-If (2 vs 3 DCs).
- **Lot 3 (#285 — `src/lib/domain/edp/logicalViews.ts`, `src/routes/api/projects/[projectId]/catalog/+server.ts`, `Phase4RefinementHub.svelte`)** : Agrégation transverse Projet (`composeProjectLogicalTopology`), 3 vues Mermaid synchronisées (Logique, Déploiement, Physique CMDB) et comparateur What-If 2 vs 3 DCs dans l'IHM Phase 4.
- **Lot 4 (#286 — `edp/policies/multi_axis_refinement.rego`)** : Ajout de l'Axe 7 Rego (placement ↔ substrat Sylva, continuité `LogicalInterfaces`, `ref()` non résolues, lint Base).
- **Lot 5 (#287 — `src/lib/server/edp/sylvaGitopsExport.ts`, `src/lib/server/edp/refinementCoverage.ts`)** : Génération du bundle GitOps Sylva léger par composant (`workloads/<functionalDomain>/<component>/<env>/{namespace.yaml,network-policies.yaml,helm-releases.yaml}`) avec `Namespace`, `CiliumNetworkPolicy` et `HelmRelease` FluxCD (`staged`/`inactive`), validée par `tests/contract/edp-logical-components-and-sylva-workloads.test.ts`.
### Top 5 Opportunités de Frugalité & Analyse Coût vs Compromis Technique
- **Moteur de Scoring de Frugalité (`src/lib/domain/frugalityScoring.ts`)** :
  - Analyse comparative des matrices de décision pour détecter les alternatives à fort levier économique face à l'option de référence technique.
  - Calcul du gain financier ($\Delta \text{Coût} \ge 0.5$ sur les critères `cost`), du compromis technique consenti ($\Delta \text{Tech} \le 1.0$ sur les critères techniques) et de l'indice de sweet spot.
  - Typologie des arbitrages : `no-brainer` (gain pur sans concession), `negligible-compromise` (compromis minime) et `acceptable-tradeoff` (compromis modéré et équilibré).
  - Suivi en temps réel de l'état d'arbitrage : opportunité à saisir (`open`), frugalité actée (`retained_frugal`) ou surcoût premium assumé (`retained_reference`).
- **Endpoint API Projet (`src/routes/api/projects/[projectId]/frugality-opportunities/+server.ts`)** :
  - Extraction serveur et calcul à la volée du Top 5 des opportunités pour le projet actif, protégé par le contrôle d'accès projet `authorizeProjectAccess`.
- **Composant Dashboard (`src/lib/components/deliberation/FrugalityOpportunitiesCard.svelte`, `src/routes/deliberation/+page.svelte`)** :
  - Affichage pliable sur le tableau de bord de délibération au-dessus du tableau des sujets, présentant les deltas de coût et d'impact technique, les justifications associées et un bouton d'accès direct à la matrice du sujet.
- **Tests & Robustesse (`tests/unit/frugality-scoring.test.ts`, `tests/integration/frugality-opportunities.test.ts`, `src/lib/server/projects/optionsDb.ts`)** :
  - Tests unitaires et d'intégration validant le calcul, les seuils de compromis et la persistance de l'arbitrage. Sécurisation de `recordDecision` avec identifiant par défaut.

### Fragments de Changelog (`changelog.d/`) & Pré-vol CI (`verify` / `hub-live`)
- **Suppression des conflits sur `CHANGELOG.md` (`changelog.d/`, `scripts/consolidate-changelog.mjs`, `.github/workflows/changelog-consolidate.yml`)** :
  - Remplacement de l'édition directe de `CHANGELOG.md` dans les PRs par des fragments isolés `changelog.d/<slug>.md`, validés par `npm run changelog:check` (intégré à `scripts/verify.mjs`) et consolidés automatiquement sous `## Non publié` lors du push sur `main`.
- **Court-circuit CI pour changements Markdown/Documentation (`scripts/ci-preflight.mjs`, `.github/workflows/verify.yml`, `.github/workflows/hub-live.yml`)** :
  - Ajout d'un pré-vol calculant l'empreinte Git de l'arbre hors documentation/changelog (`computeCodeTreeSignature`) et vérifiant le diff contre `main` ainsi que le marqueur de réussite en cache (`actions/cache`) pour éviter de relancer les ~4-5 min de tests/build quand seul du Markdown ou du changelog change.
- **Pratiques & Conventions (`.github/pull_request_template.md`, `.gitignore`, `docs/developer-guide.md`, `docs/testing.md`)** :
  - Mise à jour du template de PR, de la documentation développeur/tests et ajout de `.worktrees/` et `.ci-pass-marker` dans `.gitignore`.
- **Tests** :
  - Ajout de `tests/contract/changelog-consolidate.test.ts` et `tests/contract/ci-preflight.test.ts`.

### Arbre de Découverte Interactif & Diagnostic des Règles par Sujet
- **Arborescence HTML Navigable (`src/lib/components/deliberation/DiscoveryTreeView.svelte`)** :
  - Vue **Arbre lisible** par défaut (avec bascule vers le **Graphe** ECharts dont les marges et troncatures ont été élargies dans `buildDiscoveryTreeData`) dans `SubjectThreadView.svelte` et `SubjectDossierView.svelte`.
  - Affiche l'ascendance cliquable (`ancestors`), le sujet courant avec sa décision réelle (titre de l'option retenue, statut d'affirmation) et ses faits affirmés, les sous-sujets enfants cliquables avec maturité/statut/contestation ainsi que les sous-sous-sujets déjà ouverts, et un accès direct au bouton **Rechercher des angles morts 🤖** même lorsqu'aucune règle déterministe n'a déclenché de branche.
- **Diagnostic Formels des Règles par Sujet (`src/lib/domain/projectRules.ts`, `src/lib/server/rules/projectRulesService.ts`, `src/lib/components/deliberation/ProjectRulesPanel.svelte`)** :
  - Ajout de `diagnoseRuleAgainstFacts()` et du paramètre `?subjectId=...` sur `GET /api/projects/[projectId]/rules`.
  - Affichage des faits du sujet, des filtres **Toutes / Déclenchées / Non déclenchées** et du diagnostic clause par clause (`✓ Matche ce sujet`, `○ Fait absent sur ce sujet`, `✗ Valeur ≠ sur ce sujet`, `🚫 Désactivée (projet)`).
- **Isolation Stricte des Faits par Sujet (`src/lib/server/projects/subjectFacts.ts`, `src/lib/server/cascade/cascadeService.ts`)** :
  - Correction de la fuite inter-sujets lors de la lecture des événements `DECISION_ASSERTED` : les faits sont désormais résolus strictement pour la décision et les énoncés du sujet demandé, et `getDiscoveryTreeForSubject()` fournit l'arbre complet via `GET /api/projects/[projectId]/subjects/[subjectId]/cascade`.
- **Tests & Documentation** :
  - Ajout des scénarios contractuels dans `tests/contract/cascade-questions.test.ts` et `tests/contract/project-rules.test.ts`, et mise à jour de `USER_GUIDE.md`.

### Performance & Fluidité du Changement de Sujet en Délibération
- **Client LLMOps (`src/lib/server/llmops/client.ts`) & Conformité (`src/lib/server/compliance/complianceService.ts`)** :
  - Mise en cache (`cachedFetch`) et suppression des appels abusifs à `invalidateCache()` en lecture sur `getDoctrineContext()`, `checkOption()` et `getFrameworkCoverage()`, tout en évitant la mise en cache des replis hors-ligne.
  - Parallélisation via `Promise.all` des vérifications d'options (`checkOption`) et de la couverture des référentiels dans `checkSubjectCompliance()`.
- **Endpoint Agrégé & Découplage (`src/routes/api/projects/[projectId]/subjects/[subjectId]/workbench/+server.ts`, `maturityCriteriaService.ts`, `arbitrationDb.ts`)** :
  - Nouvel endpoint `GET /workbench` agrégeant en une seule requête SQLite/Prisma locale le fil d'arguments, les options, les critères, les évaluations, les compromis, la décision et le rapport de maturité sans bloquer sur LLMOps.
- **Composants IHM (`DeliberationWorkbench.svelte`, `SubjectThreadView.svelte`, `OptionsMatrix.svelte`)** :
  - Suppression du double montage simultané mobile/desktop de `SubjectThreadView` dans `DeliberationWorkbench.svelte`.
  - Chargement non-bloquant de `cascade` et `doctrine-context`, annulation des requêtes obsolètes (`AbortController`), cache client *stale-while-revalidate* par sujet et par signature d'options pour `/compliance`, et suppression de la requête redondante sur `/subjects/[subjectId]` depuis `OptionsMatrix`.
- **Tests & Documentation** :
  - Ajout de `tests/contract/deliberation-subject-switch-perf.test.ts` (cache LLMOps non destructif en lecture, parallélisation de `checkSubjectCompliance`, endpoint `/workbench`, montage unique dans `DeliberationWorkbench`).
  - Mise à jour de `ARCHITECTURE.md` (Section 11.4).

### Micro-App Studio Admin des Réflexes d'Architecture (`/admin/reflexes`)
- **Persistance & Cycle de Vie en Base (`prisma/schema.prisma`, `src/lib/server/rules/reflexCatalogService.ts`)** :
  - Ajout des modèles `ReflexRule` (`draft` | `published` | `deprecated`, versioning automatique, `semanticHints`, domaine) et `FactVocabularyEntry` (valeurs canoniques + synonymes/alias), initialisés paresseusement depuis le socle par défaut.
  - Raccordement de `projectRulesService.ts` et `cascadeService.ts` sur les réflexes publiés en base : **tous** les réflexes publiés (y compris ceux créés depuis le Studio Admin) déclenchent dynamiquement les cascades projet.
- **Normalisation par Synonymes, Filet Sémantique & Détection de Recouvrements (`src/lib/domain/reflexStudio.ts`, `src/lib/domain/projectRules.ts`)** :
  - `normalizeFactValue()` et `evaluateCondition()` résolvent les alias (ex. `active-active` → `actif/actif`, `2 sites` → `2`, `SecNumCloud 3.2` → `secnumcloud`).
  - Ajout de `extractFactsHeuristicallyFromText()`, `evaluateSemanticReflexMatch()` et `detectOverlappingReflexes()`.
- **Micro-App Admin & API (`src/routes/admin/reflexes/`, `src/routes/api/admin/reflexes/`)** :
  - Interface réservée au rôle `admin` (entrée **Studio Réflexes** dans le menu admin) avec 4 onglets : Catalogue & Éditeur No-Code, Bac à sable & Replay historique anonymisé, Vocabulaire & Synonymes, Signaux terrain & Promotion des angles morts IA.
- **Tests & Documentation** :
  - Ajout de `tests/contract/admin-reflexes-studio.test.ts` (4 scénarios : normalisation, heuristique/sémantique/recouvrement, garde RBAC 403, cycle complet brouillon → publication → révision → cascade → simulation) et mise à jour de `USER_GUIDE.md`.

### Concentration de l'Oracle EDP exclusivement en Phase 4 (`SubjectThreadView`, `Phase4RefinementHub`)
- Suppression de l'onglet `🧪 Oracle EDP` (`tab-unified-edp` / `renderEdpPane`) et des encarts `EdpCard` intégrés dans l'espace de délibération (`src/lib/components/deliberation/SubjectThreadView.svelte`), ainsi que du relais `isExperimentalEnabled` devenu superflu dans `DeliberationWorkbench.svelte` et `src/routes/deliberation/+page.svelte`.
- L'évaluation par l'Oracle OPA, le raffinement KAOS multi-axes et l'hydratation EDP sont désormais accessibles uniquement dans l'atelier dédié **Phase 4 · Raffinement** (`Phase4RefinementHub.svelte`).
- Mise à jour des tests de contrat (`tests/contract/edp-ui-integration.test.ts`, `tests/contract/deliberation-conversation.test.ts`) et du guide utilisateur (`USER_GUIDE.md`).
### Correctif Parseur Mermaid sur `linkStyle` & `classDef` (`src/lib/domain/impactGraph.ts`)
- Suppression du point-virgule final (`;`) sur les directives `linkStyle` et `classDef` contenant des codes couleur hexadécimaux (`#78350f;`), évitant leur réécriture par le préprocesseur `encodeEntities` (`/#\w+;/g`) de Mermaid v12 (`ﬂ°78350f¶ß`).
- Ajout d'une assertion de non-régression dans `tests/contract/impact-graph.test.ts`.

### Déblocage du Ré-arbitrage L3, Coloration Explicite Mermaid & Labels Génériques Vx/Vy
- **Révision d'une Décision L3 (`src/lib/domain/maturityRules.ts`, `src/lib/server/projects/arbitrationDb.ts`)** :
  - Ajout de l'option `allowRevision?: boolean` à `computeMaturity()` et du code de blocage `SEALED_SUBJECT` pour `L5_archived`.
  - Activation de `allowRevision: true` dans `recordArbitrationDecision()`, débloquant la révision d'un arbitrage déjà passé en `L3_decided` ou `L4_specified` (tout en vérifiant les évaluations de la nouvelle option, les objections et la conformité) et mettant fin au message paradoxal `(0 blocage(s) actif(s))`.
  - Rétrogradation automatique de l'ancienne option retenue en `rejected` lors du basculement de décision.
- **Coloration Vectorielle & Labels Agnostiques Vx/Vy (`src/lib/domain/impactGraph.ts`, `src/lib/server/agents/impactGraphGenerator.ts`, `src/lib/components/deliberation/ImpactGraphExplorer.svelte`)** :
  - Émission systématique des directives SVG `style <nodeId>`, `style G_<subgraph>` et `linkStyle <index>` dans `generateMermaidImpactDiagram()` pour colorer explicitement nœuds, sous-graphes et arêtes (rouge pour les violations, ambre pour les dégradations, vert pour les satisfactions, indigo pour les dérivations).
  - Suppression des libellés inversables « V1 / V2 » au profit de termes agnostiques (*Optimum Nominal* vs *Compromis Coût*, clauses `Vx → Vy`) avec affichage de la révision réelle de la décision (`Décision rév. vX`).
- **Tests** :
  - Ajout du test de ré-arbitrage L3 dans `tests/integration/arbitration-gate.test.ts`, des tests `allowRevision` / `SEALED_SUBJECT` dans `tests/contract/maturity-rules.test.ts`, et de la vérification des directives `style` / `linkStyle` dans `tests/contract/impact-graph.test.ts`.

### Graphe d'Impact Contextualisé par Sujet & Enrichissement IA (LLM)
- **Génération Déterministe Contextualisée (`buildContextualImpactGraph` dans `src/lib/domain/impactGraph.ts`)** :
  - Remplacement du graphe statique par un moteur dynamique générant les nœuds et arêtes directement à partir du sujet sélectionné (critères `functional`/`nfr`/`cost`/`compliance`/`risk`, options, évaluations pondérées `-2..+2`, compromis déclarés, décision, exigences RFP liées et référentiels du projet).
  - Adaptation générique de `simulateCostOptimization()` pour déduire dynamiquement les exigences dégradées, alertes réglementaires et clauses d'extinction sur n'importe quel graphe (déterministe ou généré par IA).
- **Agent Serveur d'Enrichissement IA (`src/lib/server/agents/impactGraphGenerator.ts`) & API (`GET`/`POST /api/projects/[projectId]/subjects/[subjectId]/impact-graph`)** :
  - `GET` retourne instantanément le graphe déterministe calculé depuis la base relationnelle du sujet.
  - `POST` interroge le LLM souverain/Claude (`localLlmClient`) avec validation Zod stricte (`ImpactGraphLlmSchema`) pour produire une analyse de compromis coûts V1 vs cibles V2 sur-mesure, avec repli automatique sur le graphe déterministe si le LLM est indisponible.
- **Interface Utilisateur (`src/lib/components/deliberation/ImpactGraphExplorer.svelte`)** :
  - Sélecteur de sujet en tête de vue synchronisé avec `deliberationStore.activeSubjectId`.
  - Bouton **« Contextualiser / Enrichir par IA (LLM) »**, badge de provenance (`Données du sujet` vs `Contextualisé par IA`) et réinitialisation à la demande.
- **Tests de Contrat** :
  - Extension de `tests/contract/impact-graph.test.ts` (7 tests) couvrant le graphe contextuel multi-domaines (Santé/HDS), la génération LLM validée par Zod et le fallback hors-ligne.

### Graphe Causal d'Impact & Simulateur de Compromis Coût V1 (What-If Simulator)
- **Moteur de Simulation & Modélisation Causal (`src/lib/domain/impactGraph.ts`)** :
  - Modélisation typée des graphes d'arbitrage multicritères à 5 types de nœuds (`requirement`, `compliance`, `cost_constraint`, `decision`, `option`) et 5 types d'arêtes (`satisfies`, `violates`, `based_on`, `tradeoff_degrades`, `enforces`).
  - Simulation de scénarios en direct : bascule entre *Scénario Nominal V2 (100% Conforme)* et *Scénario Optimisé Coût V1 (Compromis & Dégradations)*.
  - Calcul immédiat du rayon d'impact (*blast radius*) : dégradations contractuelles (SLA, RTO/RPO, latence), ruptures réglementaires (DORA, NIS2, RGPD), économies budgétaires (OPEX/CAPEX) et formalisation de la dette technique assumée avec clauses d'extinction (*sunset clauses*).
  - Générateur syntaxique Mermaid vectoriel interactif (`generateMermaidImpactDiagram`) avec sous-graphes et classes CSS distinctes.
- **Interface Utilisateur `ImpactGraphExplorer` (`src/lib/components/deliberation/ImpactGraphExplorer.svelte`)** :
  - Nouveau composant interactif avec sélecteur de scénario What-If en un clic.
  - Bandeau de 4 KPIs d'impact réactifs (Économie V1, Impact Réglementaire, Exigences Dégradées, Dette Assumée).
  - 3 vues complémentaires : Diagramme graphique vectoriel (zoom/pan/plein écran via `MermaidViewer`), Tableau du rayon d'impact par niveau de sévérité (`CRITICAL`, `HIGH`, `MEDIUM`), et Registre de Dette Technique avec bouton de consignation d'ADR de dérogation transitoire.
  - Intégration ergonomique dans la barre de navigation projet (`ProjectEngagementHeader.svelte`) et le routeur de délibération (`src/routes/deliberation/+page.svelte` en mode `graph`).
- **Tests de Contrat & Validation** :
  - Suite de tests contractuels dans `tests/contract/impact-graph.test.ts` (5 tests validant les 5 types de nœuds, le scénario nominal, le compromis V1, la syntaxe Mermaid et l'intégration dans `deliberationStore`).

### Suppression de la Duplication Textuelle Mermaid dans les Dossiers Word HLD
- **Suppression des blocs de code Mermaid bruts superflus (`src/lib/server/projects/documentEngineBridge.ts`)** :
  - Dans la construction des sections de blueprint pour Document Engine (`fragmentToBlueprintBlocks`), suppression de l'émission par défaut des blocs de code textuels (`type: 'code', language: 'mermaid'`) sous la figure vectorielle C4 et le tableau de la chaîne de déploiement.
  - La figure vectorielle C4 (`type: 'figure'`) et le tableau ordonnancé des jalons de déploiement/homologation (`type: 'authored-table'`) sont pleinement suffisants et constituent les artefacts graphiques et structurés de référence dans le document Word (.docx).
  - Préservation de l'option `includeMermaidCode: true` (paramétrable via query string ou options) pour les besoins de débogage ou d'audit technique avancé.
- **Mise à jour de l'API de compilation HLD (`src/routes/api/projects/[projectId]/hld-document-engine/+server.ts`)** :
  - Prise en charge du paramètre de requête `?includeMermaidCode=true` (par défaut `false`).
- **Tests de contrat (`tests/contract/document-engine-bridge.test.ts`)** :
  - Validation de l'absence de blocs textuels Mermaid par défaut et vérification de leur présence conditionnelle sur activation explicite de l'option.
### Documentation Fondamentale : Boucle Fermée de Capitalisation Archinex ↔ LLMOps ↔ Sylva GitOps
- **Manifeste et Diagramme de Boucle Fermée dans le `README.md`** :
  - Ajout d'une section majeure explicitant le moteur fondamental : comment une décision sur un projet X est généralisée via la Porte G4 vers le Knowledge Hub souverain (`LLMOps`).
  - Démonstration des 3 corps conférés à une règle globale par son association à un triplet ontologique (`implemented_by` / `satisfies_clause`) : Corps d'Exécution (template d'hydratation Sylva/Nautobot), Corps de Contrôle (Oracle OPA 15 règles d'or) et Corps de Traçabilité (annotations KRM immuables).
  - Mise à jour de la documentation des commandes de tests et de la porte qualité Smart-Light (`npm run check:sylva` & `npm run verify`).


### Lien Fort Clause <-> Feuille d'Ontologie dans la Couverture KAOS, l'Oracle OPA et les Annotations Sylva/Nautobot (Issue #262)
- **Couverture de Raffinement KAOS (`src/lib/server/edp/refinementCoverage.ts`)** :
  - Consommation formelle du champ `governed_by_clauses?: string[]` sur les entités feuilles (`OntologyEntity`) et des triplets ontologiques portant le prédicat `satisfies_clause`.
  - Priorisation stricte du lien fort déterministe dans `decomposeIntentionClauses()` et `computeRefinementCoverage()` (`findStrongLinkForLeaf()`), garantissant une opposabilité juridique sans recourir au scoring heuristique lexical.
  - Repli propre sur l'appariement par mots-clés (`matchMethod: 'heuristic'`) uniquement pour les clauses ad-hoc non répertoriées.
  - Enrichissement de `ClauseCoverageItem` avec `matchMethod`, `matchedClauseUrn`, `matchedRequirementId` et `tripletId`.
- **Rétro-traçabilité des Clauses dans les Violations OPA Rego** :
  - Enrichissement des violations dans `edp/policies/multi_axis_refinement.rego` et `edp/policies/sylva_golden_rules.rego` avec `violated_clause_urn` (URN doctrinale enfreinte) et `violated_requirement_id` (identifiant d'exigence RFP associé).
  - Ajout des extracteurs dynamiques `get_clause_urn(proj, fallback)` et `get_req_id(proj, fallback)` basés sur `governed_by_clauses`.
  - Intégration de `violated_clause_urn` et `violated_requirement_id` dans `SylvaGoldenRuleViolation` (`src/lib/server/edp/sylvaValidation.ts`) et `MultiAxisOracleViolation`.
  - Interface IHM Phase 4 (`src/lib/components/deliberation/Phase4RefinementHub.svelte`) affichant des liens cliquables vers `/kb/clauses?query=...` et des badges d'exigences cibles pour chaque règle en échec.
- **Empreinte de Traçabilité dans les Artefacts Hydratés (`SylvaWorkloadCluster` & Nautobot)** :
  - Injection dans `composeMultiAxisHydration()` des annotations KRM `archinex.io/satisfied-clauses` et `archinex.io/evaluated-triplets` sur les métadonnées de `SylvaWorkloadCluster`.
  - Répercussion des identifiants de clauses sous forme de Custom Fields (`custom_fields.satisfied_clauses`) et de Tags (`tags`) dans l'inventaire Nautobot 2.x (`syncHydratedInventoryToNautobot`).
- **Tests de Contrat & Script CI** :
  - Ajout de `tests/contract/edp-strong-clause-link.test.ts` (5 tests contractuels couvrant l'extraction d'identifiants, la priorité lien fort, les violations OPA enrichies et la synchronisation Nautobot).
  - Mise à jour de `scripts/check-sylva-golden-rules.ts` (`npm run check:sylva`) pour valider et afficher les annotations de traçabilité.

### Knowledge Hub Souverain : Source de Vérité Doctrinale, Ontologique & Porte G4 Stateless (Issue #253, Épopée #251)
- **Client d'Ontologie SI (`src/lib/server/edp/ontologyClient.ts`)** :
  - Interrogation en priorité absolue du Knowledge Hub souverain (MauriceIsrael/LLMOps) via son endpoint d'export REST (`/api/knowledge/ontology/export`).
  - Fallback gracieux et déterministe sur les fixtures scellées (`tests/fixtures/edp/ontology_export.json`) en environnement de test ou de développement hors-ligne.
  - Interdiction stricte de repli silencieux en environnement de production (`NODE_ENV=production`) si le Knowledge Hub est inaccessible.
- **Service Doctrinal (`src/lib/server/doctrine/doctrineService.ts`)** :
  - Consommation prioritaire des règles de conformité et du contexte doctrinal auprès du Knowledge Hub LLMOps (`/api/knowledge/context`).
  - Fallback propre sur l'instantané scellé (`llmops-sealed-snapshot.json`) en environnement hors-ligne ou test non-production, avec filtrage par domaines et mots-clés du sujet.
  - Zéro fabrication de règles en mode déconnecté en environnement de production (`items: []`, `offline: true`).
- **Porte G4 — Capitalisation Souveraine Découplée (`src/lib/server/projects/capitalizationDb.ts`)** :
  - Transmission directe des nouveaux actifs (`new_asset`) et amendements de règles (`amendment`) vers l'API de révision de LLMOps (`POST /api/knowledge/candidates`).
  - Découplage complet sans dépendance ni écriture de fichiers locaux sur le filesystem hôte.
  - Propagation de l'identité expert (`actorEmail`) dans les en-têtes HTTP de soumission.
- **Client LLMOps (`src/lib/server/llmops/client.ts`)** :
  - Ajout des méthodes `getOntologyExport()` et `getBaseUrl()`.
- **Tests de Contrat (`tests/contract/knowledge-hub-source-of-truth.test.ts`)** :
  - 9 tests de contrat automatisés validant la priorité Hub, le repli contrôlé hors-ligne, le verrouillage de production et la transmission dématérialisée en Porte G4.

### Documentation Opérationnelle de Restauration de Base de Données et Comptes Utilisateurs
- **Guide Opérationnel de Sauvegarde & Restauration (`docs/backup-restore.md`)** :
  - Procédure détaillée pas-à-pas pour restaurer une ancienne base de données SQLite (`dev.db.bak` ou cliché externe) dans Archinex.
  - Spécification exhaustive de la gestion du mode SQLite WAL (`dev.db-wal`, `dev.db-shm`) : rôle du journal d'écriture séquentiel, nature volatile de l'index SHM, danger de corruption par rejeu croisé (*Cross-WAL replay*), procédure de purge obligatoire avant restauration et méthodes de sauvegarde cohérentes (`PRAGMA wal_checkpoint(TRUNCATE)`, `VACUUM INTO`).
  - Documentation de la persistance des comptes utilisateurs (`users`, `kb_profiles`, `casbin_rule`), de la préservation intégrale des mots de passe hachés existants, du rafraîchissement non destructif via `npx prisma db seed` (upsert), et de la réinitialisation de mot de passe administrateur (`prisma/bootstrap-admin.ts`).
  - Procédures de vérification immédiate post-restauration en ligne de commande et instructions pour les environnements conteneurisés Docker.
  - Liens et intégration dans le guide de démarrage neuf (`docs/fresh-install.md`) et le guide développeur (`docs/developer-guide.md`).
### Export HLD & Interopérabilité Document Engine / Document Studio (Phase 3 « Rendu & Homologation »)
- **Passerelle d'exportation documentaire Document Engine (`src/lib/server/projects/documentEngineBridge.ts`)** :
  - Traduction sans perte du dossier de conception HLD assemblé sous Archinex vers les contrats `ProjectedGraph` et `Blueprint` du compilateur Document Engine.
  - Extraction sémantique des diagrammes Mermaid (`parseMermaidToGraphElements`) vers le `ProjectedGraph` et génération de blocs `figure` Document Engine, produisant de véritables diagrammes d'architecture graphiques (vectoriels PNG haute définition avec palettes de composants, typologies et flux) directement incorporés dans les documents Word (`.docx`), accompagnés du code source Mermaid.
  - **Intégration de la Chaîne de Déploiement Sécurisée & Homologation (`deploymentSequenceMermaid`)** :
    - Analyse lexicale des diagrammes de séquence Mermaid (`parseMermaidSequenceToElements`) extrayant acteurs, participants, notes de phases, et interactions ordonnées.
    - Alimentation automatique de la collection de processus `scenarios` (`ProjectedScenario` et étapes `steps` avec références de relations) dans le `ProjectedGraph` de Document Engine.
    - Génération dans le Blueprint Word d'une sous-section dédiée avec tableau structuré des jalons d'homologation (`authored-table` avec colonnes `Étape`, `Phase / Contexte`, `Émetteur`, `Destinataire`, `Opération / Contrôle`) et bloc de code Mermaid source.
  - Structuration du livrable en sections complètes avec synthèse exécutive, tableau de métadonnées du dossier, blocs de décisions formalisées, contexte, exigences rattachées, comparaison des options multicritères, schémas Mermaid C4 et séquences d'homologation.
  - Gestion des formats `.docx` (Word typographié avec pagination et styles), `.md` (Markdown pur) et `.pdf`.
  - Résilience et détection de disponibilité de l'API Document Engine (`http://localhost:3001` par défaut, configurable via `DOCUMENT_ENGINE_URL`) avec exception dédiée `DocumentEngineUnavailableError`.
- **Modèle de Domaine HLD (`src/lib/domain/hldFragment.ts`)** :
  - Enrichissement de `HldFragment` et `HldFragmentInput` avec `deploymentSequenceMermaid?: string`, généré automatiquement via `generateDeploymentSequenceDiagram` lors de la délibération lorsqu'une option est retenue.
  - Intégration de la section correspondante dans le rendu Markdown du fragment (`renderHldFragmentMarkdown`).
- **Nouvelle Route d'API (`src/routes/api/projects/[projectId]/hld-document-engine/+server.ts`)** :
  - Endpoint de génération en direct (`GET /api/projects/:projectId/hld-document-engine?format=docx|markdown|pdf`) renvoyant le flux binaire avec les en-têtes MIME et `Content-Disposition` appropriés.
  - Endpoint de contrôle d'état (`GET ?action=check`) signalant la disponibilité du moteur et fournissant l'URL du cockpit Document Studio.
- **Interface Utilisateur en Phase 3 (`src/lib/components/deliberation/HldFragmentView.svelte`)** :
  - Visualisation interactive du diagramme de séquence de la chaîne de déploiement et d'homologation directement sous le schéma d'architecture cible.
  - **Pastille de Connectivité & Garde Document Engine (`DocumentEngineStatusBadge.svelte`, `/api/document-engine/health`)** :
    - Affichage de la pastille de connectivité Document Engine en direct (style badge LLMOps) dans le bandeau supérieur de l'application (`+layout.svelte`) et dans la barre d'outils HLD.
    - Statut réactif `connected` (pastille verte pulsante), `offline` (ambre / hors ligne) et `checking` (spinner interactif) permettant de re-tester la connexion d'un clic.
    - **Garde préventive du bouton « Générer HLD Word (.docx) »** : le bouton est automatiquement grisé et désactivé avec infobulle pédagogique tant que Document Engine n'est pas joignable (port 3001), évitant les requêtes en échec 503 silencieuses.
    - Toasts visuels explicites guidant immédiatement l'utilisateur sur la commande à exécuter (`npm run server` dans le dossier `document-engine`).
  - Ajout du bouton de rebond **« Document Studio »** ouvrant le cockpit de rédaction dans un nouvel onglet (`http://localhost:5174`).
- **Tests de Contrat & Validation (`tests/contract/document-engine-status.test.ts`, `tests/contract/document-engine-bridge.test.ts`, `tests/contract/hld-fragment.test.ts`)** :
  - Tests automatisés validant la détection de connectivité, le basculement dynamique d'état, les notifications et le blocage préventif du bouton.


### Découplage de la Persistance d'État, du Code Applicatif et du Knowledge Hub (Lot A7, Issues #251, #252 & #253)
- **Exclusion et Purge des Artefacts de Persistance et d'Évaluation du Contrôle de Version (`.gitignore`)** :
  - Désindexation du suivi Git des rapports et résultats d'évaluation (`eval-results/`), des artefacts de projets locaux (`projects/001-veille-techno/`) et d'un résidu de base de test SQLite binaire (`prisma/prisma/e2e-tmp.db`).
  - Ajout des règles d'exclusion strictes dans `.gitignore` pour bloquer définitivement tout ajout de bases SQLite (`*.db`, `*.sqlite`, `prisma/**/*.db*`), d'artefacts d'évaluation (`eval-results/`) et d'arborescences de projets locaux (`projects/*`), tout en préservant les répertoires de politiques globales (`projects/000-global/`).
- **Éradication des Replis Silencieux & Respect des Règles Fail-Fast (Issues #252 & #253)** :
  - **Démonstration sans complaisance (`scripts/build-lulu-demo.ts`)** : suppression de tout fallback gracieux masquant l'absence d'évaluation réelle ; échec franc immédiat si `eval-results/resultat-1.json` n'est pas présent sur disque.
  - **Persistance EDP opposable (`src/routes/api/projects/[projectId]/subjects/[subjectId]/edp/+server.ts`)** : suppression des 4 blocs `try/catch { // Fallback en mémoire }` ; toute défaillance de la base relationnelle Prisma est désormais immédiatement propagée en HTTP 500 pour être visible par l'architecte et les tests.
  - **Autorité Doctrinale LLMOps & Refus des Mocks en Production (`src/lib/server/edp/ontologyClient.ts`)** : `loadOntologyCatalog` interroge le Hub distant via `LLMOPS_BASE_URL` et lève une exception explicite et immédiate en cas d'indisponibilité ou d'absence de configuration en production (aucun mock en dur ni fixture par défaut tolérés hors contexte de test).
  - **Assainissement des Schémas de Production (`src/lib/schemas/sylva-workload-cluster.schema.json`)** : migration du schéma officiel Sylva hors du répertoire de fixtures (`tests/fixtures/`) vers le répertoire applicatif `src/lib/schemas/` afin que le moteur de code ne référence plus jamais de fixture en production.
- **Garde-Fou Contractuel d'Isolation & Non-Complaisance (`tests/contract/persistence-isolation-guard.test.ts`)** :
  - 6 tests de contrat validant l'absence de base de données SQLite binaire dans Git, l'exclusion d'artefacts d'évaluation, le respect du `.gitignore`, l'intégrité de l'arborescence des projets, ainsi que l'interdiction absolue des fallbacks gracieux et mocks par défaut.
- **Documentation d'Architecture (`ARCHITECTURE.md`)** :
  - Ajout de la section §10 formalisant le découplage tri-partite entre le Moteur Logiciel Stateless (`archinex`), la Persistance d'État Applicatif (base Prisma PostgreSQL/SQLite) et l'Autorité Doctrinale Souveraine (`LLMOps` via API/MCP).
### Réactivité du Passage des Jalons & Affichage Découplé des Critères dans la Matrice d'Options
- **Réactivité Immédiate des Critères et Options (`src/lib/components/deliberation/OptionsMatrix.svelte`, `SubjectThreadView.svelte`)** :
  - Remplacement des mutations en place (`criteria.push()`, `options.push()`, `evaluations.push()`) par des réassignations immuables avec propagation ascendante d'événements (`onCriteriaChanged`, `onOptionsChanged`, `onEvaluationsChanged`).
  - Priorisation du rapport calculé en temps réel (`computedReport`) sur le rapport statique initial dans `SubjectThreadView`, permettant au bandeau de maturité (`MaturityStepper`) de basculer instantanément la carte « Critères de choix définis » au vert dès le 2ᵉ critère ajouté sans exiger de rechargement ou re-sélection du sujet.
- **Affichage Découplé et Résilient de la Matrice d'Alternatives (`OptionsMatrix.svelte`)** :
  - Les critères saisis sont désormais immédiatement affichés en lignes même si aucune option d'architecture n'a encore été posée (au lieu de masquer l'intégralité du tableau sous l'état « Matrice non alimentée »), avec une colonne d'invitation explicite à ajouter des options.
  - Réciproquement, les options créées sont visualisées en colonnes même en l'absence temporaire de critères.
  - L'état « Matrice non alimentée » n'apparaît désormais que lorsque les critères et les options sont tous deux vides.
- **Tests de Contrat (`tests/contract/options-matrix-view.test.ts`)** :
  - Ajout des tests validant le rendu partiel des critères sans options, des options sans critères, et la condition stricte d'affichage de la matrice vide.

### Restauration de l'Encodage UTF-8 et Élimination du Mojibake (USER_GUIDE.md, CHANGELOG.md, engagementsDb.ts)
- **Correction du double encodage UTF-8 / Windows-1252** :
  - Restauration intégrale des caractères accentués français (`é`, `è`, `à`, `ê`, `ô`, `î`, `ç`), ligatures et symboles typographiques (`—`, `«`, `»`, `·`) altérés par une conversion intempestive UTF-8 → CP1252 → UTF-8 dans `USER_GUIDE.md` (1 143+ occurrences réparées) et `CHANGELOG.md` (2 680+ occurrences réparées).
  - Suppression du BOM UTF-8 superflu (`\ufeff`) en tête de fichier.
  - Correction de la coquille d'échappement ASCII Bell (`\a`) sur les identifiants démo dans `USER_GUIDE.md` (`admin@archinex.local` / `admin123`).
  - Restauration des commentaires et libellés dans `src/lib/server/engagementsDb.ts`.

### Harmonisation des Labels Métier, Suppression des Slogans Superflus & Navigation à 2 Niveaux Projet/Sujet (Pattern A)
- **Éradication du Jargon de Spécification et des Badges Slogans Superflus** :
  - Suppression dans toute l'IHM (`/deliberation`, `/workspaces`, `/workspaces/new`, `/kb`, `/knowledge`, `/dashboard`, `/benchmarks`) des codes internes de spécification (`Porte G3`–`G7`, `K13`–`K22`, `Contrat 1.9`/`1.11`, `Lot A2`, `Invariant II`/`VI`, valeurs d'énumérations brutes `L0_named`, `L3_decided`, `L5_frozen`, `supports`/`violates`, `false_strong`).
  - Suppression des badges et bandeaux slogans superflus (`100% Local & Souverain`, `100% Souverain & Local`, `Anonymisation Souveraine`, rappels philosophiques *« Patrimoine de Connaissances Commun … valide de facto »* et *« Règle d'or Archinex »*) dans `ProjectEngagementHeader.svelte`, `src/routes/workspaces/+page.svelte`, `src/routes/workspaces/new/+page.svelte`, `CreateWorkspaceDialog.svelte`, `WorkspaceManagerDialog.svelte`, `CorpusAppropriationHub.svelte`, `CapitalizationPanel.svelte` et `DecisionGuideModal.svelte`.
- **Hiérarchie Ergonomique à 2 Niveaux Projet vs Sujet (Pattern A)** :
  - **En-tête global (`src/routes/+layout.svelte`)** : ajout d'une pastille compacte d'engagement actif (`data-testid="active-engagement-pill"`) renvoyant directement vers `/workspaces`, en remplacement de l'ancien panneau massif *« Projet & Engagement Actif : »* qui encombrait `/deliberation`.
  - **Barre de navigation à 2 niveaux (`ProjectEngagementHeader.svelte`)** : séparation visuelle explicite entre l'échelle **Projet** (*Phase 1 · Corpus & Règles*, *Tableau des Sujets*) et l'échelle **Sujet** (*Phase 2 · Délibération → Phase 3 · Rendu HLD → Phase 4 · Raffinement*).
  - **Barre de contexte Sujet 1 ligne (`Phase3SubjectSelector.svelte`)** : remplacement de la grille de cartes par une barre compacte 1 ligne (`← Tableau`, navigation rapide `◀`/`▶` entre sujets, tiroir de sélection à la demande).
### Alignement RBAC & Gestion des Erreurs du Banc d'Évaluation KB (`/kb/evals` - Porte G6)
- **Contrôle d'Accès RBAC Strict & Alignement LLMOps (`src/routes/kb/evals/+page.server.ts`, `src/routes/kb/evals/+page.svelte`)** :
  - Correction du calcul de `canEvaluate` : les droits d'évaluation et d'annotation de la vérité terrain exigent désormais strictement le rôle `kb:evaluate` ou `kb:maintain` (aligné avec les invariants de souveraineté et de séparation des fonctions du Hub LLMOps).
  - Remplacement de la déduction erronée basée sur `user.role === 'admin'` ou `kb:admin` par la vérification conjointe des rôles locaux et distants issus de `llmopsClient.getMe()`.
  - Désactivation du bouton « Lancer le Benchmark de Rappel » (`btn-run-benchmark`) pour les utilisateurs en lecture seule avec infobulle explicative et affichage d'un bandeau d'information contextuel (*Mode Consultation (Lecture seule)*).
- **Propagation Explicite des Erreurs et Motifs Rejetés 403 (`src/lib/server/llmops/client.ts`, `src/routes/api/knowledge/evals/[datasetId]/runs/+server.ts`)** :
  - Extraction prioritaire de `body.reason` ou `body.error` renvoyé par le Hub lors d'un refus HTTP 403 (ex. `@admin needs the 'kb:evaluate' role.`), évitant le message d'erreur générique `Erreur HTTP 403`.
  - Retour d'un statut HTTP 403 avec code `forbidden` au lieu d'une erreur 400 indifférenciée sur la route API `/api/knowledge/evals/:datasetId/runs`.
- **Tests de Contrat & Robustesse (`tests/contract/evals-benchmark.test.ts`, `tests/helpers/fakeLlmops.ts`)** :
  - Ajout des tests de contrat vérifiant le refus 403 pour un non-évaluateur sur `runEvalBenchmark()` et sur la route API, ainsi que le rendu SSR du mode consultation.

### Visibilité & Persistance des Brouillons de Clauses Vérifiables (`/kb/clauses`)
- **Persistance Directe & Invalidation Réactive du Cache (`LLMOpsClient`, Issue #99)** :
  - Invalidation immédiate du cache en mémoire `kb:` et `compliance:` lors de la soumission d'une clause de vérification en brouillon via `submitDraftClause()` (`src/lib/server/llmops/client.ts`), évitant que l'affichage de `/kb/clauses` reste figé sur la réponse mise en cache pendant 30 secondes.
  - Identification explicite du canal de persistance (`channel: 'asset_check'` vs `channel: 'candidate'`) dans le retour de l'API `/api/kb/clauses/[assetId]/save-draft`.
- **Expérience Utilisateur & Navigation Réactive (`src/routes/kb/clauses/+page.svelte`)** :
  - Bascule automatique vers l'onglet **« À relire »** dès l'enregistrement d'une clause en brouillon sur un contrôle sans clause, avec affichage d'un bandeau de confirmation contextuel vert en haut de page.
  - Aiguillage explicite vers la boîte de révision (`/kb/reviews`) avec lien direct lorsque l'enregistrement fait l'objet d'un repli vers les candidats d'amendement.

### Synchronisation Automatique des Vecteurs d'Embeddings & Retrait du Codage en Dur `toy-bow` (Décision D6 / A12)
- **Hydratation de `EMBEDDING_MODEL` et `EMBEDDING_OLLAMA_URL` depuis `.env` (`src/lib/server/similarity/encoder.ts`)** :
  - `configuredModel()` et `resolveEncoder()` chargent désormais les variables définies dans `.env` (via `parseDotEnvFile()`) lorsque `process.env` n'est pas pré-hydraté (ex. sous `vite dev`), sélectionnant fidèlement le modèle d'embeddings configuré (ex. `bge-m3` sur `EMBEDDING_OLLAMA_URL`) au lieu de retomber sur `toy-bow`.
- **Synchronisation Automatique et Transparente des Vecteurs (`src/lib/server/similarity/embeddings.ts`)** :
  - Ajout de `ensureEmbeddingsSynced()` (avec déduplication des requêtes concurrentes par modèle) et `needsEmbeddingSync()`.
  - Synchronisation automatique déclenchée côté serveur lors du contrôle de santé KB (`/kb/dashboard`, `GET /api/knowledge/health`), après chaque publication scellée (`POST /api/knowledge/publications`), et avant toute recherche sémantique (`POST /api/knowledge/similar`, `POST /api/kb/clauses/[assetId]/try`) ou évaluation (`POST /api/knowledge/similarity-evals/[datasetId]`).
- **Suppression du Bouton Manuel « Synchroniser les Vecteurs » & Retrait de `toy-bow` en Dur** :
  - Suppression du bouton technique manuel sur `/kb/dashboard` au profit d'un indicateur d'état automatique (*« Index sémantique à jour »* / *« Indexation automatique en cours… »*) et affichage dynamique du modèle configuré et de sa dimension.
  - Suppression de `{ model: 'toy-bow' }` codé en dur dans `SimilarityEvaluationPanel.svelte` et utilisation de `detectPossibleDuplicateAsync()` avec l'encodeur configuré dans `cascadeProposer.ts` et `cascadeService.ts`.

### Horizon 1 Phase 4 : Export GitOps Sylva Natif, Collecte Temps Réel Nautobot → Oracle OPA & Module VPN 2.2+ (Épique #241 — Issues #238, #239, #240)
- **Export GitOps Direct vers un Dépôt `sylva-core` (`src/lib/server/edp/sylvaGitopsExport.ts`, Issue #238)** :
  - Sérialisation déterministe et assainie (`sanitizeManifests`) du descripteur `SylvaWorkloadCluster` vers `workload-clusters/<cluster-name>/values.yaml` et `workload-cluster.yaml` directement consommables par FluxCD.
  - Ouverture automatique de Pull Request (GitHub REST API) ou Merge Request (GitLab API v4) sur une branche dédiée `gitops/sylva-<cluster>-rev<N>` avec repli local en bundle GitOps si aucun dépôt distant n'est configuré.
  - Garde OPA bloquante (`HTTP 409 Conflict`) interdisant tout export GitOps tant que le verdict de l'Oracle OPA est `violated`.
- **Collecte Temps Réel (Pull SSoT & Webhook) depuis Nautobot 2.x vers l'Oracle OPA (`src/lib/server/edp/nautobotSync.ts`, `src/routes/api/webhooks/nautobot/+server.ts`, Issue #239)** :
  - Implémentation de `pullLiveInventoryFromNautobot()` lisant en direct `/api/dcim/devices/`, `/api/circuits/circuits/`, `/api/tenancy/tenants/` et `/api/vpn/` lors de l'action `verify` (« Exécuter l'Oracle OPA »).
  - Détection immédiate en `VIOLATED` de toute modification manuelle effectuée par un opérateur dans l'interface web de Nautobot (`http://localhost:8080`) : changement de profil serveur, suppression/détachement du tenant partenaire `org-lot3-mno`, contournement du DEA `dea-lot1-01` ou dégradation de la suite de chiffrement IPsec.
  - Ajout de l'endpoint `POST /api/webhooks/nautobot` pour la réévaluation automatique sur événement Webhook Nautobot et affichage du badge de source (`Nautobot 2.x Live (Pull SSoT)`, `Webhook Nautobot Temps Réel`, `Simulateur de Dérive CMDB`) dans `Phase4RefinementHub.svelte`.
- **Modélisation Native des Tunnels IPsec dans le Module VPN de Nautobot 2.2+ (`src/lib/server/edp/nautobotSync.ts`, Issue #240)** :
  - Instanciation idempotente via `/api/vpn/` des objets `vpn.IKEProposal` (`ike-prop-lot3-aes256gcm-dh20`), `vpn.IPSecProposal` (`ipsec-prop-lot3-esp-aes256gcm`), `vpn.VPNProfile` (`vpn-prof-interco-lot3-s6a`) et `vpn.VPNTunnel` (`tun-ipsec-esp-lot3-secgw1`) en complément du `circuits.Circuit` (`link-ip-lot3-secgw1`).
  - Ajout du raccourci `VPN Tunnels ↗` (`http://localhost:8080/vpn/vpn-tunnels/`) dans la Phase 4 et du test de contrat `tests/contract/edp-horizon1-gitops-diffsync-vpn.test.ts`.

### Suite d'Intégration Sylva, Validation de Schéma KRM & Règles d'Or OPA (Smart-Light Gate)
- **Validation Formelle contre le Schéma CRD Sylva (`tests/fixtures/sylva/`)** :
  - Export et formalisation du schéma JSON Schema Draft-07 et de la CustomResourceDefinition Kubernetes pour `SylvaWorkloadCluster` (`workloadcluster.sylva.org/v1alpha1`).
  - Validation exhaustive de la structure générée par l'hydratation multi-axes (`spec.capi_providers`, `spec.units`, `spec.baremetal_hosts`, `spec.machine_deployments`).
- **Évaluateur des 15 Règles d'Or d'Enforcement Sylva (`edp/policies/sylva_golden_rules.rego`)** :
  - Implémentation en Rego v1 des 15 règles d'or télécom de Sylva : CNI Cilium mandataire, CAPI `capm3` + `cabpr` (RKE2), OS SLE Micro durci, admission controller Kyverno actif, observabilité monitoring telco, load-balancer MetalLB, secrets Vault obligatoires pour les pools NIS2, méta-CNI Multus et opérateurs SR-IOV actifs pour le dataplane DPDK, `hostSelector.matchLabels` sur `host-group`, labels de pools RKE2 `sylva.org/pool` et `dataplane`, CPU Manager statique et Topology Manager single-NUMA pour DPDK, adresses BMC Redfish virtuelles et adresses MAC de boot valides.
- **Service de Validation & Test d'Intégration Démo (`sylvaValidation.ts` & `edp-sylva-integration-schema-and-rules.test.ts`)** :
  - Nouveau module serveur `src/lib/server/edp/sylvaValidation.ts` intégrant `validateSylvaWorkloadClusterSchema` (Ajv) et `evaluateSylvaGoldenRules` (OPA).
  - Suite de tests Vitest validant le cas nominal `seed:demo` (§14 Lulu Lot 3 ↔ Lot 1), le rejet des schémas invalides, la détection précise des 15 dérives de production, et la réconciliation biunivoque entre les nœuds Nautobot et les hôtes bare-metal Sylva.
- **Porte Qualité Unifiée Smart-Light (`scripts/verify.mjs` & `scripts/check-sylva-golden-rules.ts`)** :
  - Nouveau point d'entrée CLI `npm run check:sylva` (`scripts/check-sylva-golden-rules.ts`).
  - Intégration dans `scripts/verify.mjs` sous une 2e étape dédiée, garantissant une exécution ultra-rapide (< 100ms) et conservant un pipeline PR unique (`verify.yml`) sous les 3 minutes.

### Unification de l'Administration des Comptes & Enrôlement Automatique JIT (Archinex SSoT)
- **Source Unique de Vérité (SSoT) pour les Comptes Archinex & LLMOps** :
  - Centralisation intégrale du cycle de vie des identités et des droits dans Archinex : la création, la modification et l'assignation de domaines d'expertise synchronisent immédiatement le registre souverain LLMOps (`data/kb/owners.yaml`).
  - Suppression définitive des messages invitant l'utilisateur à faire des démarches administratives complexes ou de synchronisation manuelle (« Compte non inscrit dans le registre... demandez à un administrateur »).
- **Auto-Enrôlement Transparent à la Volée (Zero-Touch JIT Provisioning)** :
  - Implémentation de `ensureArchinexUserRegisteredInLlmops(email)` dans `src/lib/server/accountsAdmin.ts`.
  - Prise en charge automatique sur les points d'entrée doctrinaux (`/kb/me`, `/kb/reviews`, `/kb/reviews/[id]`, `/api/knowledge/me`, `/api/knowledge/reviews/inbox`) : en cas de réponse 403 `not_registered`, Archinex auto-inscrit immédiatement l'expert auprès de LLMOps selon son profil local et relance la requête de manière transparente.
- **Amorçage Idempotent au Démarrage (`prisma/seed.ts`)** :
  - Synchronisation automatique et non bloquante des profils de démonstration (`@admin-lead`, `@sec-expert`) vers LLMOps dès l'exécution de `db:reset` ou `seed`. Si LLMOps n'est pas encore démarré, l'enrôlement JIT prend le relais au premier accès sans erreur.
- **Tests de Contrat & Robustesse** :
  - Ajout de `tests/contract/unified-account-ssot.test.ts` validant le provisionnement JIT, l'auto-synchronisation à la création de compte et la création à la volée de profil KB local.
  - Conformité complète aux vérifications TypeScript et diagnostics Svelte (`svelte-check` 0 erreurs, 0 avertissements).

### Correction Synchronisation Matrice de Couverture & Registre LLMOps
- **Synchronisation Automatique Lors de l'Édition (`updateCentralizedAccount`)** :
  - La modification des domaines de responsabilité et des rôles KB depuis la fiche détaillée (`AdminAccountSheetDialog`) est désormais automatiquement synchronisée avec LLMOps (`PUT /api/knowledge/owners`), éliminant la nécessité d'un bouton secondaire distinct.
  - Extension du schéma de validation `UpdateAccountSchema` (`PATCH /api/admin/accounts`) avec `registerInLlmops`.
- **Résilience d'Autorisation & Rebond `kb:admin` (Fallback)** :
  - Correction de l'erreur `403 Forbidden` (`the 'kb:admin' role or token scope is required`) en cas d'appel de gouvernance initié par un compte local non encore inscrit : rebond automatique transparent sur l'identité d'administration déclarée dans le registre LLMOps (ex: `@maintainers`).
  - Ajout du scope `kb:admin` dans les configurations d'authentification de service local (`scripts/serve_local.py`).
- **Mise à Jour Dynamique de la Matrice & Résorption des Groupes Orphelins** :
  - Mise à jour en direct de la vue d'ensemble par domaine (`domainsOverview`) dès qu'un domaine technique est associé à un compte utilisateur (`hasAccount: true`, e-mail et nom affichés).
  - Filtrage des groupes génériques orphelins : un groupe sans e-mail dont tous les domaines ont été réaffectés à des experts nominatifs est automatiquement retiré du bandeau d'alerte des responsables sans compte.
- **Tests de Contrat Exhaustifs** :
  - Ajout de `tests/contract/coverage-matrix-sync.test.ts` validant le cycle complet : détection d'orphelin, création d'expert, mise à jour de la matrice, synchronisation lors de modifications et rebond d'autorisation 403.

### Interface Simplifiée de Création de Compte & Sélecteur de Domaines LLMOps (#76)
- **Séparation Nette des Domaines de Responsabilité et des Rôles** :
  - Distinction formelle entre les compétences techniques/métier (*Domaines de responsabilité* : périmètre d'autorité d'un expert sur les clauses, ex: `3GPP conformance`, `5g-security`, `telecom-core`) et les habilitations d'action (*Rôles projet* et *Rôles doctrine LLMOps* : `kb:review`, `kb:maintain`, `kb:evaluate`, `kb:admin`).
- **Nouveau Composant Visuel `DomainsPicker.svelte`** :
  - Remplacement de la saisie textuelle à l'aveugle par un sélecteur interactif alimenté dynamiquement par le registre LLMOps (`ownersRegistry.domains`).
  - Ajout de filtres thématiques (`Tous`, `3GPP & Télécom`, `Sécurité & Conformité`, `Architecture & Cloud`), de badges cliquables et de recherche en temps réel.
  - Ajout de raccourcis 1-clic préconfigurés : **`+ Pack 3GPP`** (`conformance`, `interoperability`, `telecom-core`, `mobile-core`, `5g-security`, `network-exposure`, `sba`, `mission-critical-security`) et **`+ Pack Sécurité`** (`security`, `security-architecture`, `hardening`, `cryptography`, `vulnerability-management`, `iam`, `compliance`).
- **Dérivation Automatique du Handle LLMOps & Expérience Épurée** :
  - Dérivation instantanée du handle (ex: `@prenom-nom`) à partir de l'email ou du nom renseigné, sans forcer la saisie manuelle.
  - Suppression des boutons superflus et automatisation de l'inscription dans le registre LLMOps.
  - Intégration transparente dans `AdminCreateAccountDialog` et `AdminAccountSheetDialog` (fiche profil utilisateur).
- **Tests de Contrat & Validation de Non-Régression** :
  - Ajout de `tests/contract/simplified-account-creation.test.ts` validant la création d'expert multi-domaines 3GPP, la dérivation automatique de handle et la payload envoyée au registre LLMOps.
  - Validation complète des tests de contrat centralisés (`tests/contract/issue_76_centralized_accounts.test.ts`).
### Rationalisation Ergonomique du Menu « Knowledge Hub »
- **Unification de la Navigation autour de la Base de Connaissance (`src/routes/+layout.svelte`)** :
  - Regroupement de l'ensemble des mini-applications de la Knowledge Base dans un menu latéral dédié **« Knowledge Hub »** (barre latérale desktop étendue/réduite et tiroir mobile), supprimant la dispersion hétérogène entre le menu gauche et le menu caché sous l'avatar utilisateur.
  - Allègement du menu utilisateur en haut à droite (limité à l'identité du compte connecté, son rôle et l'action de déconnexion).
  - Structuration progressive des sous-menus en **3 paliers ergonomiques** distingués par des séparateurs visuels (`role="separator"`) :
    1. **1. Visualisation & Exploration** : *Base de Connaissance* (`/knowledge`), *Profil Expert KB* (`/kb/me`), *Référentiels & Couverture* (`/kb/frameworks`).
    2. **2. Doctrine & Rédaction** : *Atelier de Doctrine* (`/kb/workshop`), *Clauses vérifiables* (`/kb/clauses`).
    3. **3. Validation & Évaluation** : *Boîte de Revue KB* (`/kb/reviews` — badge `G5`), *Banc d'Évaluation KB* (`/kb/evals` — badge `G6`), *Tableau de Bord & Publication* (`/kb/dashboard` — badge `G7`).
  - Traduction complète des clés de navigation dans les 4 dictionnaires (`fr-FR.json`, `en.json`, `en-UK.json`, `es.json`) et ajout du test de contrat `tests/contract/knowledge-hub-menu.test.ts`.

### Correction Résilience Brouillons Télégraphiques & KPI Délibération (`seed:demo`)
- **Résilience Itérabilité `draft.suppose` & Tableaux Télégraphiques** :
  - Correction de l'erreur `TypeError: draft.suppose is not iterable` survenue lors de l'accès à la vue Délibération / Board sur des engagements ou démos n'ayant pas initialisé la structure de brouillon complète.
  - Sécurisation du calcul de cumul CAPEX dans `DeliberationDashboardKpis.svelte` avec parcours défensif `draft?.suppose ?? []`.
  - Sécurisation du moteur de rendu `renderTelegraphicDraft` (`src/lib/domain/telegraphic.ts`) face aux brouillons partiels (protection sur `retenu`, `suppose`, `conflit`, `manque`).
  - Normalisation et assainissement automatique des brouillons dans `deliberationStore` (`activeDraft`, `selectEngagement`, `initFromDb`) et `src/lib/server/engagementsDb.ts`.
  - Complétude du brouillon télégraphique généré dans `scripts/seed-demo.ts` pour le sujet §14 (injections de `section_id`, `subject`, `maturity`, `suppose`, `retenu`, `conflit`, `manque`).
  - Ajout des tests de contrat de résilience dans `tests/contract/telegraphic-draft.test.ts` et `tests/contract/seed-demo-self-contained.test.ts`.

### Anonymisation Complète du Dossier Réel de Démonstration (« Lulu »)
- **Anonymisation Exhaustive Docs, Code, Tests et Jeux d'Essai** :
  - Remplacement et anonymisation intégrale de toute référence spécifique au profit du pseudonyme souverain « Lulu » sur l'ensemble de l'application (documentation, scripts, tests de contrat, tests E2E, rapports d'évaluation et corpus d'exemples).
  - Renommage des répertoires de jeux d'essai : `examples/lulu-ingested/` et `examples/lulu-noc/`.
  - Renommage des scripts et suites de test : `scripts/build-lulu-demo.ts`, `tests/e2e/browser/lulu-demo.spec.ts`, et script npm `demo:lulu`.
  - Normalisation des identifiants métier : `lulu-lot1-noc`, `SUBJ-LULU-*`, `DOC-LULU-*`, `run_lulu_live_j0`.
  - Validation complète de non-régression : 100 % de la suite de tests (144 fichiers de test, 1099 tests passants) validée.

### Démonstrateur Autonome seed:demo sur Base Vierge & Idempotence
- **Auto-Bootstrap de la Démo §14 (scripts/seed-demo.ts)** :
  - Élimination de la dépendance à un état préalable de la base : le script auto-initialise de manière idempotente le projet lulu-avec-options-et-criteres-proposes, l'engagement et le sujet §14 dès qu'ils sont absents.
  - Auto-provisionnement de l'administrateur démo (dmin@archinex.local / dmin123) et des règles d'autorisation Casbin sur base vierge pour garantir un accès immédiat à l'IHM.
  - Ajout du test de contrat 	ests/contract/seed-demo-self-contained.test.ts validant l'exécution sur base totalement vierge et l'idempotence des passages successifs.

### Socle Ontologique 6 Concepts SI/Telco, Cumul de Variantes Sylva, Réconciliation Multi-Objets (§14) & Synchronisation Live Nautobot 2.x (`npm run seed:demo`)
- **Enrichissement du Socle Ontologique (`tests/fixtures/edp/ontology_export.json`)** :
  - Couverture complète des **6 grands concepts HLD SI/Telco** (`telco_cloud_platform`, `interconnection_gateway`, `storage_data_persistence`, `iam_security_zerotrust`, `observability_noc_soc`, `resilience_drp_continuity`), **18 sous-axes obligatoires (`requires_aspect`)** et **21 feuilles d'implémentation (`implemented_by`)**.
  - Positionnement de **SUSE Telco Cloud & Sylva** par défaut sur l'axe `compute_substrate` avec support du **cumul de variantes (OU inclusif)** (`+ Cumuler`, `⇄ Remplacer`, `✕ Retirer`) permettant d'hydrater simultanément le pool `sylva-cnf-sriov-dpdk` (CNF Cœur de Réseau) et le pool `sylva-standard-nis2`.
- **Intégration Propre avec Sylva (`SylvaWorkloadCluster` `workloadcluster.sylva.org/v1alpha1`)** :
  - Génération native du descripteur `sylva_workload_cluster_values` (`capi_providers: capm3 + cabpr`, `units: cilium, multus, sriov, vault, kyverno, monitoring`, `baremetal_hosts` et `machine_deployments`) et des `BareMetalHost` `metal3.io/v1alpha1` sans réinventer l'opérateur `sylva-units`.
- **Graphe d'Objets Exhaustif à 7 Classes & Réconciliation Multi-Domaine (`reconciliation_graph`, `multi_axis_refinement.rego`)** :
  - Modélisation conjointe des 7 classes d'objets autour de la clé pivot `tenant_ref = "org-lot3-mno"` (3GPP TS 28.620 NRM `ExternalFunction`, TM Forum SID GB922 `Party/Resource/Service/SLA`, Nephio KRM & Nautobot SSoT).
  - Ajout des règles Rego `deny_unmediated_s6a_direct_flow` et `deny_unreconciled_partner_objects` et des 2 scénarios de dérive associés dans `Phase4RefinementHub.svelte`.
- **Synchronisation Temps Réel vers Nautobot 2.x (`src/lib/server/edp/nautobotSync.ts`) & Démonstrateur `npm run seed:demo` (`scripts/seed-demo.ts`)** :
  - Poussée REST idempotente dans Nautobot (`http://localhost:8080`) des Tenants (`org-lot3-mno`, `org-lot2-ran`), du Circuit S6a (`link-ip-lot3-secgw1`) avec ses Terminaisons A/Z, du VLAN `1403`, du préfixe `100.64.14.0/30` et des 7 équipements DCIM.
  - Ajout du script `npm run seed:demo` préparant le parcours complet Phase 1 $\rightarrow$ Phase 4 sur l'exigence **§14 de Lulu (Lot 3 ↔ Lot 1)**.

### Phase 4 Dédiée « Refinement & Hydratation », Matrice KAOS Multi-Axes & Simulateur de Drift OPA
- **Nouvelle Phase 4 Macroscopique (`Phase4RefinementHub.svelte`, `ProjectEngagementHeader.svelte`)** :
  - Ajout d'un 4ème grand onglet de projet **« Phase 4 · 🧪 Refinement & Hydratation »** (`posture = 'refinement'`) dédié au passage du HLD (L3/L4) au LLD exécutable, complété par un bouton d'accès rapide depuis la Phase 2.
  - Cockpit temps réel affichant les 4 KPIs d'ingénierie : complétude KAOS (`AND-Refinement`), traçabilité des clauses d'intention HLD, objets LLD `planned` générés et verdict de l'Oracle OPA avec empreinte SHA-256 `data.ontology`.
- **Oracle Rego Multi-Axes Unifié (`edp/policies/multi_axis_refinement.rego`) & Simulateur de Drift CMDB** :
  - Évaluation formelle par OPA des 5 axes obligatoires de l'ontologie (*Substrat Compute Bare-Metal*, *Plan Hors-Bande OOB*, *Zonage Sécurité OAM/UPF*, *Parité Environnements Dev/Recette Iso-Prod/Prod*, *Résilience Électrique 2N*) directement sur l'inventaire LLD hydraté du sujet et sans aucun littéral codé en dur.
  - Simulateur interactif de dérive (*Drift CMDB*) permettant d'injecter et de vérifier en un clic la détection par OPA d'une dérive sur chacun des 5 axes (`unapproved_hardware`, `bmc_oob_mismatch`, `unproxied_oam`, `non_isoprod_staging`, `single_power_feed`).
- **Moteur de Couverture du Raffinement & Composition Multi-Axes (`src/lib/server/edp/refinementCoverage.ts`)** :
  - Remplacement de tout aiguillage syntaxique en dur par une interrogation formelle du graphe d'ontologie (`requires_aspect` pour la décomposition conjonctive KAOS AND-Refinement des sous-axes obligatoires ; `implemented_by` pour la sélection disjonctive OR-Refinement des feuilles d'implémentation porteuses des projections et règles Rego).
  - Calcul de la **Matrice de Couverture du Raffinement** distinguant pour chaque axe obligatoire : `covered_executable` (🟢 couvert par une feuille dotée de règles Rego), `covered_no_oracle` (🟡 feuille liée mais dépourvue d'oracle Rego) et `missing_refinement` (🔴 lacune de raffinement / sous-axe oublié).
  - Contrôle automatique des dépendances inter-axes (`depends_on`, `constrains`, `conflicts_with`) et composition multi-axes des artefacts d'hydratation LLD (`nautobot_planned_devices`, `k8s_manifests`, `security_zones`, `environments`).
- **Interface de Couverture & Liaison Interactive dans `EdpCard.svelte`** :
  - Affichage visuel de la matrice KAOS dans l'onglet `🧪 Oracle EDP` avec barre de progression de complétude et boutons `+ Raffiner via « ... »` permettant de lier une feuille d'ontologie sur un axe manquant en un clic (`action: 'bind_aspect'`).
- **Visualiseur & Éditeur de Triplets Ontologiques dans `/knowledge` (`OntologyTripletsEditor.svelte`, `/api/knowledge/ontology`)** :
  - Nouvel onglet `🕸️ Ontologie & Triplets ({S, V, O})` permettant de visualiser l'arbre `Concept HLD -> requires_aspect -> Sous-Axe -> implemented_by -> Feuille & Règles Rego` et d'ajouter/supprimer dynamiquement des triplets `{ Sujet, Verbe, Complément }`.
- **Tests de contrat** : ajout de `tests/contract/edp-refinement-coverage-and-triplets.test.ts` (5 tests passants, 100 % de la suite EDP et sécurité validée).

### Environnement Docker d'Intégration & Outillage (Nautobot, Batfish, OPA Server)
- **Pile Conteneurisée d'Outillage Intégrateur (`deploy/integrator-tools/compose.yml`)** :
  - Déploiement local de Nautobot 2.2 avec PostgreSQL 15, Redis 7 et worker Celery pour servir de source de vérité DCIM.
  - Intégration de Batfish (`batfish/batfish:latest`) sur les ports 9997 (API pybatfish) et 9996 pour la simulation et la vérification des matrices de flux réseau.
  - Intégration d'un serveur OPA REST (`openpolicyagent/opa:latest`) sur le port 8181 en complément du binaire CLI local `tools/bin/opa.exe`.
- **Script d'Ensemencement Témoin Nautobot (`deploy/integrator-tools/seed-nautobot.py`)** :
  - Injection idempotente de la topologie requise par les oracles Sylva CAPI : site `pop-valmondois`, rôle `telco-baremetal-worker`, serveur `srv-telco-bm-01` au statut `Planned`, interface `bmc` et adresse de management `192.0.2.10/24` (RFC 5737).
- **Scripts d'Exploitation & Automatisation (`tools.ps1`, `tools.sh`, `README.md`)** :
  - Commandes `up`, `down`, `status`, `seed`, `test`, `reset` avec contrôle automatique du statut du moteur Docker Desktop et diagnostics de connectivité.
- **Tests de contrat** : ajout de `tests/contract/edp-integrator-tools-docker.test.ts` (4 tests passants, total 91 tests de contrat EDP passants).

### Alignement Sylva CAPI & Nautobot DCIM pour les Paquets de Décision Exécutables (EDP)
- **Requête d'Extraction GraphQL Nautobot Planned (`src/lib/server/edp/adapters/nautobot_planned_extract.graphql`, `nautobotAdapter.ts`)** :
  - Intégration de la requête GraphQL officielle ciblant les équipements au statut `planned` avec leurs interfaces `bmc` (type, MAC, adresses IP).
  - Ajout de la fonction `parseNautobotGraphqlResponse` extrayant automatiquement l'adresse OOB depuis les interfaces BMC pour les formats de réponse GraphQL bruts.
- **Fixture et Typage Sylva CAPI Cluster (`sylva_values_candidate.yaml`, `sylvaAdapter.ts`)** :
  - Intégration de la fixture de valeurs de référence `sylva-capi-cluster` avec providers Metal3 (`capm3`), RKE2 (`cabpr`), image SLE Micro RT 5.5 et BMC Redfish.
  - Définition de l'interface TypeScript `SylvaCapiClusterValues` pour le typage des configurations d'unités Sylva.
- **Tests de contrat** : enrichissement de `tests/contract/edp-verify-and-gate.test.ts` (11 tests passants).

### Paquet de Décision Exécutable (EDP) : Rédaction Assistée, IHM & Évaluation Finale (Palier 5 - Issues #184, #186, #187, #188, #189)
- **Chaîne d'Acceptation Déterministe pour Rédaction Assistée LLM (`src/lib/server/edp/edpDrafting.ts`) (#184)** :
  - Pipeline de validation automatique imposé avant toute présentation à l'humain enchaînant : schéma formel, pureté d'intension (zéro fuite IP/MAC/hostnames), contrôle des liaisons d'ontologie, conformité des fixtures, auto-test OPA natif et garde de mutation.
  - Exigence stricte Invariant II : interdiction absolue pour un draft LLM de revendiquer le statut `validated` sans approbation humaine formelle (assignation obligatoire du statut `proposed` et de la provenance `llm-proposed-human-approved`).
  - Journalisation en mémoire des métriques de génération (durée d'exécution, score de mutation, nombre de mutants tués, étape de rejet) pour analyse d'évaluation.
- **Composant Fiche EDP dans l'IHM Workbench (`src/lib/components/edp/EdpCard.svelte`) (#186)** :
  - Panneau dédié conditionné par le drapeau `ARCHINEX_EXPERIMENTAL_EDP=1` (invisible et sans aucun impact de rendu si le drapeau est absent).
  - Affichage complet du statut, mode de production, validateur humain, révisions d'ontologie liées, score de mutation (100% garanti) et dernier verdict d'évaluation avec violations.
  - Alerte visuelle immédiate en cas de statut `stale` (caducité Invariant VI) avec désactivation de l'action de validation.
  - Restriction de l'action de validation aux seuls rôles d'architectes habilités (`Lead Architect`, `Domain Architect`, `Security Architect`).
  - Dialogue de contestation d'architecture obligeant la saisie d'un énoncé humain (`human-authored`, Invariant III).
- **Second EDP de Référence : Isolation de Zones de Sécurité NIS2 (`edp/examples/adr015-security-zones/`) (#187)** :
  - Implémentation complète de l'oracle de décision ADR-015 pour tester la généralité du système sur un domaine différent du substrat bare-metal.
  - Résolution d'adresses IP vers les zones réseau projetées par l'ontologie, contrôle d'isolation stricte et gestion des exceptions autorisées par classe de trafic (ex: télémétrie).
  - Score de mutation atteint : **2/2 mutants tués (100 %)**.
  - Mocks complets en adresses de documentation réservées RFC 5737 : entrée conforme (`pass.json`), défaillances unitaires ciblées (`fail_rule_1` et `fail_rule_2`) et cas d'adresses inconnues retournant `insufficient_input`.
- **Guide Intégrateur Hors-Ligne (`docs/edp/integrator-guide.md`) (#188)** :
  - Manuel pas à pas complet pour les intégrateurs et auditeurs tiers : installation d'OPA avec contrôle de somme de contrôle SHA-256, préparation d'entrée `refined_input`, exécution de `edp verify` hors-ligne et interprétation des lots de preuves cryptographiques et des codes de sortie (0, 1, 2, 3).
  - Section d'honnêteté méthodologique : "Ce qu'un vert ne prouve pas" détaillant les limites intrinsèques sur les artefacts et les champs non modélisés.
- **Plan d'Évaluation, Rapport & Décision de Promotion (`docs/edp/`, `docs/adr/ADR-016-promotion-edp-experimental.md`) (#189)** :
  - Critères objectifs C1 à C5 figés dans `docs/edp/evaluation-plan.md`.
  - Rapport consolidé `docs/edp/evaluation-report.md` démontrant l'atteinte des 5 critères avec preuves d'exécution.
  - ADR-016 prononçant le **GO** pour la promotion progressive de l'EDP sous condition du maintien du feature flag et des invariants constitutionnels.
- **Tests** : 14 nouveaux tests de contrat dans `tests/contract/edp-palier-5.test.ts` portant la suite complète à **85 tests de contrat EDP passants** à 100 %.


### Paquet de Décision Exécutable (EDP) : Vérification, Adaptateurs & CI Gate (Palier 4 - Issues #182, #178, #179, #183, #185)
- **Service et Commande `edp verify` (`src/lib/server/edp/edpVerify.ts`, `scripts/edp-verify.ts`) (#182)** :
  - Orchestration complète d'évaluation d'un EDP : validation structurelle du paquet, validation de non-vacuité des entrées de raffinement, compilation déterministe de la projection d'ontologie (`data.ontology`) et évaluation via OPA.
  - Émission d'un lot de preuves scellé (`EvidenceBundle`) avec empreintes cryptographiques SHA-256 (EDP, politique, ontologie, entrées), versions des moteurs, verdict à 4 états et violations détaillées.
  - Codes de sortie standardisés pour intégration CI/CD : 0 (`compliant`), 1 (`violated`), 2 (`insufficient_input` / `not_applicable`), 3 (`unavailable` / erreur exécuteur).
- **Adaptateur Sylva / CAPI (`src/lib/server/edp/adapters/sylvaAdapter.ts`) (#178)** :
  - Transformation des manifestes Kubernetes issus d'un rendu Helm (`helm template`) en payload `refined_input` conforme avec traçabilité complète de provenance (outil, version, commande, hash).
  - Sanitization automatique et suppression stricte de tout manifeste de type `Secret` ou de clés/valeurs sensibles (`password`, `token`, `bearer`, clés privées).
  - Fixtures de test hors-ligne dans `tests/fixtures/edp/sylva/`.
- **Adaptateur Nautobot Planned (`src/lib/server/edp/adapters/nautobotAdapter.ts`) (#179)** :
  - Transformation et normalisation des équipements déclarés dans Nautobot GraphQL au statut `planned` vers le contrat `nautobot_planned_devices`.
  - Normalisation des adresses OOB sans masque de sous-réseau CIDR pour correspondre exactement aux contrats de conformité bare-metal.
  - Fixtures de test hors-ligne dans `tests/fixtures/edp/nautobot/`.
- **Spike d'Architecture : Instanciation Blueprint vers Nautobot Planned (`docs/edp/spike-nautobot-design-builder.md`) (#183)** :
  - Analyse approfondie de la viabilité d'une instanciation automatisée dans Nautobot Design Builder versus extraction de fixtures.
  - Décision et recommandation d'architecture argumentée : **NO-GO** sur l'instanciation dynamique d'HLD dans un Nautobot chaud (fragilité, non-idempotence, couplage fort) et **GO** sur le patron d'adaptateur hors-ligne par extraction GraphQL et fixtures scellées.
- **Porte d'Architecture CI `edp-gate` (`scripts/edp-gate.ts`, `scripts/edp-gate.sh`, `.github/workflows/edp-architecture-gate.yml.example`) (#185)** :
  - Script unifié validant en chaîne : le schéma JSON de l'EDP, la suite de tests natifs `opa test`, la garde de mutation (exigence de 100 % de mutants tués), la vérification d'entrée conforme (`pass.json`) et le rejet effectif de toutes les entrées à défaut.
  - Script bash d'exécution CI portable et modèle de workflow GitHub Actions documenté.
- **Tests** : 9 nouveaux tests de contrat dans `tests/contract/edp-verify-and-gate.test.ts` portant la suite complète à 71 tests de contrat au vert.


### Paquet de Décision Exécutable (EDP) : Ontologie & Persistance Souveraine (Palier 3 - Issues #173, #181, #174, #177)
- **Client d'Ontologie & Contrôle des Liaisons (`ontologyClient.ts`) (#173)** :
  - Client de lecture du catalogue d'ontologie supportant le mode fixture hors-ligne pour la CI et l'intégration API avec le Knowledge Hub sans aucun appel de modèle.
  - Détection rigoureuse des URNs inconnues (erreur bloquante), des révisions futures inexistantes et avertissement `stale_binding` dès qu'une liaison est sur une révision antérieure.
  - En cas d'indisponibilité du Hub, levée d'une erreur explicite sans jamais inventer de données.
- **Compilateur de Projections & Linter de Littéraux (`projectionCompiler.ts`) (#181)** :
  - Compilateur projetant les entités liées en un document `data.ontology` canonique pour OPA avec empreinte cryptographique SHA-256 déterministe (reproductibilité octet pour octet).
  - Linter Rego analysant les politiques pour détecter les littéraux codés en dur qui doublonnent des valeurs d'ontologie.
- **Persistance Prisma & Application Inviolable de l'Invariant II (`edpRepository.ts`, `prisma/schema.prisma`) (#174)** :
  - Modèle additif `ExecutableDecisionPackage` stockant l'intension, les facettes épistémiques, les hashs de politiques et les métadonnées de validation.
  - Règle constitutionnelle absolue (Invariant II) : refus bloquant de toute transition vers le statut `validated` pour un EDP dérivé par LLM (`llm-derived`) sans un validateur humain dûment identifié et habilité.
  - Respect strict des rôles formels (Invariant VII) : seuls les rôles d'architectes habilités peuvent homologuer un EDP.
  - Isolation étanche par drapeau `ARCHINEX_EXPERIMENTAL_EDP=1`.
- **Rétractation Automatique & Maintenance de Vérité (`retractEdpOnAntecedentChange`) (#177)** :
  - Application directe de l'Invariant VI : dès qu'une décision d'architecture source est rétractée ou qu'une URN d'ontologie liée change de révision, l'EDP bascule automatiquement à l'état `stale` avec consignation explicite de la cause (`staleReason`).
  - Interdiction formelle de présenter un EDP `stale` comme `validated`.
- **Tests** : 15 tests de contrat dans `tests/contract/edp-ontology-and-persistence.test.ts` (total 62 tests passants sur les Paliers 1, 2 & 3).

### Paquet de Décision Exécutable (EDP) : Moteur OPA, Bibliothèque Rego & Référence ADR-012 (Palier 2 - Issues #171, #175, #180, #176, #172)
- **Exécuteur OPA Déterministe (`opaRunner.ts`, `install-opa.ps1`, `install-opa.sh`) (#171)** :
  - Exécuteur OPA encapsulant `opa test` et `opa eval` avec gestion des timeouts, typage strict des résultats et détection de version minimale (Rego v1).
  - Règle bloquante : le statut `unavailable` en cas d'absence du binaire OPA n'est jamais confondu avec un succès (`pass`).
  - Scripts d'installation automatique et de contrôle d'intégrité SHA-256 pour OPA v1.21.4 sous Windows et Linux / CI.
- **Bibliothèque Rego Commune (`policies/lib/edp_common.rego`) (#175)** :
  - Fonctions helpers standard : extraction sûre de l'hôte `host_of(url)` évitant les fausses correspondances par sous-chaîne (`contains`), `missing_inputs` et `build_status` conforme aux 4 verdicts.
  - Documentation intégrée des 3 pièges Rego : champ indéfini, comparaison de sous-chaîne et ensemble vide (vacuité).
  - 7 tests unitaires Rego natifs (`policies/lib/edp_common_test.rego`).
- **EDP de Référence ADR-012 Substrat Bare-Metal (`edp/examples/adr012-baremetal/`) (#180)** :
  - Définition complète de l'oracle pour le substrat Kubernetes Telco Cloud (Sylva / CAPI et Nautobot Planned) couvrant 6 règles architecturales ciblées.
  - Isolation du bloc d'ontologie en tête de politique pour substitution future par `data.ontology`.
  - Mocks Red/Green complets : `pass.json`, 6 mocks à défaut unique (`fail_rule_1` à `fail_rule_6`) et mock multi-dérive d'agrégation.
- **Garde de Mutation Déterministe (`scripts/edp-mutation-gate.ts`) (#176)** :
  - Analyseur de mutation Rego testant la résilience de l'oracle par suppression de règles (`drop_rule`).
  - Score de mutation atteint : **6/6 mutants tués (100 %)** sur ADR-012.
- **Contrat des Fixtures & Adresses Réservées (`validateFixturesContract.ts`) (#172)** :
  - Validateur exigeant exactement 1 mock conforme, 1 mock défaillant par règle ciblant un défaut unique, et le confinement strict de toutes les adresses IP aux plages documentaires RFC 5737 (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) et RFC 3849 (`2001:db8::/32`).
- **Tests** : 22 tests de contrat dans `tests/contract/edp-opa-runner.test.ts`, `tests/contract/edp-rego-common.test.ts` et `tests/contract/edp-adr012-reference.test.ts` (total 47 tests passants sur les Paliers 1 & 2).

### Paquet de Décision Exécutable (EDP) : Spécifications, Schémas & Invariants (Palier 1 - Issues #167, #168, #169, #170)
- **Proposition OpenSpec A12 (`openspec/changes/a12-edp/`) (#167)** :
  - Cadrage complet, spécification formelle (`proposal.md`, `design.md`, `tasks.md`, `.openspec.yaml`) ancrée dans la Constitution d'Archinex.
  - Déclinaison concrète des Invariants I (5 facettes), II (`verified × llm-derived` interdit sans validateur humain habilité), III (le silence n'est pas une approbation), IV (brouillon appât percutant), V (portes G3 et G4), VI (rétractation vers `stale`), VII (rôles formels) et X (matérialisation visuelle).
  - Convention normative de verdict à 4 états : `compliant | violated | not_applicable | insufficient_input`.
  - Documentation du cadre expérimental (`ARCHINEX_EXPERIMENTAL_EDP=1` et branche socle `experimental/edp`).
- **JSON Schema du Paquet de Décision Exécutable (`src/lib/schemas/edp.schema.json`, `validateEdp.ts`) (#168)** :
  - Définition du schéma JSON Draft-07 couvrant `metadata`, `decision_context`, `refinement_contract`, `verification_oracle` et `provenance`.
  - Rejet systématique de tout paquet dépourvu de `verification_oracle` ou de suite `self_test`.
  - Fixtures valides (`valid-adr012-baremetal.json`, `valid-adr015-security-zones.json`) et 8 fixtures invalides typées.
- **Contrôle de Pureté de l'Intension (`src/lib/domain/edp/intentionPurity.ts`) (#169)** :
  - Détection lexicale et regex des valeurs d'instanciation physique ou logique : IPv4, IPv6, préfixes CIDR, adresses MAC et noms d'hôtes pointés dans `decision_context`.
  - Liste blanche stricte garantissant zéro faux positif sur les numéros de version logicielle (`RKE2 1.28`, `5.5`), spécifications (`3GPP TS 23.501`, `RFC 5737`), métriques (`5QI 128-254`, `VLAN 100`, `MTU 1500`) et gabarits (`<IP>`, `${NODE_IP}`, `example.com`).
  - Fonction pure, déterministe et isolée de tout appel réseau.
- **Contrat d'Entrée de Raffinement (`src/lib/schemas/refined_input.schema.json`, `validateRefinedInput.ts`) (#170)** :
  - Schéma et validateur des entrées de raffinement (LLD) avec métadonnées de provenance obligatoires (`tool`, `version`, `command`, `sha256`, `generated_at`).
  - Élimination des faux positifs par vacuité : verdict `insufficient_input` dès qu'une source déclarée est manquante ou vide.
  - Rejet des sources non déclarées (`verdict: violated`).
- **Tests** : 25 tests de contrat dans `tests/contract/edp-schema.test.ts`, `tests/contract/edp-intention-purity.test.ts` et `tests/contract/edp-refined-input.test.ts`.
### Optimisation & Cache de l'Extraction de Faits de Décision (Agent Synthesizer)
- **Mise en cache multi-niveaux et déduplication Singleflight (`src/lib/server/agents/decisionFactsCache.ts`)** :
  - Clé de hachage SHA-256 déterministe basée sur le contenu de la décision (`rationale`, `retainedOptionTitle`, résumé) et la liste normalisée du vocabulaire autorisé.
  - Cache mémoire ultra-rapide (< 1 ms) pour les accès répétés en cours d'exécution.
  - Déduplication *Singleflight* des requêtes concurrentes en vol, interdisant tout doublon d'appel externe au LLM pour la même décision.
  - Persistance asynchrone dans la table de cache de base (`FactorizationStageCache`) pour survivre aux redémarrages de l'application.
  - Route API mise à jour (`/api/projects/[projectId]/subjects/[subjectId]/decision/extract-facts`) pour renvoyer le statut de cache et la source (`cache-memory`, `cache-db` ou `live`).
- **Fluidification & Cache Client (`src/lib/components/deliberation/DecisionSurveyCard.svelte`)** :
  - Mémorisation de l'état d'extraction et cache en mémoire côté client pour éviter toute réémission de requête HTTP lors des bascules d'onglets ou des retours sur un sujet déjà consulté.
  - Élimination des boucles de requêtes lorsque Claude renvoie une liste de faits vide (`{"facts": []}`).
- **Tests unitaires et de non-régression (`tests/unit/decision-facts-cache.test.ts`)** :
  - 4 tests unitaires validant le calcul de clé déterministe, le service live vs cache-mémoire (0 token LLM additionnel), la déduplication de requêtes en vol et le mécanisme d'invalidation.


### Architecture Cible Générique : Élimination des Règles Projet en Dur & Réactivité en Direct des Spécifications
- **Suppression Intégrale des Règles Spécifiques en Dur (`artifactProjections.ts`)** :
  - Élimination formelle de toutes les conditions et chaînes codées en dur liées à un projet particulier (`ratp`, `pcc`, `luxembourg`, `lulu`, `apres-tetra`).
  - Chaque artefact graphique (Mermaid C4, séquence de déploiement, SysML, Structurizr) est désormais formellement étiqueté et compartimenté par son identifiant de projet `projectId` (`subgraph SYSTEM["Système : ${projectName} (${sectionRef}) [Projet: ${projectId}]"]`).
  - Déduction dynamique de l'écosystème externe à partir des métadonnées du projet (`enterpriseName` et `projectName`) : `SI ${enterpriseName} (Existant)`, `Supervision Externe (${enterpriseName})`, `Guichet Homologation / Validation Humaine (${enterpriseName})`, `Plateforme Logs & Audit (${enterpriseName})`, etc.
  - Détection architecturale par archétypes génériques (`hasTelecomCrypto`, `hasMultiEnv`, `hasSupervision`, `hasLogs`, `hasDeployment`, `hasAuth`) opérant sans présupposé de marque ou de client.
- **Réactivité en Direct des Artefacts lors de l'Édition de Spécification (`deliberationStore`, `SubjectThreadView`)** :
  - Ajout de l'état réactif `detailedSpecs = $state<Record<string, string>>({})` dans `deliberationStore`, avec mise en cache et restauration par engagement lors des bascules de projet.
  - Liaison bidirectionnelle instantanée sur la zone de saisie du workbench L4 (`SubjectThreadView`) : chaque frappe (`oninput`) met à jour le texte de la spécification détaillée dans le store.
  - Le calcul des projections (`getProjectionContext`) injecte `detailedSpecText` en temps réel : dès qu'une exigence ou contrainte est rédigée (ex: chiffrement IPsec ESP, médiation DEA, ou topologie 3 plateformes), les schémas de la Phase 3 se reconfigurent immédiatement sans action manuelle.
- **Cycle de Vie & Déclencheurs de Régénération** :
  - *Automatique réactif* : recalcul immédiat via les expressions dérivées Svelte 5 (`$derived`) dès modification des décisions L3 ou de la spécification L4.
  - *Manuel* : bouton « Régénérer » dans `ArtifactRegenerationHub` pour forcer le recalcul à partir de la version serveur.
  - *Scellement & Export* : génération figée et horodatée lors de la signature cryptographique SHA-256 (Jalon L5) ou de l'export du fragment HLD.
- **Tests & Assurance Qualité** :
  - Test de contrat n°13 dans `tests/contract/artifact-projections.test.ts` validant la réactivité en direct des diagrammes lors de l'évolution de `detailedSpecText` sans altérer la décision L3.
  - Mise à niveau des tests de non-régression (13/13 réussis).


### Isolation Inter-Projets des Artefacts & Socle Multi-Plateformes (Lulu)
- **Isolation Stricte des Contextes de Projet (`deliberationStore`)** :
  - Sauvegarde et restauration complètes des `decisionContexts` et des `frozenSnapshots` par identifiant d'engagement dans `engagementCache`.
  - Réinitialisation propre à vide lors de l'ouverture d'un nouvel engagement non mis en cache, éliminant toute fuite ou persistance d'artefacts d'un projet précédent (ex: spécifications ou schémas RATP affichés par erreur sur le projet luxembourgeois Lulu).
- **Suppression Définitive des Libellés en Dur dans les Projections Cibles (`artifactProjections`)** :
  - Conditionnement systématique des mentions d'outillage RATP et PCC (`mentionsRATP`) : utilisation par défaut de libellés agnostiques et souverains (`Passerelle d'Export & Connecteurs d'Intégration`, `Supervision & Exploitation Externe`, `Responsable Exploitation / RSSI`).
- **Modélisation Dédiée du Socle Multi-Plateformes & Qualification Industrielle** :
  - Prise en charge des topologies à 3 plateformes : **Plateforme de Production (PROD)**, **Pré-production Unique Iso-État** (accueil de l'état candidat, réplique technique exacte de la PROD), et **Plateforme de Test Réduit avec Test-RAN**.
  - Intégration de la zone décentralisée **Qualification Fournisseurs** avec porte de **Contrôle d'Audit & Représentativité** des bancs d'essais usine.
  - Diagramme de séquence de déploiement et qualification en 3 phases (Usine & audit, banc radio Test-RAN, pré-production iso-état vers bascule de production).
- **Tests de Non-Régression & Isolation** :
  - Nouveaux tests de contrat dans `tests/contract/artifact-projections.test.ts` garantissant l'absence totale de mentions RATP/PCC sur les spécifications Lulu et la bonne génération de la topologie multi-plateformes.

### Sécurité & Gouvernance : Garde d'Accès Anonyme (Dashboard Seul) & Fiabilité de l'Homologation L4
- **Restriction des Visiteurs Anonymes au Dashboard Global (`+layout.svelte`, `+page.svelte`)** :
  - Pour les visiteurs non authentifiés (`!session`), la barre latérale et le menu mobile ne présentent que le Dashboard (« Executive Cockpit ») ainsi qu'un bouton direct de connexion (`/login`).
  - Les accès directs par URL aux espaces de travail (`/workspaces`, `/workspaces/new`), à l'atelier de délibération (`/deliberation`), et au graphe de connaissances (`/knowledge`, `/knowledge/[id]`) sont protégés côté serveur via `requireAuth(locals, '/login?redirectTo=...')`.
  - Mémorisation et validation sécurisée du paramètre `redirectTo` sur la mire de connexion pour rediriger l'utilisateur vers la page initialement demandée après authentification.
- **Fiabilisation des Transitions de Maturité & Homologation L4 (`SubjectThreadView.svelte`)** :
  - Vérification systématique du code de retour HTTP (`res.ok`) sur `patchSubject` lors de l'homologation d'une spécification L4 et des changements de jalons.
  - En cas d'erreur de requête (notamment `401 Unauthorized` si la session a expiré ou est absente), affichage immédiat d'une notification explicite et rechargement de l'état serveur pour éviter les faux succès visuels.
- **Tests & Assurance Qualité** :
  - Nouveau test de contrat dans `tests/contract/anonymous-dashboard-guard.test.ts` validant les redirections vers `/login`, le filtrage du menu et la préservation de `redirectTo`.


### Rendu Graphique : Aperçu Plein Écran au Maintien du Clic & Spécification Sécurité Télécom S6a
- **Aperçu Plein Écran Dynamique au Maintien du Clic (`MermaidViewer`)** :
  - L'appui maintenu (clic gauche enfoncé) sur n'importe quel diagramme Mermaid l'affiche instantanément en surcouche plein écran haute lisibilité (`backdrop-blur`, dimensions maximales de l'écran, zoom optimisé).
  - Le relâchement de la souris (`pointerup`, `mouseup` ou sortie d'écran) referme immédiatement l'overlay et replace l'utilisateur dans son flux de travail.
  - Possibilité complémentaire de verrouiller le mode plein écran via le bouton dédié ou de quitter avec la touche Échap.
  - Ajout d'un indicateur discret d'aide ergonomique au survol du graphe.
- **Topologie & Séquence Télécom 3GPP S6a (IPsec ESP & Médiation DEA)** :
  - Prise en charge des architectures réseau critiques avec interconnexion sécurisée entre lots (ex: Lot 3 MME Tiers ↔ Lot 1 Cœur / HSS).
  - Diagramme d'architecture cible générant les 3 zones de confiance : Réseau Tiers (MME), DMZ de sécurité (SecGW-Lot1 en terminaison IPsec ESP + DEA-Lot1 en médiation Diameter / masquage topologique TH), et Cœur souverain (HSS-Lot1) avec matérialisation explicite du flux direct non chiffré formellement interdit.
  - Diagramme de séquence 3GPP en 4 phases : négociation IKEv2 / SA ESP, encapsulation/décapsulation IPsec, inspection Diameter S6a (AVP / TH) par le DEA, et résolution sécurisée HSS.
- **Tests & Assurance Qualité** :
  - Nouveaux tests de contrat dans `tests/contract/artifact-projections.test.ts` validant la projection déterministe de la topologie réseau et de la séquence S6a.

### Ergonomie de Délibération & Phase 3 : Filtrage par Lots/Parties et Sélecteur de Sujets L4
- **Filtre Lots / Parties dans le Fil de Délibération (`SubjectConversationList`)** :
  - Intégration de la barre de filtrage par lots d'architecture (`FolderKanban`) dans le fil de délibération, alignée sur celle du tableau de maturité.
  - Synchronisation bidirectionnelle de `selectedPartId` via le store `deliberationStore`, garantissant que le lot sélectionné est conservé lors du passage entre le Tableau de maturité, le Fil de conversation et la Phase 3.
  - Mise à jour dynamique des compteurs de filtres rapides (« Tous », « Bloqués », « À faire », « Arbitrés ») en fonction du lot sélectionné.
- **Sélecteur de Sujet en Phase 3 Rendu & Homologation (`Phase3SubjectSelector`)** :
  - Composant interactif en tête de la Phase 3 permettant de re-sélectionner instantanément le sujet ciblé sans devoir retourner en Phase 2.
  - Pré-filtrage par défaut sur les sujets **🎯 Spécifiés L4** (prêts pour l'homologation), avec bascule vers les sujets **⚖️ Arbitrés L3+** ou **Tous les sujets**.
  - Repli intelligent automatique vers L3+ ou Tous si aucun sujet n'a encore atteint le palier L4 dans le projet actif.
  - Sélecteur de lots d'architecture intégré (`FolderKanban`) et recherche textuelle rapide (§11, WAPT, réseau, etc.).
  - Sélection réactive du sujet (`deliberationStore.selectSubject(id, false)`) sans altérer le mode de vue actif.
- **Tests & Assurance Qualité** :
  - Nouveau test de contrat dans `tests/contract/phase3-subject-selector.test.ts` validant le pré-filtrage L4, la synchronisation du store et le repli sans erreur.

### Phase 3 Rendu & Homologation : Intégration du Schéma d'Architecture Cible Spécifiée et Déploiement Sécurisé
- **Rendu d'Architecture Technique vs Graphe Décisionnel** :
  - Introduction du générateur déterministe `generateTargetArchitectureDiagram` dans `artifactProjections.ts`, aligné sur les patterns ArcKit (`arckit-diagram` C4 Container / Flowchart).
  - Matérialisation concrète des frontières architecturales : périmètre de la solution autonome (modules, agents embarqués, console, métrologie locale) vs périmètre du SI existant/client (supervision, logs/SIEM, dépôts).
  - Représentation explicite des flux d'interfaces avec leurs protocoles (SNMP Trap, API REST, Syslog TLS) et de la chaîne de confiance (paquets signés, guichet de validation humaine, agents de déploiement).
- **Chaîne de Déploiement et Séquence d'Homologation** :
  - Ajout de `generateDeploymentSequenceDiagram` modélisant les 3 phases de déploiement et d'homologation : 1. Construction & signature cryptographique, 2. Porte d'homologation / validation humaine en recette/INT, 3. Déploiement sécurisé avec vérification de signature.
- **Expérience Utilisateur en Phase 3 (Rendu & Homologation)** :
  - Dans `ArtifactRegenerationHub.svelte`, ajout d'un sélecteur de vues Mermaid : **🎯 Architecture Spécifiée (Cible)** (vue par défaut), **🔄 Chaîne de Déploiement & Homologation** (séquence) et **⚖️ Graphe Décisionnel (Auditabilité)** (arbre causal épistémique).
  - Dans `HldFragmentView.svelte`, affichage interactif direct du schéma d'architecture spécifiée sous la décision actée.
  - Dans `renderHldFragmentMarkdown`, inclusion automatique du bloc ```mermaid` dans le dossier Markdown exporté.
- **Tests & Assurance Qualité** :
  - Nouveaux tests de contrat dans `tests/contract/artifact-projections.test.ts` et `tests/contract/hld-fragment.test.ts` couvrant les cas hybrides complexes (supervision RATP, WAPT, validation humaine) et le fallback propre sans décision.


### Dépouillement RFP : Allègement de l'Interface & Retrait des Modèles Pré-intégrés Factices
- **Allègement de la modale de confrontation et factorisation RFP (`RfpConfrontationDialog`)** :
  - Retrait du mode et du bouton « Modèles Pré-intégrés » au profit d'un flux d'entrée épuré par défaut centré sur les documents réels (**Fichier Local**, **Coller le texte**, **URL Web**).
  - Suppression de la grille encombrante des cartes de modèles d'exemple à l'ouverture de la boîte de dialogue.
  - La zone de texte et les métadonnées s'initialisent désormais vierges pour un traitement direct sans artefacts de démonstration.
  - L'échantillon de vérification humaine et le rapport d'extraction ne s'affichent que dynamiquement lorsqu'un texte réel est chargé ou saisi.
- **Documentation et Protocole Opérateur** :
  - Clarification de la valeur ajoutée de l'échantillon de vérification humaine (contrôle rapide anti-hallucination sur les anomalies prioritaires, faisabilité en 2 minutes).
  - Guide opérationnel détaillé dans `docs/user-guide.md` sur la conduite à tenir par l'opérateur en cas d'anomalie de découpage.
### Initialisation d'Espace de Travail : Allègement des Étapes 1 et 3
- **Étape 1 (Cadrage & Description)** :
  - Retrait du bloc « Démarrage Éclair · Présets Métiers » (et « Démarrage Rapide » dans la modale) au profit d'une interface épurée sans présélection ferroviaire ou cloud souverain par défaut.
- **Étape 3 (Docs Amonts)** :
  - Suppression de la bannière redondante « Invariant Épistémique · Patrimoine Commun Enrichi » pour aérer l'espace visuel.
  - Suppression du bloc « Lier des Normes & Standards Déjà Présents dans le Socle Commun », les référentiels réglementaires et standards applicables étant déjà formellement sélectionnés à l'Étape 2.
- **Alignement Complet** :
  - Application synchronisée sur la page pleine `/workspaces/new` et la boîte de dialogue modale `CreateWorkspaceDialog.svelte`.
  - Ajout du test de non-régression dans `tests/contract/workspace-creation.test.ts`.

### Titre de l'Application : Remplacement du Titre Boilerplate par « archinex »
- **Harmonisation de la bannière et des locales** :
  - Remplacement de la chaîne boilerplate `A small app to have fun` (et ses déclinaisons `Une petite app pour rigoler` / `Una pequeña aplicación para divertirse`) par `archinex` dans tous les dictionnaires de localisation (`en.json`, `en-UK.json`, `fr-FR.json`, `es.json`).
  - Alignement de la valeur par défaut dans `src/routes/+layout.svelte` et de la balise `<title>` sur la page de connexion (`src/routes/login/+page.svelte`).
  - Ajout du test de contrat de non-régression dans `tests/contract/app-title.test.ts`.


### Démo Lulu : Ensemencement Complet des 16 Sujets d'Architecture (seed:lulu)
- **Extension de l'engagement lulu-lot1-noc post-ingestion** :
  - Passage de 7 à 16 sujets d'architecture d'entreprise et de solution au niveau L1_framed.
  - Couverture exhaustive des 12 thématiques factorisées du RFP Section 4 (NOC & Résilience) : haute disponibilité, médiation OSS/NRM, supervision RAN MNO, RCA/AIOps, collecte NOC/SOC, automatisation SMO, gouvernance QoS 5QI, assurance de service (sondes E2E) et CMDB.
  - Préservation des options en draft et des pondérations multicritères MCDA sur l'ensemble des sujets.
  - Mise à jour du contrat de test seed-lulu.test.ts.

### Référentiels & Doctrine : Auto-enrichissement IA et Suggestions Locales Sans Dépendance Serveur Hub (#93 & #99)
- **Suppression de la dépendance LLM côté LLMOps & Résolution du 404** :
  - Déplacement de l'inférence des suggestions doctrinales dans Archinex via `LocalLlmClient` (Ollama local / API Claude) et heuristiques déterministes `FRAMEWORK_TOPIC_PATTERNS`.
  - L'endpoint unitaire `POST /api/frameworks/ingestions/[id]/requirements/[reqId]/suggest-links` prend le relais localement si le Hub ne sert pas la route (évite l'erreur HTTP 404).
- **Auto-enrichissement « Zéro Friction » post-ingestion** :
  - À chaque ingestion de référentiel (`POST /api/frameworks/ingestions`), Archinex pré-génère immédiatement les critères d'acceptation, les liaisons vers les principes/patrons actifs et les termes de recherche, puis les soumet au Hub via `POST .../link-proposals`.
  - Ajout d'une route `POST /api/frameworks/ingestions/[id]/auto-suggest` et du bouton « Auto-enrichir par l'IA » dans l'interface pour enrichir un référentiel existant en un clic.
  - Intégration de tests de contrat complets dans `tests/contract/framework-auto-suggest.test.ts`.

### Délibération : Clarté et restitution détaillée des erreurs de validation de décision (#35)
- **Restitution explicite des contraintes d'arbitrage (`POST /decision` & IHM)** :
  - Restitution dans le message d'erreur des champs en défaut précis (ex: motivation trop courte, option retenue absente, justification de dispense incomplète) plutôt qu'un message générique bloquant « Données de décision invalides ».
  - Intégration du détail des erreurs de validation dans `OptionsMatrix.svelte`, `DecisionSurveyCard.svelte` et `ArbitrationPanel.svelte`.
  - Ajout des tests de contrat validant les contraintes Zod de `CreateDecisionSchema` et l'explicitation des erreurs.

### Délibération : Élimination de la mutation d'état interdite dans le calcul du rapport de maturité (#35)
- **Correction Svelte 5 (`state_unsafe_mutation` dans `SubjectThreadView.svelte`)** :
  - Remplacement de la mutation directe en place de l'objet `$state criteriaReport` au sein de la rune `$derived.by(effectiveReport)` par une dérivation pure et fonctionnelle.
  - Résolution du crash complet du Workbench de délibération à l'exécution.


### Délibération & RBAC : Clarification du Critère d'Homologation Lead Architect (#35)
- **Conservation du jalon L4/L5 validé (`maturityCriteria.ts`)** :
  - Dès lors qu'un sujet a été homologué (`L4_specified` ou `L5_archived`), le critère `lead_architect_approval` reste marqué comme satisfait pour tous les profils consultant le dossier.
  - Lorsque le sujet est en attente d'homologation (`L3_decided`), la description du critère explicite clairement le rôle requis (`Lead Architect`) en miroir du rôle actif de la session (ex: `expert`, `contributeur`), dissipant tout malentendu avec une désynchronisation de données.


### Délibération & Homologation : Franchissement du Jalon L4 et Visibilité de l'Affirmation (#35)
- **Affirmation formelle de décision (`DecisionSurveyCard` & `arbitrationDb`)** :
  - Restitution systématique de l'événement `DECISION_ASSERTED` dans `getSubjectArbitrationContext` via le champ `validatedBy`.
  - Masquage automatique du bouton d'action *"Affirmer la décision et ses faits"* une fois l'affirmation actée par un pair, au profit du bandeau vert d'autorité certifiant le décideur habilité.
- **Homologation de la Spécification Technique (Jalon L4)** :
  - **Correction du faux blocage `FORMAL_DECISION_REQUIRED`** : `deliberationStore.setSubjectLevel` et la route API `PATCH /subjects/[id]` n'exigent plus l'arbitrage formel lorsqu'un sujet est déjà acté (`L3_decided`) et qu'il franchit le jalon d'ingénierie `L4_specified`.
  - **Prise en compte réactive de la spécification rédigée** : le critère `specification_drafted` est immédiatement validé dès lors qu'un contenu de spécification DLD est renseigné dans l'atelier, et synchronisé en base (`deliberationStatus: 'specified'`).
  - **Résolution des sous-sujets dérivés (A28)** : le bouton d'action du critère de sous-sujets non cadrés oriente directement vers l'onglet *Questions en cascade* pour cadrer les sous-sujets en attente.


### Délibération : Nettoyage syntaxique du composant fil de délibération (#35)
- **Correction du gabarit Svelte (`SubjectThreadView.svelte`)** :
  - Élimination d'un fragment dupliqué résiduel (balises fermantes orphelines et ré-instanciation de l'en-tête de spécification DLD) provoquant une erreur de compilation Svelte `block_unexpected_close`.


### Délibération & Ingénierie : Pédagogie des 5 Piliers Structurants et Atelier de Spécification DLD (#35)
- **Fil Directeur Pédagogique : Les 5 Piliers de la Délibération d'Architecture** :
  - Intégration dans le volet de spécification d'un bandeau visuel rappelant l'enchaînement logique et les questions clés pour l'architecte :
    1. *Question (Problème)* : « Quel problème résout-on ? » (affichage de la question d'architecture)
    2. *Cadrage & Hypothèse* : « Quelle est la cible initiale ? » (affichage de l'hypothèse de référence)
    3. *Options & Variantes* : « Quelles alternatives comparées ? » (compteur et état des options explorées)
    4. *Critères & Conformité* : « Sur quoi juge-t-on le choix ? » (compteur des critères opposables)
    5. *Arbitrage L3 Acté* : « Quelle option retenue et pourquoi ? » (décision arbitrée et motivée)
  - Clarification du bouton d'accès aux notes télégraphiques d'appoint (*« Consulter les notes télégraphiques brutes (5 colonnes) »*).
### Délibération : Persistance du Mode de Vue & Synchronisation LLMOps Silencieuse en Tâche de Fond
- **Persistance intégrale de la vue de délibération (`deliberationStore.svelte.ts`)** :
  - **Mémorisation du mode d'affichage et de la posture** : persistance automatique dans le `localStorage` du navigateur sous les clés `archinex:deliberationViewMode:<id>` (`board` vs `conversation`) et `archinex:activePosture:<id>` (`appropriation`, `deliberation`, `rendu`), en complément de `archinex:activeSubjectId:<id>`.
  - **Navigation et rechargement sans perte de contexte** : lors d'un rechargement de page ou d'une navigation transversale, l'utilisateur conserve sa posture et son panneau exact (ex: le fil de délibération sur un sujet spécifique), évitant le renvoi automatique et intempestif sur le tableau de maturité global.
  - **Support des paramètres d'URL explicites** : dans `src/routes/deliberation/+page.svelte`, prise en compte prioritaire des paramètres de requête (`mode`, `subject`, `posture`) si présents.
- **Synchronisation d'arrière-plan silencieuse (`silent: true`)** :
  - **Suppression des alertes / toasts intempestifs** : ajout du drapeau `options.silent` dans `deliberationStore.syncWithLLMOps`. Les vérifications et synchronisations automatiques en tâche de fond (sur `onMount` de `/deliberation` et du badge d'en-tête `LLMOpsStatusBadge`) opèrent désormais silencieusement sans bombarder l'utilisateur de notifications toast.
  - **Conservation du retour visuel sur action explicite** : les clics manuels sur les boutons de synchronisation ou de test de connexion continuent d'afficher les notifications de confirmation ou d'erreur.
  - **Protection contre la réinitialisation de l'engagement actif** : validation de l'existence de l'identifiant d'engagement retourné par LLMOps avant toute affectation pour prévenir la désélection inopinée du projet courant.
- **Tests** :
  - Extension de la suite de contrat `tests/contract/deliberation-localstorage-subject.test.ts` (8 tests) couvrant la persistance et la restauration de `deliberationViewMode` et `activePosture` lors de `initFromDb` et `switchEngagement`, ainsi que le comportement sans toast de `syncWithLLMOps(..., { silent: true })`.
### Délibération & Ingénierie : Atelier de Spécification Détaillée (DLD) et Bandeau Doctrinal Rétractable (#35)
- **Bannière de Spécification Haut Niveau (Décision L3)** :
  - Dès qu'une décision d'arbitrage est opposable (`L3_decided`), le volet *« 📚 Doctrines, RFP & Brouillon »* ancre en tout début la décision d'arbitrage actée : option retenue, réversibilité, contresignature de l'arbitre et justification technique (`rationale`).
  - La rédaction de la spécification détaillée découle ainsi directement et formellement de la décision prise en amont.
- **Tiroir Doctrinal Rétractable (`isDoctrineDrawerOpen`)** :
  - Remplacement de l'ancienne colonne doctrine de 50% par un bandeau accordéon compact cliquable, libérant l'intégralité de la largeur d'écran pour le travail d'ingénierie et de rédaction.
- **Atelier de Rédaction Technique (DLD - Spécification Détaillée)** :
  - Assistant IA (`✨ Pré-remplir avec l'IA`) pour pré-remplir instantanément la trame d'ingénierie (composants, flux, interfaces, protocoles) à partir de l'option arbitrée et de ses motivations.
  - Espace de saisie markdown libre avec persistance locale automatique par sujet (`localStorage`).
  - Actions immédiates : bouton de sauvegarde `💾 Enregistrer` et bouton d'homologation formelle `✅ Homologuer Spécification (L4)`.
  - Bascule optionnelle vers la vue grille télégraphique en 5 colonnes.
- **Tests** :
  - Extension de la suite de contrat `tests/contract/deliberation-conversation.test.ts` vérifiant l'affichage de la spécification haut niveau, la présence du tiroir de doctrine et des commandes de l'atelier DLD.


### Boîte de Réception des Revues KB : Filtrage Anti-Auto-Évaluation & Séparation des Tâches (#131)
- **Prévention de l'auto-évaluation dans la Boîte de Réception (`/kb/reviews`)** :
  - **Filtre par défaut « À examiner uniquement (exclure mes clauses) »** : la boîte de réception n'affiche par défaut que les clauses soumises par des tiers pour lesquelles l'expert connecté est habilité à statuer, évitant de découvrir a posteriori sur la page d'examen qu'il est l'auteur de la clause et qu'il ne peut pas s'auto-évaluer.
  - **Distingo clair Auteur vs Relecteur** :
    - Calcul automatique de `isAuthor` via `isCandidateAuthor` comparant l'auteur au handle d'expert (`@handle`) ou à l'adresse e-mail de session.
    - Remplacement du bouton d'action principal `Examiner` par un bouton secondaire `Consulter (Auteur)` (`btn-view-own-candidate`) avec infobulle rappelant la règle de séparation des tâches.
    - Ajout du badge visible *« Votre clause (Auteur) »* avec icône de cadenas et mention explicite *(Vous)* à côté du nom de l'auteur.
  - **Comptage et alertes de retard contextualisés** : les alertes de retard (Porte G5) ne comptabilisent que les revues en retard que l'expert connecté peut effectivement débloquer.
  - **Support API souverain** : prise en charge du paramètre `exclude_own=true` et transmission du handle d'acteur sur `GET /api/knowledge/reviews/inbox` et `LLMOpsClient.getReviewInbox`.
- **Tests** :
  - Nouvelle suite de tests de contrat `tests/contract/kb-review-inbox-authorship.test.ts` validant le marquage `isAuthor`, le filtrage avec `excludeOwn`, la visibilité croisée pour les pairs et l'interdiction constitutionnelle d'auto-évaluation.
### Capitalisation Knowledge Hub : Intégration Directe du Panneau Porte G4 dans la Matrice Multi-Critères
- **Intégration et scroll fluide (`OptionsMatrix.svelte`, `SubjectThreadView.svelte`)** :
  - Montage direct du composant `CapitalizationPanel` sous la grille d'options (`#capitalization-section`) dès qu'une décision d'architecture est actée (`L3_decided`).
  - Fonctionnement immédiat du bouton « Candidats KB (G4) » de la bannière de fil de délibération : le clic bascule sur l'onglet matrice et défile directement jusqu'à la section de capitalisation, permettant à tout architecte de préparer et soumettre les candidats sans navigation superflue.
- **Tests** : extension de la suite de contrat `tests/contract/options-matrix-view.test.ts` validant la présence de `id="capitalization-section"` et du bouton de préparation des candidats.

### Matrice Multi-Critères : Amélioration de la Visibilité du Bouton « Modifier » des Options Humaines
- **Affichage et ergonomie renforcée (`OptionsMatrix.svelte`)** :
  - Style visuel rehaussé pour le bouton `Modifier` dans l'en-tête de colonne avec badge violet contrasté (`bg-purple-500/10 text-purple-700 border-purple-500/30`), supprimant le masquage adaptatif (`hidden sm:inline`) pour garantir la présence permanente du libellé textuel quelle que soit la largeur de colonne ou la taille d'écran.
  - Correction du typage strict TypeScript sur le filtre d'origine (`opt.origin === 'human'`).
  - Bouton `Éditer` mis en valeur dans le cadre de détails déplié.

### Matrice Multi-Critères : Édition Directe des Propositions d'Architecture Humaines & Re-jeu de Conformité
- **Modification des options humaines (`OptionEditor.svelte`, `OptionsMatrix.svelte`)** :
  - Ajout d'un bouton `Modifier` (`Edit3`) directement dans l'en-tête de colonne des options proposées par un opérateur ou architecte (`origin === 'human' || origin === 'architect'`), ainsi qu'un bouton d'action `Éditer` dans le bloc déplié de résumé technique (`Détails`).
  - Pré-remplissage complet de la modale (`OptionEditor.svelte`) avec les données existantes (titre, résumé, origine) via la prop `initialData`.
  - Prise en charge de la mise à jour asynchrone via `PATCH /api/projects/:projectId/subjects/:subjectId/options/:optionId` avec contrôle de concurrence optimiste (`expectedVersion`).
  - Réévaluation et rafraîchissement automatique instantané de la conformité doctrinale (`/compliance`) dès l'enregistrement de l'option modifiée, permettant de vérifier en direct si la reformulation lève ou non une clause de non-conformité (ex: négation levée).
- **Tests** : extension de la suite de contrat `tests/contract/options-matrix-view.test.ts` validant la présence du bouton `Modifier` sur les propositions humaines et son masquage sur les propositions LLM.


### Matrice Multi-Critères : Explicitation des Termes Déclencheurs / Violés dans les Alertes de Conformité
- **Infobulle et diagnostic granulaire de conformité (`OptionsMatrix.svelte`)** :
  - Enrichissement de l'infobulle (`title`) de l'étiquette « Non conforme » au survol : mention explicite des termes détectés dans le texte de l'option (`matchedTerms`) ayant déclenché la clause ou l'interdiction (`• Termes détectés / déclencheurs : « ... »`).
  - Affichage direct des termes déclencheurs dans le bandeau rouge de décision L3 (« Conformité réglementaire de l'option retenue ») pour guider l'architecte dans la justification de l'écart ou la rectification du texte.
- **Tests** : extension de la suite de contrat `tests/contract/options-matrix-view.test.ts`.


### Préférence Utilisateur : Mémorisation du Dernier Sujet de Délibération dans le LocalStorage
- **Persistance automatique et scopée par espace (`deliberationStore.svelte.ts`)** :
  - Enregistrement réactif du sujet actif sélectionné dans le `localStorage` sous la clé `archinex:activeSubjectId:<engagementId>` lors de l'appel à `selectSubject(id)`.
  - Scoping par projet / engagement évitant toute collision ou incohérence de référence d'un projet à l'autre.
- **Restauration fluide et sécurisée** :
  - Restauration automatique du dernier sujet consulté lors de l'hydratation initiale (`initFromDb`) et lors du basculement d'espace de travail (`switchEngagement`).
  - Validation défensive d'intégrité : vérification que le sujet mémorisé appartient bien aux sujets actifs de l'engagement, avec repli gracieux et transparent sur le sujet par défaut (`defaultSubjectId` ou premier sujet) en cas de suppression ou d'incohérence.
- **Navigation unifiée (`KnowledgeNodePanel.svelte`)** :
  - Alignement de la navigation depuis la vue graphe de connaissances (`navigateToSubject`) pour utiliser `selectSubject` et bénéficier de la persistance locale automatique.
- **Tests** :
  - Suite de tests de contrat dédiée `tests/contract/deliberation-localstorage-subject.test.ts` validant la persistance sous clé scopée, la restauration lors de `initFromDb`, le rabat en cas d'identifiant obsolète et la rétention lors d'allers-retours entre différents projets.

### Matrice Multi-Critères : Déblocage de la Création d'Options/Critères (Schéma Zod API) & Ajout Réactif
- **Correction du schéma de validation de l'API (`optionsApiSchemas.ts`, `optionsDb.ts`)** :
  - Rendu du champ `id` optionnel (`id: z.string().min(1).optional()`) dans `CreateOptionSchema`, `CreateCriterionSchema` et `CreateTradeOffSchema`, levant l'erreur HTTP 400 (Validation failed) lors de l'ajout manuel d'une proposition par un opérateur.
  - Génération automatique déterministe de l'identifiant côté backend dans `createTradeOff` si non spécifié par le client (aligné sur `createOption` et `createCriterion`).
- **Déballage réactif et remontée granulaire des erreurs (`OptionsMatrix.svelte`)** :
  - Déballage systématique de la réponse API (`created.option ?? created`, `created.criterion ?? created`, etc.), garantissant l'apparition instantanée de la 4ᵉ colonne (et des suivantes) avec son libellé et son icône d'origine humaine dans la matrice sans nécessiter de rafraîchir la page.
  - Extraction granulaire des erreurs HTTP (`err.reason || err.error || err.message`) avec messages d'action explicites en cas d'expiration de session (401) ou de droits restreints (403).
- **Attente asynchrone et maintien de la saisie (`OptionEditor.svelte`, `CriteriaEditor.svelte`)** :
  - Attente de la validation serveur (`await onSave(...)`) avant fermeture de la modale pour éviter les fermetures silencieuses sur échec réseau ou d'autorisation, et conservation des champs saisis en cas d'erreur.
  - État de soumission (`isSubmitting`) désactivant le bouton pendant le traitement pour éviter les doubles créations.
- **Tests** : extension des suites de contrat `tests/contract/options-evaluations.test.ts` (validation Zod avec/sans id) et `tests/contract/options-matrix-view.test.ts` (apparition dynamique de la 4ᵉ colonne).


### Délibération & Composeur Structuré : Feedback Visuel d'Erreurs, Droits d'Accès et Raccourci Clavier
- **Routage visuel des notifications vers le système de Toasts (`deliberationStore.svelte.ts`)** : connexion de `deliberationStore.logNotification` au système réactif `toast` (`$lib/toast`), garantissant que les notifications de succès, d'information et d'erreur (HTTP 401, 403, validation) s'affichent immédiatement sous forme d'alertes visuelles à l'écran plutôt que d'être silencieusement conservées en mémoire.
- **Gestion explicite des erreurs d'authentification et de droits (`StructuredComposer.svelte`, `SubjectThreadView.svelte`)** :
  - Extraction granulaire des messages d'erreur du backend (`err.reason || err.error || err.message`).
  - Messages clairs et actionnables en cas de non-authentification (HTTP 401 avec invitation à se connecter sur `/login`) ou de droits insuffisants (HTTP 403 réservé aux membres du projet).
  - Remontée d'erreur explicite lors de l'adoption d'une hypothèse de cadrage (`handleAdoptHypothesis`).
- **Ergonomie du composeur structuré (`StructuredComposer.svelte`)** :
  - Ajout du raccourci clavier `Ctrl+Enter` / `Cmd+Enter` pour soumettre directement un argument ou une hypothèse étayée, ou afficher immédiatement le champ manquant requis.
  - Signalisation visuelle rehaussée (`bg-amber-500/10 border-amber-500/25`) de la raison de validation (obligation de fondement étayé d'au moins 5 caractères).
- **Tests** : extension de la suite de contrat `tests/contract/structured-composer.test.ts` validant la propagation des notifications vers la file des toasts réactifs.
### Lisibilité & Ergonomie de la Matrice Multi-Critères (Options & Propositions Longues)
- **Affichage multi-lignes sans tronquage (`OptionsMatrix.svelte`)** : suppression de la coupure forcée `line-clamp-1` sur les titres de propositions au profit d'un retour à la ligne naturel (`whitespace-normal break-words leading-snug`), préservant l'intégralité des intitulés longs même complexes.
- **Largeur optimisée des colonnes d'options** : passage de `min-w-[170px]` à `min-w-[220px] max-w-[320px]` pour offrir un espace de lecture aéré sans dégrader le défilement horizontal.
- **Badges d'identification rapides (`Option A`, `Option B`...)** : attribution automatique d'un repère visuel standardisé pour chaque colonne facilitant le repérage et la comparaison.
- **Tiroir / bouton de détails pour le résumé technique** : intégration d'un bouton `Détails` (`Info`) dans chaque en-tête permettant de déplier/replier le résumé technique (`opt.summary`) de la proposition directement dans la grille, complété par des infobulles natives (`title`) complètes au survol.
- **Tests** : suite de tests de contrat dédiée `tests/contract/options-matrix-view.test.ts` validant l'affichage des badges, l'enroulement multi-lignes, les infobulles et les dimensions des colonnes.

### Ergonomie de la Délibération : Espace Sujet Unifié, Vue Split par Défaut, Liste Repliable et Capitalisation G4 Contextualisée
- **Fusion du panneau principal et du Dossier du sujet (`DeliberationWorkbench.svelte`, `SubjectThreadView.svelte`)** : suppression de la 3e colonne redondante au profit d'un **Espace Sujet Unifié** (9 à 12 colonnes) structuré autour d'un en-tête unique, de la timeline horizontale de maturation en haut et de 4 volets complémentaires sans doublon (`💬 Délibération & Cadrage`, `⚖️ Options, Matrice & Arbitrage`, `📚 Doctrines, RFP & Brouillon`, `🌿 Cascade & Règles`).
- **Repli de l'arbre des sujets (`SubjectConversationList.svelte`, `DeliberationWorkbench.svelte`)** : ajout d'un bouton `⇥ Replier` masquant la colonne des sujets pour donner 100% de la largeur de l'écran (12 colonnes) au workbench, et bouton `📂 Sujets` dans l'en-tête du fil pour la redéplier à la demande.
- **Mode Split par défaut sur grand écran (`btn-toggle-split`)** : affichage côte à côte par défaut sur écrans larges du fil de discussion à gauche et de la matrice / analyse à droite, avec possibilité de basculer en pleine largeur.
- **Contextualisation selon le niveau de maturité et intégration Porte G4 (`CapitalizationPanel.svelte`, `SubjectThreadView.svelte`)** :
  - Masquage des formulaires d'arbitrage inaccessibles en phase `L0/L1` au profit d'un guide pédagogique d'exploration.
  - Activation de l'affirmation collégiale `K16`, des faits `K18` et de la capitalisation Porte G4 à partir du niveau `L3+`.
  - Bouton d'action proéminent « ✨ Préparer les Candidats KB maintenant » dans le panneau de capitalisation et raccourci direct dans le bandeau de décision du fil.
  - Actions contextualisées `📦 Préparer les candidats KB (G4)` ajoutées aux jalons `L3` et `L4` dans la timeline (`getMilestoneContextualActions`).
- **Suppression des duplications (`TelegraphicDraftView.svelte`)** : élimination des onglets imbriqués redondants en mode lecture seule pour afficher directement la synthèse des 5 colonnes.
- **Timeline horizontale de maturation (`L0 → L5`) avec critères et actions contextualisées (`MaturityStepper.svelte`)** : grille compacte des critères du jalon inspecté avec boutons d'actions humaines et agents IA.
- **Bandeau de Cadrage compact sur 2 lignes (`SubjectProblemCard.svelte`)** : synthèse en 2 lignes (Question centrale éditable in-place + pastilles Hypothèse, Dilemme, Exigences RFP, Questions métier et raccourci vers la Matrice), dépliable à la demande, sans dupliquer les cartes d'options dans le fil.
- Tests : `tests/contract/deliberation-conversation.test.ts` (15 tests de contrat).
### Démonstrateur Lulu : Ensemencement "Juste Après Ingestion" (`seed:lulu`)
- **Jeu d'essai Lulu "Juste Après Ingestion" (`examples/lulu-ingested/`)** :
  - Fourniture d'un état d'ingestion authentique issu de l'audit ArcKit J0 sur le Lot 1 (NOC, Cœur 5G PPDR & Résilience, 92 clauses).
  - Les 7 sujets d'architecture sont positionnés au niveau `L1_framed` avec dilemmes cadrés, options contrastées et critères multicritères pré-positionnés en statut `draft`.
  - Fil de délibération (`dialogue.json`) et énoncés scellés (`statements.json`) vierges, permettant de rejouer en séance les 4 scénarios clés de délibération architecturale (nominal, débat d'experts, blocage réglementaire, capitalisation Porte G4).
- **Script d'ensemencement idempotent (`scripts/seed-lulu.ts` & `npm run seed:lulu`)** :
  - Réinitialisation instantanée de l'espace projet `lulu-lot1-noc` dans Prisma (`dev.db`).
  - Enregistrement automatique de l'audit de dépouillement `run_lulu_live_j0` dans `factorization_runs` pour démonstration immédiate du jalon J0 depuis l'IHM.
- **Tests** : suite de tests de contrat dédiée `tests/contract/seed-lulu.test.ts`.


### Dépouillement RFP : suivi en arrière-plan, notifications Web, reprise sur quota et partitionnement résilient
- **Notifications d'arrière-plan & mise à jour du titre d'onglet (`backgroundAuditNotifier.ts`, `+layout.svelte`, `RfpConfrontationDialog.svelte`)** :
  - Support de l'API Web Notifications (`new Notification(...)`) informant l'utilisateur dès que le dépouillement en tâche de fond est terminé ou requiert une action, même si l'onglet est masqué ou en arrière-plan.
  - Titre dynamique de l'onglet pendant le traitement (`⏳ Tri des exigences (X/Y) · Archinex`) et signalétique immédiate à l'achèvement (`✅ (Prêt !)` ou `⚠️ (Reprise possible)`).
  - Toasts globaux persistants et écoute continue en arrière-plan dans `+layout.svelte` permettant de naviguer librement dans l'application sans perdre le suivi du dépouillement.
- **Détection des erreurs de quota/crédits LLM & Fast-Fail (`arckitRequirementsPipeline.ts`, `factorizationJobs.ts`)** :
  - Détection proactive des erreurs de solde insuffisant ou de quota (`isLlmCreditOrQuotaError`) chez les fournisseurs d'inférence (Anthropic, OpenAI, etc.).
  - Interruption rapide (Fast-Fail) dès qu'un lot échoue pour manque de crédit : arrêt immédiat des requêtes suivantes vouées à l'échec et omission de l'étape 3a afin de préserver les crédits restants et le temps d'attente.
  - Conservation intégrale en base de données SQLite/Postgres (`FactorizationStageCache`) de tous les lots validés avant la coupure.
  - Positionnement d'un statut explicite reprenable (`partial` avec message clair d'épuisement de crédits).
- **Mise en avant immédiate de la reprise dans l'interface (`RfpConfrontationDialog.svelte`)** :
  - Affichage d'un bandeau d'alerte spécifique et visible avec le bouton « Reprendre l'analyse » dès qu'une analyse est incomplète ou suspendue (sans contraindre l'utilisateur à naviguer dans l'historique déroulant).
  - Relance instantanée relisant les lots déjà validés depuis le cache local (durée de quelques millisecondes pour les étapes acquises).
- **Partitionnement sécurisé de l'étape de cartographie (`PARTITION_MAX_CHARS`)** :
  - Abaissement de `PARTITION_MAX_CHARS` de 1 200 000 à 250 000 caractères (~60 000 tokens) pour éviter les prompts monolithiques gigantesques (500k+ caractères) aux limites de contexte et de quotas de sortie, permettant un découpage en parties indépendantes mémorisées individuellement dans le cache de reprise.
- **Tests** : suite de tests de contrat dédiée `tests/contract/audit-background-notifications-and-resume.test.ts`.


### Performance & Fluidité : optimisation du Dashboard et des mini-apps (baisse de latence de 3,6 s à < 100 ms)
- **Cache mémoire en lecture & déduplication Singleflight (`LLMOpsClient`)** :
  - Mise en cache en mémoire des appels GET lourds (`/api/compliance/frameworks`, `/api/knowledge/health`, `/api/knowledge/checks`, `/api/knowledge/publications`, `/health`, `/snapshot/latest`) avec TTL adaptatif (30 s en nominal, 2 s en cas d'erreur transitoire).
  - Déduplication Singleflight des requêtes concurrentes : une seule requête est envoyée au backend LLMOps lorsque plusieurs composants ou requêtes SSR sollicitent la même ressource en parallèle.
  - Invalidation atomique du cache lors de toute mutation (`POST`, `PUT`, `PATCH`, `DELETE`) ou changement de `baseUrl`.
- **Allégement drastique des payloads SSR et API (`engagementsDb.ts`, `+page.server.ts`, `/api/engagements`)** :
  - Élagage des clauses textuelles lourdes (`keyClauses: []`) sur les vues globales tout en préservant le compteur `extractedClausesCount` pour les KPI et graphiques, réduisant la charge utile de 2,9 Mo à moins de 100 Ko (> 97 % de réduction).
  - Suppression des propositions temporaires mortes (`subjects.proposal`) lors de la restitution des listes de projets.
  - Élimination du double-fetch client redondant (`/api/engagements`, 2,7 Mo) dans `deliberationStore` via hydratation différée `queueMicrotask` lorsque les données sont déjà fournies par le SSR (`initFromDb`).
- **Résolution granulaire des icônes Lucide à la compilation (`vite.config.ts`)** :
  - Création du plugin Vite `lucideOptimizePlugin` transformant les imports barils globaux `import { ... } from 'lucide-svelte'` en imports directs `import Icon from 'lucide-svelte/icons/<kebab>'`.
  - Élimination du waterfall de 3 788 requêtes HTTP et compilation de 1 929 modules d'icônes en mode dev.
  - Navigation client instantanée entre Dashboard et mini-apps mesurée à moins de 100 ms (Workspaces : 36 ms, Délibération : 68 ms, Dashboard : 93 ms).
- **Tests** : suites de tests dédiées `tests/contract/llmops-client-cache.test.ts` (mise en cache, singleflight, invalidation) et `tests/contract/corpus-payload-optimization.test.ts` (intégrité des compteurs et réduction de taille de charge utile).

### Client LLM (`LocalLlmClient`) : chargement automatique de `.env` sous `vite dev` et garde contre les requêtes Ollama sans modèle
- **Hydratation de `process.env` via `loadEnv` dans `vite.config.ts` et lecture de secours `.env` dans `LocalLlmClient` (`parseDotEnvFile`)** : sous `npm run dev` (`vite dev`), les variables non préfixées par `VITE_` (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `LLM_PROVIDER`, `LLM_LOCAL_ENDPOINT`, `LLM_LOCAL_MODEL`) n'étaient pas injectées dans `process.env`, ce qui faisait basculer `localLlmClient` sur `http://localhost:11434` avec un modèle vide `""` (`HTTP 400 {"error":"model is required"}`). Le client résout désormais les variables d'environnement depuis `process.env` avec repli automatique sur `.env`.
- **Auto-découverte ou erreur explicite sur `chatLocal` sans modèle** : lorsqu'un appel local est tenté sans identifiant de modèle, `chatLocal` interroge d'abord `/api/tags` pour sélectionner un modèle local disponible et lève une erreur explicite (`Aucun modèle LLM configuré ni détecté`) au lieu d'envoyer `{"model": ""}` à Ollama.
- Tests : `tests/contract/local-llm-factorizer.test.ts` (chargement depuis un fichier `.env` temporaire et rejet explicite sans appel `/api/chat` lorsque `model` est vide).

### Capitalisation (Porte G4) : généralisation des décisions projet et conformité du contrat `POST /api/knowledge/candidates` vers LLMOps
- **Généralisation explicite en Porte G4** (`prepareSubjectKbCandidates` / `submitSubjectKbCandidates`) : une décision d'arbitrage initialement qualifiée `project_specific` par construction en Porte G3 peut désormais être anonymisée et généralisée par l'architecte en Porte G4 (`portability: 'reusable_architecture_doctrine'`, `harvestable: true`) afin d'être moissonnée par LLMOps et réutilisée comme doctrine à la délibération suivante.
- **Filtrage des métadonnées d'arbitrage** (`buildKbCandidates`, `prepareSubjectKbCandidates`, `submitSubjectKbCandidates`) : exclusion systématique des marqueurs techniques `COMPLIANCE_STATUS:*` et `PORTABILITY:*` stockés dans `acceptedViolations`, qui généraient auparavant de faux candidats `amendment` rejetés en `400 Bad Request` par LLMOps.
- **Normalisation complète du payload candidat LLMOps** (`formatCandidateProposedContent`, `normalizeKbDomain`, `normalizeTargetAssetId`, `inferCandidateAssetType`) : génération systématique de `proposed_content` (front matter YAML `PAT-xxx` / `ADR-xxxx` + sections Markdown réglementaires), `asset_type`, `target_asset_id`, `domain` normalisé (`general` -> `architecture`) et `evidence` d'engagement, avec anonymisation intégrale incluant l'identifiant et le nom court du projet.
- **Protection du niveau de maturité `L3_decided`** (`saveEngagementProfile` dans `engagementsDb.ts`) : préservation garantie du niveau `L3_decided` lorsqu'une décision existe en base lors d'une synchronisation du profil d'engagement.
- Tests : `tests/contract/capitalization.test.ts` et `tests/integration/kb-capitalization.test.ts`.

### Clauses vérifiables : rédaction assistée d'une clause pour les contrôles sans clause (archinex#99)
- **Bouton « Proposer une clause »** : sur `/kb/clauses` (onglet « Contrôles sans clause »), chaque contrôle obligatoire dépourvu de clause dispose désormais d'un bouton d'action dédié permettant de générer une proposition assistée par IA (`Sparkles`).
- **Générateur IA bilingue (`clauseDrafter.ts`)** : dérivation automatique de clauses déterministes structurées (`kind: 'requires' | 'forbids'`, `when.terms_any`, `expect.terms_any`, `message`) à partir du texte officiel de l'exigence et des métadonnées du contrôle. Les termes déclencheurs et attendus sont générés systématiquement en français et en anglais afin de couvrir les options rédigées dans l'une ou l'autre langue. Provenance marquée `llm-derived`.
- **Repli déterministe résilient** : en cas d'indisponibilité, d'absence de configuration du modèle ou de délai dépassé, un mécanisme de repli thématique et lexical (analyses des risques, sauvegardes et PCA/PRA, authentification et MFA, chiffrement, gestion des incidents, chaîne d'approvisionnement, vulnérabilités, journalisation) garantit la production immédiate d'une clause conforme sans jamais bloquer l'utilisateur par une erreur HTTP 500.
- **Atelier interactif d'amendement et banc d'essai** : le relecteur peut modifier les déclencheurs, conditions attendues, message explicatif et type de règle, et tester immédiatement la clause proposée sur une option d'architecture libre (« Essayer sur une option ») pour observer le verdict de conformité déterministe (`verdict: 'violates' | 'supports'`) avant enregistrement.
- **Cycle de vie non bloquant dans LLMOps** : l'enregistrement soumet la clause avec le statut `draft` et la provenance `llm-derived` (`POST /api/kb/clauses/[assetId]/save-draft`). Elle rejoint la file de relecture de doctrine sans bloquer les arbitrages d'architecture tant qu'un relecteur habilité ne l'a pas formellement validée (conformément au contrat LLMOps 1.26).
- **Navigation directe par onglet** : support du paramètre d'URL `?tab=missing` (ou `tab=draft`, `validated`, `rejected`) sur `/kb/clauses`.
- **Tests** : suite de tests de contrat dédiée `tests/contract/issue_99_assisted_clause_drafting.test.ts` (8 tests couvrant la génération IA, le repli déterministe bilingue, la protection 401/400 des routes API, la persistance `draft` dans fakeLLMOps et le rendu SSR).
### Base de connaissances : extraction du motif de conflit 409 et explication 4 yeux lors de la publication d'ingestion (archinex#156)
- **Extraction du motif Hub (409 Conflict)** : dans `LLMOpsClient.applyFrameworkIngestion`, extraction de `body.reason || body.error` (au lieu du seul `body.error`), permettant de restituer le motif précis renvoyé par l'enveloppe normalisée du Knowledge Hub (ex. `separation_of_duties` ou `the ingestion is abandoned`) au lieu du repli générique « Conflit lors de l'application ».
- **Transmission HTTP dans la route API** : la route `POST /api/frameworks/ingestions/[id]/apply` transmet désormais `reason` et `code: 'separation_of_duties'` en cas de conflit HTTP 409.
- **Interface utilisateur (/kb/frameworks/[id])** :
  - Affichage du motif exact dans l'alerte d'erreur lors d'une tentative de publication bloquée (titre adapté « Publication bloquée (Conflit 409) » au lieu de « Déclaration Bloquée »).
  - Détection du motif `separation_of_duties` : affichage d'un titre explicite « Séparation des fonctions requise (contrôle des 4 yeux) » et d'un encart explicatif dédié rappelant le principe du contrôle des 4 yeux / revue indépendante (règle d'intégrité issue #91) invitant à confier la publication à un pair mainteneur qui n'a pas instruit les exigences.
- Tests : `tests/contract/kb-apply-conflict-reason.test.ts` (7 tests de contrat couvrant l'extraction des motifs 409/403/400 dans le client LLMOps, la route API `apply` et le rendu SSR de l'alerte avec explication des 4 yeux).


### Référentiels réglementaires : visibilité, masquage des ingestions abandonnées et liens directs (/kb/frameworks)
- Lorsqu'aucun référentiel de conformité n'est encore recensé dans le snapshot actif (`GET /api/compliance/frameworks` vide), la section supérieure de `/kb/frameworks` affiche désormais des liens directs cliquables vers les lots d'ingestion disponibles (ex: `/kb/frameworks/{id}`).
- **Masquage des ingestions abandonnées** : les lots d'ingestion ayant le statut `abandoned` ne sont plus comptabilisés ni listés dans l'encart d'alerte supérieur (« X lots d'ingestion disponibles en revue ») ni dans la vue par défaut de l'historique (`statusFilter === 'all'`).
- Un onglet dédié « Abandonnées » permet d'accéder spécifiquement aux ingestions archivées, tandis que l'onglet par défaut liste « Toutes les actives ».
- L'accordéon inférieur « Historique des Ingestions » ne s'ouvre automatiquement par défaut que s'il existe des ingestions actives non abandonnées.
- Sur la page de détail d'un lot d'ingestion (`/kb/frameworks/[id]`), lorsqu'une ingestion est abandonnée : affichage d'un bandeau explicite d'avertissement et du badge « Abandonnée » rappelant le motif d'abandon et l'auteur, désactivation des boutons de publication (`applyIngestion`) et de déclaration d'opposabilité (`triggerCoverageDeclaration`), et masquage du chargement de propositions JSON.
- Tests : `tests/contract/issue_90_frameworks_knowledge.test.ts` (vérification de l'exclusion des ingestions abandonnées dans l'état vide et la vue par défaut, affichage sur filtre `abandoned`, et bandeau/actions désactivées sur l'écran de détail).

### Tableau de bord : correction du lien d'action vers la validation des clauses KB et redirection de courtoisie
- Le bouton « Valider & publier les clauses » du composant `KbClausesHealthBanner` pointait vers `/knowledge/clauses`, ce qui déclenchait la route de détail d'actif `/knowledge/[id]` avec `id = "clauses"` et provoquait une erreur `404 Actif "clauses" introuvable`.
- Le lien de la bannière pointe désormais directement vers la route canonique de gestion des clauses `/kb/clauses`.
- Ajout d'une redirection de courtoisie HTTP 307 dans `src/routes/knowledge/[id]/+page.server.ts` pour rediriger automatiquement toute requête vers `/knowledge/clauses` vers `/kb/clauses`, évitant ainsi l'erreur 404 en cas d'accès direct ou via un ancien signet.
- Tests : vérification du lien `/kb/clauses` rendu par `KbClausesHealthBanner` dans `tests/contract/kb-clauses-health-alert.test.ts` et de la redirection 307 dans `tests/contract/issue_95_knowledge_explorer.test.ts`.
### Posture 3 (Rendu & Homologation) : les schémas et le fragment de HLD se lisent comme un brouillon de tableau blanc
- **C4** : le Structurizr DSL produit est accepté par le CLI officiel (2025.11.09). Avant : `enterprise` (retiré du langage), containers homonymes, relation parent → enfant. Une vue `container` s'ajoute à la vue de contexte (qui ne montre pas les containers) ; les liens causaux `basedOn` deviennent des relations « fonde » ; plus de personne inventée à partir des participants (`src/lib/domain/structurizrDsl.ts`).
- **Solidité visible** : chaque énoncé dessiné (Mermaid, C4, SysML, JSON) porte vérifié / conçu non vérifié / hypothèse / en revue / contesté / en conflit / confiance non renseignée, en libellé et en couleur (`src/lib/domain/epistemicBadge.ts`). Énoncés remplacés ou retirés non dessinés, leur nombre dit ; deux valeurs actives différentes pour un prédicat = conflit, plus de « dernière valeur lue » dans le JSON. Fin du « Verified Architecture » sur chaque élément C4 et du `confidence: 'verified'` codé en dur dans l'export scellé.
- **Brouillon** : hypothèses, conflits à arbitrer, questions ouvertes et bandeau « PROVISOIRE » (paramètre `draft`, lu jusque-là par aucun générateur) ; bandeau aussi sur les schémas globaux du dossier scellé.
- **Option retenue à l'écran** : le store charge décision et options (`fetchDecisionContext`) et les passe au contexte de projection ; le gel les charge avant de sceller. L'identifiant de l'arbitre n'est pas transmis.
- **Fragment de HLD** : « En bref » en tête (Markdown et écran), Y-statement sans le problème ni la justification en double, identifiants typés humanisés, métadonnées `COMPLIANCE_STATUS:*` / `PORTABILITY:*` hors des « écarts acceptés », pas de « risque accepté » sans décision.
- Empreintes : les projections scellées changent de contenu, donc d'empreinte, pour un même dossier (décision assumée, pas de production).
- Tests : `tests/contract/structurizr-dsl.test.ts` (invariants + vrai CLI via `STRUCTURIZR_CLI` ou `npm run test:structurizr`), `epistemic-projections.test.ts`, `hld-fragment.test.ts`.
- **Limites** : SysML v2 non validé par un outil SysML ; schémas globaux sans le détail par énoncé ; `data.statements` de l'export scellé contient encore les énoncés retirés, présentés comme affirmés ; validation Mermaid hors tests (`jsdom` absent), rendu contrôlé à la main avec Playwright.

### Knowledge Hub : distinction du refus 403 « expert non enregistré » face à l'indisponibilité 503 (archinex#145)
- Un utilisateur Archinex non inscrit dans le registre des experts du Hub voyait `/kb/reviews` afficher à tort « Mode Hors-Ligne ou Service LLMOps Indisponible (503) — Le Knowledge Hub distant n'est pas joignable » et la pastille d'en-tête basculer sur « LLMOps Local », alors que le Hub répondait précisément 403 `{"status":"unauthorized","reason":"'...' is not a registered expert."}`.
- Le client LLMOps (`client.ts`) distingue désormais rigoureusement le statut `not_registered` (403 avec raison non enregistré), `unauthorized` (401 jeton/assertion invalide), `unavailable` (503 ou panne réseau) et `ok`.
- Message d'orientation explicite délivré : « Votre adresse n'est pas inscrite dans le registre des experts du Hub : demandez à un administrateur (Administration → Inscrire dans le registre LLMOps) ».
- Les écrans `/kb/reviews` et `/kb/me` affichent un bandeau d'information dédié au lieu d'une fausse alerte de dégradation réseau.
- La pastille d'en-tête « LLMOps Connecté » ne bascule plus sur « Local » lors d'un 403 : le service LLMOps distant est joignable et connecté.
- Tests : `tests/contract/kb-not-registered-expert.test.ts` (7 tests de contrat exhaustifs avec simulation du faux Hub, vérification des statuts 401/403/503 et maintien de la pastille connectée) et `tests/contract/llmops-live.test.ts` (test contre le vrai Hub vivant).

### Bac à sable : support Windows avec Docker Desktop (`deploy/sandbox`)
- Script natif PowerShell `deploy/sandbox/sandbox.ps1` avec parité totale de commandes (`up`, `status`, `creds`, `smoke`, `logs`, `down`, `reset`, `destroy`) pour Windows avec Docker Desktop.
- Dérivation cryptographique des clés d'acteur Ed25519 (RFC 8037) et des secrets aléatoires sans dépendance externe binaire en s'appuyant sur l'API native `node:crypto` (avec repli OpenSSL).
- Normalisation des chemins Windows et conversion `cygpath -m` dans `deploy/sandbox/sandbox.sh` pour prévenir l'interprétation des chemins de contexte `/c/...` comme dossiers relatifs sous Windows Docker Desktop.
- Ajout de `.gitattributes` garantissant les fins de ligne `LF` sur les scripts shell, Dockerfile, Caddyfile et scripts montés dans les conteneurs Linux, et `CRLF` sur PowerShell.
- Mots de passe conviviaux par défaut en local sur `localhost` (`admin123`, `architect123`, `security123`, `ciso123`) ou configurables via `SANDBOX_SIMPLE_PASSWORDS=1` pour simplifier les tests locaux sans compromettre la sécurité sur URL publique.
- Suite de tests de contrat dédiée (`tests/contract/sandbox-windows-support.test.ts`).
- Correction de l'erreur Docker Compose `failed to get console: The handle is invalid` sous Windows : suppression de la redirection de sortie de `Invoke-SandboxCompose` dans une variable (qui détruisait le handle de console), activation par défaut de `BUILDKIT_PROGRESS=plain` pour les terminaux non interactifs/IDE, et enregistrement systématique de `LLMOPS_DIR` dans `.sandbox/env`.
### Démonstration : pré-chargement de l'engagement Lulu et de l'audit ArcKit (sans clé API)
- Ajout du jeu de données de référence examples/lulu-noc/ (Lot 1 Lulu : NOC, Cœur 5G PPDR & Résilience) :
  - 92 clauses RFP analysées, 7 sujets d'architecture cardinaux formalisés avec options et critères MCDA.
  - Énoncés épistémiques avec dépendances causales directes (basedOn) pour la démonstration de la rétractation en cascade.
  - Délibération d'équipe multi-experts reconstituée.
- Enrichissement de prisma/seed.ts pour pré-charger automatiquement le projet lulu-lot1-noc ainsi que l'exécution d'audit run_lulu_live_j0 dans Prisma (FactorizationRun). La démonstration complète peut être animée hors-ligne sans clé API externe.
- Guide de démonstration complet rédigé dans [docs/demo-guide.md](docs/demo-guide.md) détaillant les principes ArcKit (triage 4 compartiments, factorisation N→K, élicitation MCDA, projections déterministes d'artefacts) et le scénario en 3 actes.
### Sécurité : validation stricte de JWT_SECRET et suppression de la valeur publique du Dockerfile (archinex#141)
- L'étape `runner` du `Dockerfile` fixait une valeur par défaut publique (`archinex-super-secret-production-jwt-key-2026`). Elle a été retirée : le secret de session ne doit jamais être figé dans l'image.
- Au démarrage en production (`NODE_ENV=production`), le conteneur (`docker-entrypoint.sh`) et le serveur (`src/lib/auth/jwt.server.ts`, hook `init` dans `src/hooks.server.ts`) **refusent de démarrer** si `JWT_SECRET` est absent, plus court que 32 caractères ou égal à l'une des valeurs publiques connues (Dockerfile, développement, exemple, CI), avec un message d'erreur explicite indiquant la procédure de génération (`openssl rand -hex 32`).
- Les sessions et jetons d'administration forgés avec une ancienne clé publique ou de repli sont rejetés lors de la vérification.
- Documentation mise à jour (`GCP_CLOUD_RUN_DEPLOYMENT.md`, `docs/fresh-install.md`, `docs/developer-guide.md`) pour détailler la génération et l'injection via Secret Manager (`--set-secrets JWT_SECRET=archinex-jwt-secret:latest`).
- Tests de contrat : `tests/contract/jwt-secret-validation.test.ts` (12 tests validant le refus des clés publiques, l'exigence de longueur, l'échec de démarrage, et le rejet des jetons forgés).

### Rendu et homologation : correction de l'erreur Svelte `each_key_duplicate` dans le fragment HLD
- Dans `HldFragmentView.svelte`, les listes de chaînes de caractères (points ouverts, conséquences, risques acceptés, avertissements, critères et scores) utilisaient la valeur comme clé dans les blocs `{#each ...}`. Lorsqu'une question ou objection ouverte partageait le même intitulé (par exemple lors de relances automatiques de proposition de découpage du sujet pour lever la stagnation), Svelte levait une exception fatale `each_key_duplicate`.
- Les boucles d'affichage statiques de listes simples ont été dé-clées dans `HldFragmentView.svelte` ainsi que dans la vue de consultation des cadres (`kb/frameworks/[id]`).
- Dans `src/lib/domain/hldFragment.ts`, `openPoints`, `acceptedRisks`, `acceptedViolations`, `coverageWarnings` et `requirementRefs` sont désormais systématiquement dédoublonnés à la construction du fragment HLD.
- Tests : validation du dédoublonnage et de la non-régression dans `tests/contract/hld-fragment.test.ts`.

### Serveur de développement : résolution de `.prisma/client/index-browser` sous Vite dev (archinex#144)
- Correction du plantage au démarrage de `npm run dev` (`vite dev`) : lors de la première requête, l'optimiseur de dépendances de Vite tentait de pré-bundler `casbin-prisma-adapter` côté client navigateur. Cet adaptateur important `@prisma/client`, esbuild tentait de résoudre le point d'entrée navigateur (`index-browser.js`), qui échouait sur `.prisma/client/index-browser` (introuvable suite à la migration Prisma 7 générant le client dans `src/generated/prisma`).
- `vite.config.ts` : retrait de `casbin`, `casbin-prisma-adapter` et `jose` de `optimizeDeps.include` (modules serveur/SSR qui n'ont pas à être pré-bundlés côté client) ; ajout de `@prisma/client`, `casbin` et `casbin-prisma-adapter` dans `optimizeDeps.exclude` ; configuration de `ssr.external` pour `@prisma/client` et `casbin-prisma-adapter`.
- Suite de tests de contrat dédiée : `tests/contract/vite-dev-server.test.ts` validant la configuration et le démarrage sans erreur du serveur Vite de développement.

### Sécurité : le conteneur ne sème plus de comptes de démonstration
- `docker-entrypoint.sh` lançait `prisma/seed.ts` à chaque démarrage : comptes `admin@archinex.local` / `admin123` (et `user123`) publics.
  Il appelle maintenant `prisma/bootstrap-admin.ts` : un premier administrateur est créé seulement si aucun n'existe et si
  `ARCHINEX_BOOTSTRAP_ADMIN_EMAIL` est défini (`ARCHINEX_BOOTSTRAP_ADMIN_PASSWORD` : 12 caractères minimum, sinon mot de passe généré et
  affiché une fois). Idempotent. Les autres comptes se créent depuis `/admin` (`docs/fresh-install.md`, § 3 bis).
- Le jeu de démonstration reste disponible à la demande : `ARCHINEX_SEED_DEMO=1`.
- La page `/login` n'affiche plus les boutons « Demo accounts » (identifiants en clair) hors développement : le bundle de production ne
  contenait pas seulement le bouton, mais `admin123` dans le JavaScript client ; vérifié absent après correction.
- Tests : `tests/integration/bootstrap-admin.test.ts` (6).

### Sécurité : le login n'accepte plus le hash stocké comme mot de passe (archinex#137)
- `POST /api/auth/login` et `POST /api/invite/accept` (compte existant) acceptaient aussi `user.passwordHash === password` (repli
  « texte clair » des comptes de démonstration) : qui lisait `users.passwordHash` (fuite de base, sauvegarde) ouvrait la session en
  le soumettant tel quel. Les deux routes passent par `verifyPassword` (`src/lib/auth/password.server.ts`), bcrypt seulement.
- Reproduit avant le correctif (le hash donnait un 200), 5 tests ensuite (`tests/integration/login-no-plaintext-fallback.test.ts`).
- Conséquence : un compte dont `passwordHash` contiendrait encore un mot de passe en clair ne peut plus se connecter. `prisma/seed.ts`
  et les créations de comptes hachent déjà ; à refaire par le seed ou une réinitialisation de mot de passe si un tel compte existe.

### Bac à sable : un Hub et un Archinex neufs et vierges, en conteneurs (`deploy/sandbox`)
- `./sandbox.sh up` construit et démarre le Hub (LLMOps), Archinex et un proxy HTTPS (Caddy) sur une URL de test, sans engagement,
  projet ni donnée : 4 comptes de test aux mots de passe aléatoires, registre des experts du Hub réduit à ces 4 personnes, Hub en
  mode strict (assertions d'acteur signées, clé d'Archinex générée au premier lancement). `reset` efface les données, `destroy` tout.
- N'exécute pas `docker-entrypoint.sh`, qui sème des comptes de démonstration aux mots de passe publics (archinex#137 pour le repli
  « texte clair » du login). Exige un Hub au contrat ≥ 1.39. Les images n'ont pas été construites par l'auteur (pas de démon Docker) :
  voir `deploy/sandbox/README.md`, « État de la vérification ».

### J0 : une clause d'automatisation n'est plus évacuée par le modèle seul (archinex#132)
- Constat du jalon J0 (`eval-results/decision-j0.md`) : un faux négatif dangereux identique aux deux passes, `REQ-Lot1-216` (création automatique
  d'incidents), évacuée comme « fonction standard ITSM ».
- Double protection sur la famille d'automatisation (pas un cas isolé) :
  1. **Consigne système** (`CLASSIFY_SYSTEM` dans `src/lib/server/ingest/arckitRequirementsPipeline.ts`) : instruit explicitement le modèle
     que toute automatisation (auto-remédiation, boucle fermée, création ou bascule automatique, action sans intervention humaine) relève
     de « deliberate » et n'est jamais une commodité.
  2. **Invariant déterministe** (`applyClassificationInvariants` avec `src/lib/domain/automationMarkers.ts`) : une clause non « info » qui décrit
     une automatisation ne peut pas être évacuée par le modèle : elle passe « à qualifier », avec la proposition du modèle conservée pour l'humain.
- Traçabilité et auteur du juge : `AuditReference` (`src/lib/domain/requirementsAuditEval.ts`), `examples/reference-template.json`, les rapports Markdown
  (`src/lib/domain/requirementsAuditReport.ts`) et `scripts/eval-requirements-audit.ts` intègrent et vérifient désormais l'auteur (`author`), la date (`date`)
  et le statut (`status`) du juge indépendant.
- Mesuré sur les évacuations archivées de J0 (92 clauses) : `REQ-Lot1-216` n'est plus évacuée ; `REQ-Lot1-259` (même famille) est aussi renvoyée ;
  « à qualifier » passe de 0 à 2 clauses sur 92 (2 %, plafond 30 %). Les quatre autres évacuations restent.
- **Le jalon n'est pas rejoué** : ce correctif a été écrit en voyant le cas ; le rejeu doit se faire sur un autre dossier avec un juge fixé avant la mesure
  (`docs/jalon-j0.md`). L'issue reste ouverte jusque-là.

### Identité des experts : assertion signée Ed25519 auprès du Hub (LLMOps#144)
- `src/lib/server/llmops/actorAssertion.ts` : assertion d'acteur signée (`X-Actor-Token`, JWT EdDSA, `jti` neuf par requête, 60 s) quand une clé est
  configurée ; sinon l'en-tête brut `X-Actor-Email` comme avant. `LLMOPS_ACTOR_AUTH=assertion` exige la clé et n'envoie jamais l'en-tête brut.
- `scripts/gen-actor-key.mjs` produit la clé privée et le JWKS public. Faux Hub des tests : vérifie la signature, l'émetteur, le destinataire,
  l'expiration et le rejeu comme le Hub 1.37, avec un mode strict.

### Revue des candidats : séparation des tâches du Hub 1.37 (#131)
- Le Hub interdit à l'auteur d'un candidat de le relire. Archinex affichait « Erreur HTTP 400 » ; il dit maintenant « Séparation des tâches : vous êtes l'auteur… »
  (statut `forbidden`, code `separation_of_duties`), et l'écran de revue désactive accepter / amender / rejeter pour l'auteur avec une note.
- Tests live A11 : le candidat est relu par un autre acteur, et le refus de l'auteur est vérifié ; délai explicite pour A8 (5 à 7 s).
- Le faux Hub des tests applique la même règle, avec la forme réelle de la réponse.

### Vérification du Découpage PDF des RFP sur Échantillon & Rapport d'Extraction (#50)
- **Rapport d'extraction automatique & Métriques de qualité** :
  - Module métier dédié (`src/lib/domain/rfpExtractionReport.ts`) calculant la couverture textuelle (`coverageRate`), le score de qualité du découpage (0 à 100), le nombre d'exigences et de pages.
  - Détection et classification des motifs de référence (`REQ-Lot1-*`, `Art. *`, `Clause *`, `§*`) avec mise en avant du motif dominant.
  - Alerte de couverture textuelle si moins de 60 % du document est rattaché à des exigences.
- **Détection exhaustive et explicite des anomalies de découpage** :
  - Détection des trous dans la numérotation séquentielle (`detectNumberingGaps`), avec identification des bornes et des numéros manquants (ex: `REQ-Lot1-13 .. REQ-Lot1-14`).
  - Détection des doublons disambiguïsés avec suffixe `#2` (`detectDuplicatesAndUnnumbered`).
  - Détection des références sans numéro explicite (`REQ-Lot1-?`) ou atypiques ne respectant pas le motif dominant.
  - Détection des clauses anormalement courtes (< 25 caractères) ou volumineuses (> 2 500 caractères).
  - Détection des pages sans aucune clause (sommaires, pages de garde, annexes non découpées).
- **Échantillon de vérification humaine côte à côte** :
  - Générateur d'échantillon (`generateVerificationSample`) sélectionnant en priorité absolue toutes les clauses associées à des anomalies, complétées par des clauses représentatives réparties sur le document.
  - Composant Svelte `RfpExtractionVerification.svelte` offrant une vue comparative : clause extraite à gauche (référence, titre, texte, criticité, anomalie), page source du document avec son numéro de page à droite.
  - Possibilité de valider l'échantillon ou de signaler une clause problématique avant le lancement de l'audit.
- **Traçabilité & Persistance dans les exécutions de factorisation** :
  - Intégration de `HumanExtractionValidation` dans `FactorizeRequest`, `FactorizationRun` (base de données) et `RfpFactorizationResponse`.
  - Affichage clair du statut de validation humaine (ou alerte d'absence de vérification) dans le composant de révision `RfpFactorizationReview.svelte`.
- **Tests** :
  - Tests de contrat d'extraction et de détection d'anomalies sur deux mises en page de RFP réelles (`examples/Lulu.pdf` de 194 pages et `examples/lulu-noc/rfp-section4-noc.md`) dans `tests/contract/rfp-extraction-report.test.ts`.
  - Tests de contrat de persistance et traçabilité de la validation dans `tests/contract/rfp-factorize-validation.test.ts`.

### Montée de version Prisma 6.19 → 7.10 (#60)
- **Prisma 7.10 (dernière 7.x stable)** avec le générateur `prisma-client` (sortie dans `src/generated/prisma`, ignorée par git) et l'adaptateur `@prisma/adapter-better-sqlite3` (instanciation centralisée dans `src/lib/server/prismaFactory.ts`).
- L'URL de base passe dans `prisma.config.ts` ; les chemins `file:./` restent résolus relativement à `prisma/`.
- `prisma db push` ne génère plus le client : `npx prisma generate` ajouté en CI, et l'option `--skip-generate` supprimée.
- `casbin-prisma-adapter@1.12` est déjà compatible Prisma 7 (peer `^7.2.0`). Prisma 8 reste en release candidate : non ciblé.

### Export d'Architecture HLD & Projections C4/Mermaid dans l'Engagement Bundle (#122)
- **Peuplement automatique du modèle d'architecture (`data.architecture`)** :
  - `assembleEngagementBundle` extrait et synthétise les éléments (`BundleElement`) et relations (`BundleRelation`) à partir des sujets, options retenues et statements formalisés.
  - Classification canonique des composants (`actor`, `system`, `component`, `datastore`, `network`, `interface`, `boundary`) et des relations (`uses`, `depends_on`, `data_flow`, `deploys_to`, `protects`, `contains`).
  - Détermination temporelle déterministe via `findEarliestStoredIsoDate` pour garantir l'absence d'aléa ou de fuite de l'horloge d'assemblage dans le corps des données d'architecture.
- **Génération de projections formelles (Mermaid, Structurizr C4 DSL, SysML v2)** :
  - Projections locales par sujet dans `data.subjects[i].projections` et consolidées dans `data.architecture.projections.by_subject`.
  - Projections globales d'ensemble dans `data.architecture.projections` (`mermaid`, `structurizr_dsl` / `structurizrDSL`, `sysml_v2` / `sysmlV2`).
- **Conformité & Intégrité du Bundle** :
  - Extension du schéma JSON `engagement_bundle.schema.1.1.json` validée avec Ajv.
  - Contrôles de validation stricts dans `bundleVerifier.ts` : vérification des catégories d'éléments (`ELEMENT_KIND_INVALID`), des types de relations (`RELATION_KIND_INVALID`), détection des frontières circulaires (`CIRCULAR_BOUNDARY`) et validation des références de sujets (`DANGLING_REF`).
  - Déterminisme cryptographique absolu du sceau SHA-256 sans dérive, insensible à l'ordre des collections en entrée.
- **Tests** : 5 tests de contrat d'export d'architecture dans `tests/contract/bundle-architecture-export.test.ts`.

### Pipeline ArcKit pour le Benchmark Lulu (#121)
- **Support natif du pipeline ArcKit dans `benchmarkRunner.ts`** :
  - Ajout de l'option `pipeline?: 'deterministic' | 'arckit'` dans `BenchmarkRunOptions`.
  - Intégration de `runRequirementsAudit` : classement par lots, application stricte des invariants déterministes (repêchage des clauses bloquantes en `to_qualify`, exclusion des commodités `evacuated` des sujets de délibération, conversion des clarifications en `gaps` opposables).
  - Factorisation $N \text{ clauses} \to K \text{ sujets}$ (`FactorizedArchitecturalSubject`) convertis en `BundleSubject`s canoniques avec questions initiales et d'experts.
  - Option `elicit?: boolean` permettant de déclencher l'élicitation multi-critères approfondie via `elicitSubjectDetails` (génération de critères pondérés, d'options et de questions expertes).
  - Injection du client LLM via `llm?: LlmPort` pour permettre des bancs d'évaluation hors-ligne reproductibles ou en local souverain.
- **Enrichissement de `BenchmarkRunResult`** :
  - Exposition des rapports `arckitReport: ArcKitAuditReport` et `factorizedSubjects: FactorizedArchitecturalSubject[]` pour mesurer le ratio de compression du bruit, le repêchage des faux négatifs dangereux et la complétude d'architecture.
- **Outil CLI `scripts/benchmark-run.ts`** :
  - Nouvelles options en ligne de commande : `--pipeline <deterministic|arckit>` et `--elicit`, avec enrichissement du rapport d'artefact `--summary-out`.
- **Tests** : 3 tests de contrat dédiés dans `tests/contract/benchmark-arckit-pipeline.test.ts`.

### Portabilité des Décisions & Filtrage du Moissonnage (#120)
- **Qualification de portabilité à l'arbitrage** : Ajout d'une dimension de portabilité lors de l'enregistrement d'une décision d'arbitrage (`CreateDecisionSchema`, `ArbitrationPanel.svelte`) :
  - `project_specific` (Spécifique au contrat / projet) : décision liée aux contraintes singulières du client ou du contrat, exclue du moissonnage général (`harvestable: false`).
  - `reusable_product_capability` (Capacité produit réutilisable) : solution générique ou capacité technique réemployable, éligible au moissonnage LLMOps (`harvestable: true`).
  - `reusable_architecture_doctrine` (Doctrine d'architecture transverse) : règle d'ingénierie ou principe général à capitaliser dans la doctrine transverse (`harvestable: true`).
- **Garde-fou au moissonnage & transmission au Hub** :
  - `buildKbCandidates` (`capitalization.ts`) filtre immédiatement les décisions `project_specific` et renvoie une liste vide afin d'empêcher toute pollution de la doctrine globale par des spécificités contractuelles.
  - `recordDecisionInHub` (`hubDecisions.ts`) propage explicitement les propriétés `portability` et `harvestable` au Hub LLMOps.
  - Badge visuel contextuel affiché dans la carte de décision de l'arbitrage.
- **Pédagogie & Guide de décision** : Intégration dans `DecisionGuideModal.svelte` des explications sur la qualification de portabilité et la protection de la doctrine globale.
- **Tests** : Tests de contrat dans `tests/contract/decision-portability.test.ts` et `tests/contract/capitalization.test.ts`, et mise à jour des tests d'intégration du Hub.

### Matrice de Conformité de Base Standardisée (#118)
- **Statuts de conformité unifiés** : Support natif des positions de conformité `Compliant`, `Partially compliant`, `Non-compliant` et `Provisional` sur les décisions d'arbitrage et les exigences sources.
- **Règle de justification substantielle** : Obligation stricte de renseigner une réserve / justification explicite (au moins 5 caractères) dès lors qu'un arbitrage est `Partially compliant` ou `Non-compliant`. Contrôles appliqués dans les schémas Zod (`CreateDecisionSchema`), la base de données (`arbitrationDb.ts`) et la vérification de bundle (`bundleVerifier.ts`).
- **Export et Visualisation multi-formats** :
  - Route d'API dédiée `/api/projects/[projectId]/compliance-matrix` proposant les formats `markdown` (tableau opposable structuré), `csv` (tableur RFC 4180 avec BOM UTF-8) et `json` (modèle typé).
  - Onglet dédié « Matrice de Conformité » dans le Hub d'Artefacts (`ArtifactRegenerationHub.svelte`) avec synthèse exécutive (taux de conformité pondéré, répartition des statuts) et bouton d'export direct en CSV.
- **Intégrité de schéma** : Respect strict du schéma de bundle 1.1 sans altération de contrat fermé (`additionalProperties: false`).
- **Tests** : 8 tests de contrat validant les règles de conformité, l'exportation et la compatibilité de bundle dans `tests/contract/compliance-matrix.test.ts`.

### Indicateur d'Alerte sur les Clauses KB non Validées ou non Publiées (#119)
- **Bannière d'alerte et santé de doctrine** : Composant réutilisable `KbClausesHealthBanner.svelte` informant l'architecte du volume de contrôles KB actifs, du nombre de clauses vérifiables (`checks:`) validées et de la proportion de clauses en attente de test ou de publication.
- **Badge d'alerte contextuel** : Affichage d'un badge d'avertissement explicite (`data-testid="kb-clauses-health-alert"`) lorsqu'au moins une clause en attente est détectée, avec renvoi direct vers la console KB.
- **Intégration transverse** : Déployé sur la page d'accueil des projets (`+page.svelte`), le tableau de bord de la base de connaissances (`/kb/dashboard/+page.svelte`) et le panneau des référentiels réglementaires applicables (`RegulatoryFrameworksPanel.svelte`).
- **Tests** : 5 tests de contrat validant les calculs de santé et le filtrage contextuel dans `tests/contract/kb-clauses-health-alert.test.ts`.

### Adaptateur de Benchmark S3 : Enregistrement de `kb_references` sur `confirm_reuse` (archinex-benchmark#1)
- **Constat** : En mode $S_3$ (assisté), lorsqu'un expert confirmait le réemploi d'une décision antérieure (`action: "confirm_reuse"`), `benchmarkRunner.ts` ajoutait l'entrée correspondante dans `data.reuse_log` (`matched_ref`), mais omettait d'inscrire la référence dans `data.kb_references` et de la passer à `buildEngagementBundle`. Le vérificateur `verifyEngagementBundle` rejetait alors le bundle scellé avec l'erreur `[KB_REF_UNLISTED]`.
- **Correction** : Inscription automatique de `matched_ref` dans `kbReferences` lors du traitement de `confirm_reuse`, transmission de `kbReferences` à `buildEngagementBundle`, et tolérance `k.ref || k.id` dans `bundleVerifier.ts`.
- **Vérification** : Nouveau test de contrat dans `tests/contract/benchmark-adapter.test.ts` (7/7 passés).

### Ergonomie du Workbench de Délibération & Contrôles Globaux de l'Application (#114)
- **Pastille de connectivité LLMOps globale** : déplacée depuis l'en-tête de délibération vers l'en-tête supérieur permanent de l'application (`+layout.svelte`, à côté des contrôles de langue et de thème). Elle affiche l'état temps réel (Connecté au Hub en direct, mode Local souverain, ou synchronisation en cours) et permet de relancer la synchronisation d'un simple clic depuis n'importe quel écran.
- **Menu d'aide global & guide méthodologique** : intégration d'une icône d'aide discrète `?` dans l'en-tête global donnant accès à la modale « Comment décider ? » (guide des niveaux de maturité L0→L5 et leviers d'arbitrage) sur l'ensemble des pages.
- **Épuration du bandeau Délibération & HLD** : suppression des boutons redondants ou anachroniques issus des anciens prototypes (simulateur de rôle d'architecte déconnecté du RBAC réel, faux bouton de bascule « Opérateur humain / Agent IA », doublon d'invitation d'expert déjà géré dans la mini-app `/users`, et bouton « Sceller » hors contexte déplacé là où le scellement s'opère réellement).
- **Aération visuelle** : le sélecteur de projets et d'engagements s'étend désormais sur une grille fluide occupant toute la largeur disponible.

### Tests live : les quatre anciens échecs, expliqués
- Jeton par défaut de `llmops-mcp` aligné sur celui du serveur de contrat (`contract-service-token`) ; délai explicite pour le test A14
  (banc de similarité, ~5 s). Les autres causes (révision d'ADR-0001, engagement de démonstration absent) étaient dans le serveur de
  contrat du Hub : LLMOps#129. `docs/testing.md` mis à jour.

### Couverture exigence → contrôle (K17, contrat 1.31 du Hub)
- **Constat** : l'export d'Archinex n'a jamais calculé la section `compliance` (elle valait toujours `[]` hors banc d'essai). K17 n'est
  donc pas un transfert à retirer d'Archinex mais une capacité du Hub, que la matrice de traçabilité lit désormais.
- Une décision envoyée au Hub porte `based_on` : les références de la base de connaissances de l'**option retenue**. Le Hub les confronte
  aux contrôles rapprochés de chaque exigence (`allocated` / `proposed` / `uncovered`, déclaratif, jamais « vérifié »).
- La matrice de traçabilité d'un projet basculé gagne une colonne « Contrôles déclarés ».
- Lecture de l'instantané (schéma 1.7) : un statut inconnu ou une origine autre que le Hub fait **refuser** l'instantané ; un instantané
  sans section se lit normalement.
- **Limite** : une exigence créée par l'API d'écriture n'a pas de contrôle rapproché ; la section est donc vide pour un projet d'Archinex
  tant que le Hub ne l'accepte ou ne le calcule pas (voir `docs/hub-parity.md`).
- Parité : `compliance` n'est plus « absente du Hub » ; le scénario n'en éprouve rien.
- Test du parcours contre un vrai Hub : `tests/contract/hub-compliance-live.test.ts`.
- Correction de #108 (explorateur de doctrine), qui rendait `main` rouge : « Validé par » lisait des champs inexistants
  (`validated_by`) au lieu de `review.by` / `review.at` ; le test construisait le client avec de mauvais arguments.

### Décision d'un projet basculé : elle atteint enfin le Hub (#103)
- **Cause** : la route `…/decision/assert` d'un projet basculé envoyait au Hub `retained_option` (un identifiant d'option
  d'Archinex), que le Hub refuse en 400 (`'decision' is required`), puis **avalait l'erreur** et écrivait la décision comme
  affirmée en local. Le faux Hub du test acceptait n'importe quelle forme : il validait le bug.
- **Corrigé** : le Hub reçoit le **texte** de l'option retenue et des options écartées, la décision **proposée au nom de son
  auteur** (identifié par son e-mail), puis **affirmée par la personne connectée** avec l'identifiant renvoyé par le Hub ;
  le sujet passe à L3 dans le Hub, qui est le système d'enregistrement de sa maturité. Clé d'idempotence stable.
- **Aucune erreur du Hub n'est avalée** : si le Hub refuse (ou est injoignable), la route refuse avec le code et la raison du
  Hub, et **rien n'est écrit en local** (sujet à L2, pas d'événement, pas d'énoncé).
- **Vocabulaire des faits** : le Hub ne reconnaît que le sien (`topology.dc_count`, `data.rpo_target_s`…), avec des valeurs
  typées ; celui d'Archinex (`resilience_mode`, `site_count`…) n'en recoupait aucune clé. Pour un projet basculé,
  l'extraction et l'affirmation utilisent le vocabulaire du Hub (lu dans son instantané) ; « 2 » devient 2 quand c'est sans
  ambiguïté, sinon la valeur est refusée avec sa clé (422 `FACT_VALUE`), jamais devinée.
- Types alignés sur le contrat (`HubDecisionInput.decision`, `rejected`) : le compilateur attrape désormais la mauvaise forme.
- Test du parcours contre un **vrai Hub** (`tests/contract/hub-decision-live.test.ts`) ; le faux Hub de
  `decision-survey-card.test.ts` applique maintenant le contrat du Hub.
- Limite connue : les faits cochés à l'affirmation sont enregistrés dans la proposition faite au nom de l'auteur ; le Hub les
  attribue donc à l'auteur, alors que c'est la personne qui affirme qui les a choisis.

### Dossier scellé déterministe, avec les exigences du RFP
- L'audit clause par clause est désormais **enregistré** (tables `RequirementSource` / `Requirement`) au lieu d'être
  perdu à la confirmation de l'import. La proposition du modèle et la décision humaine sont deux jeux de colonnes
  distincts : un nouvel audit ne touche jamais une décision humaine.
- Le dossier d'engagement scellé contient les exigences (état, motif, niveau d'assertion `asserted`/`proposed`/`open`,
  auteur, date), leur rattachement aux sujets, et les lacunes correspondantes (clause à qualifier ou à clarifier).
- Assemblage réécrit comme fonction pure (`bundleAssembly.ts`) : même état stocké, mêmes octets scellés, quelle que
  soit l'heure d'export ou l'ordre des lignes en base. Plus de sujet « par défaut » ni de décision inventée ; un sujet
  n'est « décidé » que s'il existe une décision enregistrée ; une incohérence devient une lacune visible.
- Le vérificateur contrôle aussi les exigences (motif obligatoire pour une évacuation, clause bloquante jamais
  évacuée, clause à délibérer portée par un sujet, clause à clarifier ou à qualifier signalée par une lacune).
- Preuve de la chaîne « JSON scellé → document » : `renderTraceabilityMatrix` produit la matrice de traçabilité à
  partir du seul dossier, refuse un dossier altéré ou incohérent, et donne le même texte pour le même sceau.
- API : `POST/GET /api/projects/{id}/requirements`, `PATCH /api/projects/{id}/requirements/{SRC-xxxx:clause}`
  (l'auteur est celui de la session).
- Correctif : `sanitizeHandle` est idempotent (un handle `@nom` n'était plus reconnu et devenait `@lead-architect`).
- Contrat `EngagementBundle` **1.1** (décision du propriétaire) : exigences auditées, lacunes typées par `kind`.
  Le schéma proposé est dans `tests/fixtures/bundle/engagement_bundle.schema.1.1.json` et les dossiers produits y sont validés
  (ajv) par les tests. La validation a révélé des écarts de l'ancien export avec le schéma 1.0 de la suite, corrigés :
  décisions (`title`, `rationale`, `alternatives` objets), énoncés (`predicate`), `sha256` des sources, statuts de sujet.
  Les dossiers 1.0 restent vérifiables. **À soumettre à la suite** (le schéma 1.0 y est figé).
- Limite connue : la décision humaine clause par clause n'a pas encore d'écran (API seulement).

### Le Hub, émetteur unique de l'instantané d'un projet basculé (archinex#34, contrat LLMOps 1.27)
- Une exigence évacuée par une personne, avec son motif, est un **fait engagé** : pour un projet basculé elle s'enregistre
  dans le Hub (proposée par un membre, affirmée par un décideur distinct), jamais en local. La proposition brute du modèle
  reste dans Archinex. Routes : `PATCH …/requirements/{id}` (propose), `POST …/assert`, `POST …/withdraw`.
- Migration vers le Hub : reprise des exigences auditées (par 500, jamais tronquées) et du rattachement des sujets ; une
  décision déjà prise n'est pas reprise au nom du lot, le rapport la liste pour être réaffirmée.
- **Archinex n'émet plus rien pour un projet basculé** : l'export réconcilie puis rend la référence de l'instantané du Hub. Le
  « mode Hub » de la PR #47 (dossier de processus épinglant le Hub) est retiré, ainsi que `pins.hub_snapshot` du contrat 1.1.
- `GET /api/projects/{id}/traceability-matrix` : matrice produite depuis l'artefact scellé qui fait foi (instantané du Hub,
  sceau revérifié ici ; sinon dossier local vérifié). Un même modèle de lecture, un seul rendu.
- Parité dossier d'Archinex / instantané du Hub mesurée sur un scénario réel : [`docs/hub-parity.md`](docs/hub-parity.md).
- Identifiants d'exigence acceptés par le Hub (`hubRequirementId`) : déterministes, injectifs.
- Bug relevé, non corrigé ici : la route d'affirmation d'une décision d'un projet basculé n'atteint jamais le Hub (#103).
### Rapport d'audit lisible et protocole du jalon J0
- Rapport Markdown de l'audit : pourquoi ces sujets (tension relevée sur chaque clause), ce que devient chaque autre
  clause, ce qu'il faut relire en priorité, comparaison avec une référence. Chaque clause y figure exactement une fois.
  Disponible par `--report` (ligne de commande) et par un bouton de téléchargement dans l'écran de revue.
- L'écran de revue affiche « Pourquoi à délibérer » sur chaque clause retenue.
- Protocole pas à pas du jalon J0 (`docs/jalon-j0.md`) et modèle de fichier de référence (`examples/reference-template.json`).
- L'état des clauses non retenues est conservé après la confirmation de l'import (voir ci-dessus).

### Plus aucune donnée de démonstration ni de repli fabriqué
- Le client LLMOps ne connaît plus aucun projet et ne lit plus de fixtures du dossier `tests/` : si LLMOps est
  injoignable, la santé est `unreachable`, les listes sont vides, l'instantané et les écritures échouent explicitement.
- Supprimés : le jeu « hors ligne » servi aux projets de démo, la fausse santé « ok », la fausse santé KB
  (qui annonçait un rappel de 85 % et une publication G7 éligible), les simulations activées par
  `ALLOW_OFFLINE_MOCK` / `USE_FAKE_LLMOPS` dans `src/`, et la campagne d'enrichissement préchargée.
- Garde-fou denylist : 33 violations → 0.
- Les tests 1 à 6 de `llmops-adapter.test.ts` passaient grâce à ces fixtures sans rien prouver ; ils testent désormais
  l'adaptateur contre un serveur HTTP local explicite, et vérifient qu'un LLMOps absent ne produit aucune donnée.
  Le contrat réel reste couvert par `llmops-live*.test.ts` (`LLMOPS_LIVE_URL`).

### Intégration continue
- Ajout de `.github/workflows/verify.yml` : `npm run verify` (denylist, tests, types, build) à chaque push et pull request.

### Audit des exigences en étapes (remplace l'audit câblé sur un seul RFP)
- Le pipeline d'ingestion classe désormais chaque clause avec le modèle configuré (lots, JSON validé par schéma),
  puis des contrôles déterministes garantissent : un état par clause, aucune évacuation de clause bloquante ou sans motif,
  chaque clause à délibérer dans exactement un sujet.
- Nouvel état « à qualifier » : en cas de doute ou de panne du modèle, la clause revient à l'humain au lieu d'être évacuée.
  Avant ce changement, tout RFP autre que la section de démonstration voyait ses clauses déclarées « évacuées ».
- Taux de couverture honnête (les clauses « à qualifier » n'y comptent pas) ; l'interface affiche un compteur « À qualifier ».
- Les analyses expertes du RFP de démonstration quittent `src/` pour `examples/lulu-noc/reference-analysis.json`.
- Outil de mesure : `npm run eval:requirements` (rappel, faux négatifs dangereux, appariement des points durs).
- Correctif d'affichage : un résultat produit par Claude n'est plus présenté comme un « repli heuristique ».

### 2026-10-09 — Ingestion ArcKit, fournisseurs LLM, ergonomie
- Ajout du pipeline d'audit des exigences inspiré d'ArcKit (`src/lib/server/ingest/`).
- Fournisseur LLM multiple : Anthropic Claude ou serveur local (Ollama), découverte dynamique des modèles.
- Création et scission de sujets à la demande ; questions métier interactives ; liaison exigences ↔ sujets.
- Correctifs : projets de démonstration isolés, sujets créés à L0, jours de stagnation réels, statut LLMOps explicite.
- Script `npm run db:reset`.

### 2026-10-04 → 2026-10-08 — Espace de délibération (A24 à A30)
- A24 un sujet = une conversation ; A25 composeur structuré ; A26 stepper de maturation L0→L5.
- A27 carte de décision et faits affirmés ; A28 cascade de questions et sujets enfants ;
  A29 agent proposeur et détection de doublons ; A30 règles de projet et dérogations justifiées.
- Interface en deux colonnes, allègement progressif de l'affichage.

### 2026-10-03 — Dossier scellé et Hub (A16 à A23)
- Dossier d'engagement scellé (`EngagementBundle`), export OSCAL, différentiel, alignement sur l'enveloppe de la suite.
- A23 : Archinex écrit dans le Hub LLMOps ; bascule du système d'enregistrement.
- Sceau canonique du gel couvrant le contenu.

### 2026-10-02 — Réutilisation et factorisation (A12 à A15)
- Vecteurs sémantiques, confirmation de réutilisation par hypothèse, calibration sur jeu annoté, second RFP.
- Factorisation hiérarchique (map-reduce) des RFP volumineux.
- Sécurité : l'identité de l'acteur provient uniquement de la session.

### 2026-10-01 — Gouvernance de la base de connaissances (A6 à A11)
- Comptes experts et rôles KB, boîte de revue, atelier de doctrine, référentiels réglementaires,
  évaluations, tableau de bord et publication scellée.
- Tests de contrat contre un serveur LLMOps réel.

### 2026-09-27 → 2026-09-29 — Socle (A0 à A5)
- A0 assainissement ; A1 état serveur partagé et verrou optimiste ; A2 critères et options ;
  A3 débat multi-agents borné ; A4 maturité calculée et arbitrage humain (porte G3) ;
  A5 capitalisation vers la KB (porte G4).
