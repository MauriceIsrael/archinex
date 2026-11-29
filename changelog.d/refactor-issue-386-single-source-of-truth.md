### Refactoring

- **Source de vérité unique relationnelle pour sujets, décisions et maturité (`#386`)** :
  - Suppression complète de la double vérité JSON (`overlayServerSubjects` et toute lecture/écriture `prisma.engagement` dans `src/`) au profit des tables relationnelles Prisma (`Project`, `ProjectMember`, `Subject`, `SubjectDraft`, `DialogueMessage`, `Statement`, `Decision`).
  - Centralisation du calcul de maturité dans `src/lib/server/projects/maturitySelector.ts` (adossé à `computeMaturity` et `buildUnifiedMaturitySnapshot`), câblé sur l'ensemble des services et routes `/api/projects/...` afin qu'aucune vue (`SubjectThreadHeader`, `MaturityStepper`, `ArbitrationPanel`, `DecisionSurveyCard`, `TelegraphicDraftView`, `MaturityBoardTable`, `SubjectConversationList`, `Phase3SubjectSelector`) ne puisse afficher de niveau divergent.
  - Alignement K16 : une décision enregistrée par un non-Lead sans affirmation reste au palier `L2_decomposed` (`awaitingReview: true`) jusqu'à validation par un pair habilité.
  - Mise à jour de `scripts/migrate-json-engagements.ts` (`scripts/migrate-engagement-ssot.ts`), `scripts/seed.ts` et `scripts/seed-demo.ts` (suppression de l'incohérence `L1_framed`/`L3_decided` dans la démo), avec suite d'intégration complète (`tests/integration/migrate-engagement-ssot.test.ts` et `tests/integration/maturity-ssot-transitions.test.ts`).
