# Réconciliation périodique Nautobot et vue « Dérive » (Issue #379)

Ce document décrit le mécanisme de **réconciliation périodique** par projet et la **vue « Dérive »** (Phase 6 · Build & Réconciliation + pastille dans l'en-tête), en complément du webhook HMAC réactif (#377) et du contrat de write-back des connecteurs (#399).

---

## 1. Principe directeur : jamais de vert par absence de données

Archinex distingue strictement trois postures (`evaluateDriftPosture` dans `src/lib/domain/edp/driftMetrics.ts`) :

| Posture | Condition exacte | Rendu |
|---|---|---|
| **`unverified`** (« Non vérifié ») | Aucune réconciliation réussie, dernière tentative en erreur ou Nautobot injoignable, ou dernière réconciliation réussie dépassant `staleThresholdSeconds`. | Ambre + icône `?` (**jamais vert**) |
| **`drift_detected`** (« Dérive détectée ») | Réconciliation fraîche réussie et au moins un `DriftFinding` ouvert ou une décision `stale`. | Rouge + icône alerte |
| **`no_drift`** (« Aucune dérive ») | Réconciliation fraîche réussie **et** 0 `DriftFinding` ouvert **et** 0 décision `stale`. | Vert + icône bouclier |

En cas de panne de Nautobot :
- le job passe l'état courant à `unverified`, incrémente `consecutiveFailures` et conserve intact `lastSuccessAt` ;
- aucun `DriftFinding` ouvert n'est fermé ;
- aucun objet de réalisation ne reste affiché « Réalisé prouvé » (tous basculent en `unverified`).

---

## 2. Job de réconciliation périodique (`reconciliationJob.ts`)

- **Persistance Prisma** :
  - `ProjectReconciliationState` (`project_reconciliation_states`) : intervalle configurable (`intervalSeconds`, défaut 300 s), seuil de péremption (`staleThresholdSeconds`, défaut 900 s), seuil de silence connecteur (`connectorSilentDays`, défaut 7 j), verrou atomique (`lockToken`, `lockedAt` avec TTL de 5 min), `lastAttemptAt`, `lastSuccessAt`, `lastStatus`, `consecutiveFailures`, `lastRealizationSnapshot`.
  - `ReconciliationRun` (`reconciliation_runs`) : historique des passes (`scheduled`, `manual`, `webhook_recovery`).
- **Idempotence** : `reconcileProject()` s'appuie sur `persistDriftFindings()` (déduplication par `(projectId, fingerprint)`) et résout automatiquement (`remediated` + `resolvedAt`) les écarts disparus uniquement lors d'une passe réussie.
- **Preuve en dérive VRF OOB (`oobVrfReconciliation.ts`, #417)** : lorsque l'EDP actif déclare `oob_segments`, `reconcileProject()` (comme `pullLiveInventoryFromNautobot()`) interroge `/api/ipam/vrfs/`, `/api/dcim/interfaces/` (filtré sur les équipements du projet) et `/api/ipam/vrf-prefix-assignments/` afin de tracer toute absence de VRF OOB, interface de gestion hors VRF OOB, interface de données dans la VRF OOB ou dérive préfixe↔VRF.
- **Filtrage Nautobot 3.x (`STRICT_FILTERING = True`, `depth=1`)** : `resolveProjectTagFilter()` (`src/lib/server/edp/nautobotSync.ts`) interroge `/api/extras/tags/?name=project-<scope>` et n'applique le paramètre pluriel `&tags=project-<scope>` que si le tag existe et autorise le `content_type` du modèle interrogé (évitant les erreurs HTTP 400 sur un projet encore non synchronisé). Les lectures REST de réconciliation et de pull ajoutent `&depth=1` pour résoudre les objets imbriqués (`status`, `device_type`, `tenant`, `tags`, `namespace`, `vlan_group`). En l'absence de filtre serveur, l'isolation reste garantie côté client (préfixe de scope, marqueurs `archinex_*`, namespace / VLAN group).
- **Ordonnanceur** : `ReconciliationScheduler` démarre automatiquement dans `src/hooks.server.ts` hors environnement de test (désactivable via `RECONCILIATION_ENABLED=false`, intervalle par défaut via `RECONCILIATION_INTERVAL_SECONDS`).

---

## 3. État de réalisation (#399) et alimentation de la couverture (#402)

Le module pur `src/lib/domain/edp/realizationStatus.ts` évalue chaque objet planifié à partir des champs personnalisés Nautobot (`realized_status`, `realized_at`, `realized_revision`, `realized_by`, `evidence_ref`) :

- **`realized_proven`** : statut actif/réalisé **et** `evidence_ref` non vide **et** `realized_revision === revision` de l'EDP (avec horodatage `realized_at` valide s'il est renseigné) ;
- **`declared_unproven`** : statut actif/réalisé sans preuve, avec révision divergente ou horodatage invalide ;
- **`planned`** : objet planifié en attente d'exécution dans le délai configuré ;
- **`unverified`** : Nautobot injoignable, donnée périmée ou connecteur muet au-delà de `connectorSilentDays` (y compris sur objet `staged`/`provisioning` figé ou objet absent depuis plus de N jours).

La fonction serveur `getProjectRealizationCoverage(projectId)` (`src/lib/server/edp/driftOverviewService.ts`) expose exactement cette même source de vérité pour la vue de couverture (#402) et l'API `GET /api/projects/[projectId]/coverage` (`resolveCoveragePlannedObjectsForEdp`), sans jamais faire confiance au booléen brut `realizedProven` du JSON de l'EDP.

---

## 4. API & Interface

- **API** :
  - `GET /api/projects/[projectId]/drift` (`?includeResolved=true` optionnel) : retourne posture, ancienneté de dernière réconciliation, indicateurs (findings ouverts par sévérité, âge, délai moyen de détection, délai moyen de résolution, ratio « hors décision »), liste des écarts avec lien direct vers l'objet Nautobot, décisions `stale` et état de réalisation.
  - `POST /api/projects/[projectId]/drift/reconcile` : lance une réconciliation immédiate (`trigger: 'manual'`) ou met à jour la configuration (`action: 'configure'`, incluant `connectorSilentDays`).
  - `POST /api/projects/[projectId]/drift/[findingId]/resolve` : applique une des 3 résolutions humaines tracées (`remediated`, `amended`, `waived`).
  - `POST /api/projects/[projectId]/drift/[findingId]/rehydrate` : réhydrate la nouvelle révision EDP après décision humaine sur le sujet d'amendement, rétracte l'EDP caduc et clôture l'écart.
- **UI** :
  - Pastille dans `ProjectEngagementHeader.svelte` (`data-testid="header-drift-pill"`).
  - Vue complète `Phase5DriftView.svelte` (`data-testid="phase5-drift-view"`, incluant le champ configurable `Silence connecteur (jours)`), panneau `Phase5RealizationPanel.svelte` (affichant explicitement le compteur et badge `Déclaré, non prouvé`) et boîte de dialogue `Phase5DriftResolutionDialog.svelte` intégrées dans `Phase5ConsolidationHub.svelte`.
  - Bandeau de dérive / EDP caduc `SubjectDriftBanner.svelte` dans le fil de délibération (`SubjectThreadView.svelte`).
  - Audit d'accessibilité automatisé (`@axe-core/playwright`) dans `tests/e2e/browser/drift-view-a11y.spec.ts`.

---

## 5. Cycle de vie de la dérive, statut `stale` et résolutions tracées (#378)

Les règles pures de cycle de vie sont définies dans `src/lib/domain/edp/driftLifecycle.ts` et orchestrées côté serveur par `src/lib/server/edp/driftLifecycleService.ts` :

1. **Caducité automatique (`stale`)** : lorsqu'un `DriftFinding` ouvert atteint le seuil de sévérité (`high` ou `critical`), l'EDP associé bascule automatiquement au statut `stale` avec un `staleReason` référençant l'identifiant du finding (sans jamais muter `content`, `policyHash` ni `revision`), émet les événements `EDP_MARKED_STALE` et `DRIFT_DETECTED` dans `DomainEvent`, alimente le fil du sujet (`/api/projects/[projectId]/subjects/[subjectId]/workbench`) et crée des notifications `KbNotification` pour les rôles responsables.
2. **Trois résolutions humaines tracées** (aucune résolution automatique `llm-derived` autorisée, insensible à la casse/espaces) :
   - **Remédier (`remediated`)** : atteste une correction humaine dans Nautobot/LLD avec acteur, rôle et justification (`>= 5` caractères). Refusé tant qu'un amendement est en cours de délibération (`amendedSubjectId` non réhydraté).
   - **Amender (`amended`)** : promeut l'écart en un nouveau sujet de délibération (via `promoteSlotToDeliberationSubject` avec identifiant scopé par projet lorsqu'un emplacement correspond, ou création contextualisée). Une fois la nouvelle décision arbitrée et validée par un humain, `/rehydrate` vérifie l'état `open` + propriété de `amendedSubjectId`, reporte et ajuste l'inventaire planifié selon l'écart amendé (`applyDriftAmendmentToInventory`), valide la révision suivante de l'EDP, rétracte l'EDP caduc (`retracted`) et clôture le finding.
   - **Déroger (`waived`)** : enregistre une dérogation humaine motivée avec date d'expiration obligatoire (`waiverExpiresAt`). Refusé tant qu'un amendement est en cours de délibération. Tant que l'échéance n'est pas atteinte, `persistDriftFindings` préserve l'état `waived` ; à expiration, `reopenExpiredWaivedFindings` réouvre automatiquement l'écart (`state = 'open'`, `reopenedAt` renseigné) et re-déclenche l'état `stale`.
3. **Invariant Porte G4 (`src/lib/server/projects/capitalizationDb.ts`)** : une décision (notamment révisée après amendement) ne peut alimenter la Porte G4 que si l'acteur appelant est un humain habilité (`assertHumanDriftActor`), la décision a été validée par un acteur humain habilité et son dernier EDP associé (y compris `retracted`) n'est ni `stale` ni `retracted`.
