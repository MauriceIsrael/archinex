### Résilience Document Engine face aux en-têtes HTTP volumineux (`UND_ERR_HEADERS_OVERFLOW`)
- **Passerelle Document Engine (`src/lib/server/projects/documentEngineBridge.ts`)** :
  - Détection explicite des erreurs de débordement d'en-têtes HTTP (`UND_ERR_HEADERS_OVERFLOW` / `HPE_HEADER_OVERFLOW` / `HeadersOverflowError`) lors de l'appel `fetch()` vers `/compile/*`, avec repli automatique sur `node:http` / `node:https` configuré avec un plafond `maxHeaderSize` de 256 Ko au lieu de masquer l'erreur sous `DocumentEngineUnavailableError`.
- **Tests (`tests/contract/document-engine-bridge.test.ts`)** :
  - Ajout d'un test de contrat simulant un débordement `UND_ERR_HEADERS_OVERFLOW` avec un en-tête `X-Render-Warnings` > 16 Ko et vérifiant la réussite du repli `node:http`.
