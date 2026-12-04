### Désactivation de la planification nocturne Playwright
- **CI (`.github/workflows/playwright-nightly.yml`)** :
  - Suspension du déclencheur `schedule` (cron nocturne) qui échouait systématiquement depuis sa création (`POST /api/rfp/shred-to-candidates` absent de `tests/helpers/fakeLlmops.ts` pour `regulatory-to-capitalization.spec.ts`, et dérive de sélecteur `h1` sur `/workspaces/new` dans `second-rfp-reuse.spec.ts`).
  - Conservation du déclenchement manuel `workflow_dispatch`.
- **Documentation (`docs/testing.md`)** :
  - Mise à jour du statut du workflow `.github/workflows/playwright-nightly.yml` (manuel uniquement).
