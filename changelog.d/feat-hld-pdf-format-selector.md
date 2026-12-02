### Export HLD Document Engine en PDF par défaut avec sélecteur de format
- **Interface HLD (`src/lib/components/deliberation/HldFragmentView.svelte`)** :
  - Ajout d'un sélecteur de format (`PDF (.pdf)` par défaut, `Word (.docx)`, `Markdown (.md)`) pour la compilation via Document Engine.
- **API & Passerelle (`src/routes/api/projects/[projectId]/hld-document-engine/+server.ts`, `src/lib/server/projects/documentEngineBridge.ts`)** :
  - Passage du format par défaut à `pdf` lorsque le paramètre `format` n'est pas spécifié.
- **Tests (`tests/contract/document-engine-bridge.test.ts`)** :
  - Vérification du format `pdf` par défaut et de la présence du sélecteur `PDF / DOCX / Markdown`.
