# Connecteurs derrière Nautobot (`connectors/`)

Références : [ADR-017](../docs/adr/ADR-017-nautobot-point-unique-reconciliation.md), [Classification des adaptateurs](../docs/edp/connectors-classification.md), issues #411, #381, #399.

## Rôle et frontière

Cet espace regroupe les **6 adaptateurs Port/Adapter** historiquement créés dans `src/lib/server/edp/adapters/` (PR #363). Conformément à l'ADR-017 :

- **Le cœur d'Archinex (`src/`) n'importe aucun fichier de `connectors/`** et n'exécute aucune écriture directe vers un outil d'implémentation.
- **Nautobot est l'unique point de réconciliation bidirectionnel** : Archinex y pousse l'intention (*Planned*) et y lit l'état réalisé.
- Les connecteurs de `connectors/` vivent **derrière Nautobot** : ils lisent les objets Nautobot, agissent ou vérifient dans l'outil cible, puis écrivent leur statut et leur preuve dans Nautobot via le contrat de write-back (`writeBackContract.ts`, schéma `write-back-contract.v1.schema.json`, #399).

## Contrat de write-back, moindre privilège & kit de conformité (#399)

- **Schéma JSON versionné (`write-back-contract.v1.schema.json`)** : contrat Draft-07 (`additionalProperties: false`) validé par Ajv côté connecteur (`validateWriteBackPayload`) et côté lecture Archinex (`validateWriteBackRecord` dans `src/lib/domain/edp/realizationStatus.ts`, miroir dans `src/lib/schemas/write-back-contract.v1.schema.json`).
- **Jetons dédiés au moindre privilège (`connectorAuth.ts`)** :
  - chaque connecteur utilise son propre jeton via `NAUTOBOT_TOKEN_<NOM_CONNECTEUR>` ou `NAUTOBOT_CONNECTOR_TOKENS` (le jeton d'intention `NAUTOBOT_TOKEN` et le jeton superutilisateur de dev sont rejetés) ;
  - `assertConnectorPatchLeastPrivilege` garantit que les PATCH REST ne touchent qu'à `custom_fields.{realized_status,realized_at,realized_revision,realized_by,evidence_ref}` et optionnellement `status` (jamais `planned` ni aucun champ `archinex_*`) ;
  - `verifyConnectorTokenLeastPrivilege` exécute une sonde RBAC non destructive (`GET` autorisé, `POST`/`DELETE` refusés en HTTP 403).
- **Kit de conformité exécutable (`complianceKit.ts` + `scripts/verify-connector-compliance.ts`)** :
  - Exécuter : `npm run check:connector-compliance` (optionnel : `--json`, `--nautobot-url <url> --token <token>`) ;
  - Vérifie 7 exigences : `schema_conformance`, `revision_match_and_mismatch`, `missing_evidence_rejected`, `idempotency`, `error_degradation`, `no_archinex_mutation`, `least_privilege_token`.

## État des 6 connecteurs

| Connecteur | Fichier | Classement ADR-017 | Write-back #399 |
|---|---|---|---|
| Forge Git / GitOps (Forgejo) | `gitopsForgeAdapter.ts` | **Connecteur derrière Nautobot (socle du connecteur de référence #381)** | Implémenté (`buildWriteBackPayload`, `reportRealizationToNautobot`) |
| Registre OCI + Cosign + Trivy (Zot) | `ociSupplyChainAdapter.ts` | **Connecteur derrière Nautobot (vérification lecture seule)** | À reprendre (reprise sur `writeBackContract.ts`) |
| Batfish (analyse réseau) | `batfishAdapter.ts` | **Connecteur derrière Nautobot** | À reprendre (reprise sur `writeBackContract.ts`) |
| OpenBao / Vault / PKI | `openbaoAdapter.ts` | **Connecteur derrière Nautobot** | À reprendre (reprise sur `writeBackContract.ts`) |
| Keycloak (IdP) | `keycloakAdapter.ts` | **Connecteur derrière Nautobot** | À reprendre (reprise sur `writeBackContract.ts`) |
| DNS / DDI (Technitium) | `ddiDnsAdapter.ts` | **Connecteur derrière Nautobot** | À reprendre (reprise sur `writeBackContract.ts`) |

## Modules neutres conservés dans le cœur (`src/lib/server/edp/`)

- `src/lib/server/edp/manifestSanitizer.ts` (`sanitizeManifests`, `transformSylvaManifestsToRefinedInput`) : utilitaire pur d'assainissement anti-secrets et de transformation en `refined_input`, sans appel réseau.
- `src/lib/server/edp/nautobotPlannedExtract.ts` + `nautobot_planned_extract.graphql` : lecture seule GraphQL depuis Nautobot, avec requête paramétrée (`$site_slug: [String]`, aucun site codé en dur).
