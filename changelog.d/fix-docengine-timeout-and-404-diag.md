### Délai de compilation Document Engine étendu et diagnostic de conflit de port
- **Passerelle Document Engine (`src/lib/server/projects/documentEngineBridge.ts`)** :
  - Utilisation directe de `node:http` / `node:https` avec un plafond d'en-têtes de 256 Ko et un timeout configurable via `DOCUMENT_ENGINE_TIMEOUT_MS` (15 min par défaut) pour éviter le `headersTimeout` fixe de 300 s d'`undici` sur les dossiers volumineux.
  - Message de diagnostic explicite en cas de réponse `404` signalant un éventuel conflit de port (ex. Forgejo sur `127.0.0.1:3001`) et invitant à vérifier `DOCUMENT_ENGINE_URL`.
- **Tests (`tests/contract/document-engine-bridge.test.ts`)** :
  - Vérification de `DOCUMENT_ENGINE_TIMEOUT_MS` et du diagnostic `404`.
