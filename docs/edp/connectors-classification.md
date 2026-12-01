# Classement et relocalisation des adaptateurs et connecteurs

Référence : [ADR-017](../adr/ADR-017-nautobot-point-unique-reconciliation.md), issues #411, #381, #399. Code : [connectors/](../../connectors/README.md).

## Principe

Conformément à l'ADR-017, **Nautobot est l'unique point de réconciliation bidirectionnel d'Archinex** :

- Le cœur d'Archinex (`src/`) n'importe aucun fichier de `connectors/` et bloque par défaut toute écriture directe PR/MR vers une forge Git (`src/lib/server/edp/sylvaGitopsExport.ts` conserve `local_bundle` et place l'ancien mode direct derrière `allowDeprecatedDirectGitops`).
- Les 6 adaptateurs livrés par la PR #363 sont sortis de `src/lib/server/edp/adapters/` vers l'espace dédié `connectors/` (hors cœur applicatif), où ils servent de socle aux connecteurs derrière Nautobot.
- Le connecteur de référence **Sylva GitOps** (`connectors/sylvaGitopsConnector.ts` + `connectors/sylvaBundleBuilder.ts`, #381) consomme directement les objets marqués `archinex_*` depuis Nautobot (REST ou GraphQL), génère le bundle Sylva déterministe conforme aux 15 Golden Rules, ouvre la PR/MR sur Forgejo, GitHub ou GitLab via `connectors/gitopsForgeAdapter.ts`, puis écrit son **statut réalisé et sa preuve** dans Nautobot via son propre jeton au moindre privilège (`connectors/writeBackContract.ts`, #399).

## Tableau de classement des connecteurs et adaptateurs (#411 / #381)

| Connecteur / Adaptateur | Emplacement | Chemins d'écriture identifiés | Classement ADR-017 | Statut write-back (#399) | Suivi |
|---|---|---|---|---|---|
| **Connecteur de référence Sylva GitOps** (`sylvaGitopsConnector.ts`, `sylvaBundleBuilder.ts`) | `connectors/sylvaGitopsConnector.ts` | Lecture `archinex_*` Nautobot → génération `values.yaml` + `workload-cluster.yaml` → PR/MR Forgejo/GitHub/GitLab → PATCH preuves Nautobot | **Connecteur de référence derrière Nautobot** | **Implémenté** (`syncNautobotToSylvaGitops`, `executeWriteBack`, kit 7/7 PASS) | #381 |
| **Forge Git / GitOps (Forgejo / GitHub / GitLab)** (`gitopsForgeAdapter.ts`) | `connectors/gitopsForgeAdapter.ts` | Création dépôt/branche, push de fichiers, ouverture PR/MR (`forgejo`, `github`, `gitlab`) | **Adaptateur forge derrière Nautobot** *(socle du connecteur Sylva GitOps)* | **Implémenté** (`buildWriteBackPayload`, `reportRealizationToNautobot`, kit 7/7 PASS) | #381 |
| **Registre OCI + Cosign + Trivy** (`ociSupplyChainAdapter.ts`) | `connectors/ociSupplyChainAdapter.ts` | Aucune écriture (vérification lecture seule de manifests, signatures et CVE) | **Connecteur derrière Nautobot (contrôle lecture seule)** | **À reprendre** (câblage sur `writeBackToNautobot`) | #355 / #397 |
| **Batfish** (`batfishAdapter.ts`) | `connectors/batfishAdapter.ts` | Création réseau / soumission de snapshot réseau (PUT/POST Batfish) | **Connecteur derrière Nautobot** | **À reprendre** (lecture des objets Nautobot + write-back du verdict d'analyse) | #353 / #397 |
| **OpenBao / Vault / PKI** (`openbaoAdapter.ts`) | `connectors/openbaoAdapter.ts` | Provisionnement montages KV v2 et rôles PKI (`provision: true`, POST) | **Connecteur derrière Nautobot** | **À reprendre** (câblage sur `writeBackToNautobot`, verdict d'existence des chemins/profils) | #354 / #397 |
| **Keycloak (IdP)** (`keycloakAdapter.ts`) | `connectors/keycloakAdapter.ts` | Provisionnement realms, clients OIDC, rôles et groupes (`provision: true`, POST) | **Connecteur derrière Nautobot** | **À reprendre** (câblage sur `writeBackToNautobot`, verdict realms/rôles/scopes) | #357 / #397 |
| **DNS / DDI (Technitium)** (`ddiDnsAdapter.ts`) | `connectors/ddiDnsAdapter.ts` | Création de zones DNS et enregistrements (`provision: true`) | **Connecteur derrière Nautobot** | **À reprendre** (câblage sur `writeBackToNautobot`, verdict de réservation/collision) | #352 / #397 |

## Modules neutres et chemins dépréciés dans le cœur (`src/lib/server/edp/`)

| Module | Rôle | Statut ADR-017 / #381 |
|---|---|---|
| `src/lib/server/edp/sylvaGitopsExport.ts` | Génération déterministe locale (`local_bundle`) et sérialisation YAML | **Garder `local_bundle`** ; ouverture directe GitHub/GitLab **dépréciée** et bloquée par défaut sauf opt-in explicite (`allowDeprecatedDirectGitops: true` / `SYLVA_ALLOW_DEPRECATED_DIRECT_GITOPS=1`) |
| `src/lib/server/edp/manifestSanitizer.ts` | Assainissement anti-secrets (`sanitizeManifests`) et transformation `refined_input` | Déplacé en module neutre ; aucun appel réseau (#411) |
| `src/lib/server/edp/nautobotPlannedExtract.ts` + `src/lib/server/edp/nautobot_planned_extract.graphql` | Lecture seule GraphQL de l'inventaire Nautobot *Planned* | Déplacé en module neutre ; variable `$site_slug: [String]` paramétrée (#411) |

## Contrat de write-back (`connectors/writeBackContract.ts`, schéma `write-back-contract.v1.schema.json`)

Champs écrits par PATCH REST sur l'objet Nautobot cible (jamais de champ d'intention `archinex_*`), validés via Ajv Draft-07 et gardés au moindre privilège (`connectors/connectorAuth.ts`) :

- `schema_version` : `"1.0"`
- `custom_fields.realized_status` : `staged` | `provisioning` | `active` | `failed` | `decommissioning` | `decommissioned` | `unverified`
- `custom_fields.realized_at` : horodatage ISO-8601 (`date-time`)
- `custom_fields.realized_revision` : révision de décision appliquée
- `custom_fields.realized_by` : `<connecteur>@<version>`
- `custom_fields.evidence_ref` : URL ou référence vérifiable (PR, run CI, commit, résultat de Job)
- `status` *(optionnel, omis sur `tenancy.tenant`)* : statut Nautobot aligné sur la progression nominale ([field-ownership.md](field-ownership.md))

Conformité vérifiable par le kit exécutable (`connectors/complianceKit.ts`, commande `npm run check:connector-compliance` couvrant `gitops-forge` et `sylva-gitops`).
