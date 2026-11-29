### Montée de version Nautobot 2.2 → 3.2 & parité `IP-flow-mngt` (#454)
- **Stack Docker & Seed (`deploy/integrator-tools/compose.yml`, `seed-nautobot.py`, `tools.sh`)** :
  - Mise à niveau de `nautobot` et `nautobot-worker` vers `ghcr.io/nautobot/nautobot:3.2-py3.12` (migration PostgreSQL directe depuis `2.2.9` validée, `LocationType.content_types` et `Status["Planned"].content_types` configurés idempotemment, garde sur `Namespace`).
- **Adaptateur EDP Nautobot 3.x (`src/lib/server/edp/nautobotSync.ts`, `reconciliationJob.ts`, `nautobotPlannedExtract.ts`, `nautobot_planned_extract.graphql`)** :
  - Migration du module VPN vers l'application native `nautobot.vpn` 3.x (`vpn-phase-1-policies`, `vpn-phase-2-policies`, `vpn-profiles` + assignments Phase 1/2, `vpn-tunnels`) avec normalisation des chaînes VPN compactes et composées (`normalizeVpnEncryptionChoices`, `normalizeVpnDhGroupChoices`).
  - Ajout de `&depth=1` sur `getOrCreateByQuery`, `pullLiveInventoryFromNautobot` et `reconciliationJob.ts` pour résoudre les relations imbriquées (`{id, object_type, url}` à `depth=0`) sans faux positifs `ORPHAN_NO_TENANT` ni perte de statut/modèle, et comparaison `r750`/`dl380` à frontières de jeton.
  - Repli idempotent de création de `vlan-groups` projet (`vg-<scope>`) sans `location` lorsque `LocationType` rejette `ipam.vlangroup` en HTTP 400.
  - Correction de `ensureTraceCustomFields` (`/api/extras/custom-fields/?limit=200` compatible `STRICT_FILTERING = True`) et de la requête GraphQL (`status: ["Planned"]`, `vrfs { name }`, version `'3.2.0'`).
- **Tests & Documentation** :
  - Mise à jour des tests de contrat/intégration Nautobot 3.x (isolation VLAN group sans `location`, normalisation VPN, frontières `r750`/`dl380`), ajout des assertions de parité `IP-flow-mngt` (`POST /netbox/sync`) et mise à jour de `deploy/integrator-tools/README.md` et `docs/`.
