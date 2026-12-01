# ADR-021 — Plan de Normalisation des Colonnes JSON Prioritaires dans Prisma

- **Statut** : Proposé (plan validé pour l'épique #373 / issue #387)
- **Date** : 2026-12-01
- **Périmètre** : Schéma Prisma (`prisma/schema.prisma`), modèles `Subject`, `Decision`, `Option`

## 1. Contexte

Le schéma Prisma SQLite d'Archinex stocke plusieurs relations et listes structurées sous forme de chaînes JSON sérialisées (`String @default("[]")`), héritées de la phase d'amorçage rapide :

- `Subject.dependsOn` (`String @default("[]")`) : identifiants de sujets prérequis ;
- `Subject.requirementRefs` (`String @default("[]")`) : références aux exigences RFP couvertes par le sujet ;
- `Decision.rejected` (`String @default("[]")`) : options écartées et motif de rejet (`[{ optionId, reason }]`) ;
- `Decision.kbCandidateIds`, `Option.kbRefs`, `Argument.kbRefs`, `Statement.requirementRefs`, `Subject.strategy`.

Dans l'issue #387, les métadonnées de décision (`complianceStatus`, `complianceRationale`, `portability`, `decisionMode`, `fastTrackRationale`) ont déjà été extraites hors de `Decision.acceptedViolations` vers des colonnes dédiées, avec migration réversible testée.

Ce document établit le plan incrémental de normalisation des **trois colonnes JSON les plus interrogées** (`dependsOn`, `requirementRefs`, `rejected`) vers des tables relationnelles typées avec clés étrangères et index.

## 2. Priorisation des colonnes cibles

| Priorité | Colonne actuelle | Table cible proposée | Clés / contraintes | Bénéfices immédiats |
| :--- | :--- | :--- | :--- | :--- |
| **P1** | `Subject.dependsOn` | `SubjectDependency` (`subject_dependencies`) | `(subjectId, dependsOnSubjectId)` PK composite, FK `ON DELETE CASCADE`, check `subjectId != dependsOnSubjectId` | Requêtes d'impact graphe SQL directes, détection de cycles garantie, intégrité référentielle lors de la suppression d'un sujet |
| **P2** | `Subject.requirementRefs` | `SubjectRequirementLink` (`subject_requirement_links`) | `(subjectId, requirementRef)` PK composite, index sur `(projectId, requirementRef)`, FK `subjectId -> subjects(id) ON DELETE CASCADE` | Couverture RFP (`matrix`), détection d'exigences orphelines et jointures directes sans `JSON.parse` en mémoire |
| **P3** | `Decision.rejected` | `DecisionRejectedOption` (`decision_rejected_options`) | `(decisionId, optionId)` PK composite, FK `decisionId -> decisions(id) ON DELETE CASCADE`, FK `optionId -> options(id) ON DELETE RESTRICT`, colonne `reason TEXT NOT NULL` | Empêche les références d'options supprimées ou inexistantes, traçabilité des motifs de rejet requêtable pour l'audit et le Hub |

## 3. Stratégie de migration incrémentale (Expand → Dual-Write → Backfill → Cutover → Contract)

Chaque table P1 → P2 → P3 suit le même protocole sans interruption de service ni perte de données :

1. **Expand** : ajout de la table relationnelle via migration Prisma additive (`CREATE TABLE` + index). Les colonnes JSON existantes restent intactes.
2. **Dual-Write** : les services d'écriture (`subjectsDb.ts`, `arbitrationDb.ts`, `rfpFactorizer.ts`, `optionsDb.ts`) écrivent simultanément dans la nouvelle table relationnelle et maintiennent la colonne JSON en miroir dans la même transaction Prisma (`prisma.$transaction`).
3. **Backfill réversible & idempotent** : exécution d'un script CLI dédié (`--up` / `--down` / `--dry-run`, sur le modèle de `scripts/migrate-decision-metadata.ts`) vérifié sur copie de `dev.db` :
   - ignore les identifiants orphelins en les consignant dans un rapport d'anomalies ;
   - vérifie la parité 1:1 entre la colonne JSON et les lignes relationnelles après exécution.
4. **Cutover en lecture** : bascule progressive des sélecteurs (`impactGraph`, `refinementCoverage`, `bundleExportService`, `hubDecisions`, `maturitySelector`) vers les relations Prisma (`include: { dependencies: true, requirementLinks: true }`).
5. **Contract** : après un cycle complet sans régression (parité confirmée en CI et sur bases de démo), suppression des colonnes JSON legacy dans une migration ultérieure.

## 4. Colonnes JSON laissées en JSON (hors périmètre immédiat)

Les colonnes suivantes restent sérialisées en JSON tant qu'elles ne font pas l'objet de requêtes relationnelles fréquentes :
- `Decision.complianceCheck` : instantané immuable d'audit (document hiérarchique lu en bloc) ;
- `Decision.acceptedViolations` : désormais strictement limité aux violations acceptées (`[{ typedId, justification }]`) ;
- `Decision.kbCandidateIds`, `Option.kbRefs`, `Argument.kbRefs` : listes de faible cardinalité sans jointure interne SQLite (références externes vers le Knowledge Hub).

## 5. Critères d'acceptation pour l'exécution des lots P1–P3

- Migration réversible (`--up` / `--down`) et idempotente testée en CI sur une copie de la base de démo (`dev.db`).
- Aucune régression sur `npm run verify` (7/7 portes) ni sur la parité d'export vers le Knowledge Hub.
- Mise à jour de `docs/architecture-contracts.md` et `docs/metrics.md` à chaque lot livré.
