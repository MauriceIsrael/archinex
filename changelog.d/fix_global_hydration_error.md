### Correctif de l'erreur lors de l'hydratation globale projet
- **Hydratation globale (`src/lib/server/edp/projectWideHydration.ts`, `src/routes/api/projects/[projectId]/edp/hydrate-project/+server.ts`)** :
  - Suppression de l'inclusion Prisma invalide `edpSnapshots` sur `Subject` (remplacée par une requête sur `ExecutableDecisionPackage`), alignement des champs sur le schéma Prisma (`maturityLevel`, `problemStatement`, `options` + `decision.rationale` / `complianceRationale`), et correction de l'appel à `evaluateMultiAxisOracle` (passage direct de `catalog` en 3e argument).
  - Ajout d'un bloc `try/catch` sur `POST /api/projects/[projectId]/edp/hydrate-project` retournant le message d'erreur explicite en JSON `{ success: false, error }`.
- **Tests** :
  - Ajout du test d'intégration `tests/integration/project-wide-hydration.test.ts` couvrant `hydrateAndVerifyProject` sur base SQLite/Prisma réelle.
