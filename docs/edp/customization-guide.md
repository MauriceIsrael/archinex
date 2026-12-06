# Guide de Personnalisation Archinex (Nomenclature, Matériel & Procédures Infra)

Ce guide explique comment adapter Archinex aux conventions d'un partenaire ou d'une équipe Infrastructure (règles de nommage, modèles matériels, datacenters, adressage IPAM et gouvernance SSoT) sans modifier le cœur applicatif ni risquer d'écraser l'existant.

---

## 1. Aligner la nomenclature projet

### 1.1 Normalisation des noms de ressources
Les identifiants techniques générés par Archinex (noms d'hôtes, clusters, segments de ressources) passent par [`buildResourceName`](../../src/lib/domain/edp/resourceNaming.ts) et [`sanitizeResourceSegment`](../../src/lib/domain/edp/resourceNaming.ts) :
- Normalisation Unicode (NFD, suppression des accents), minuscules, remplacement des caractères spéciaux par `-`, suppression des doubles tirets et troncature sécurisée.

### 1.2 Isolation et préfixage dans Nautobot (`projectScope`)
Lors de la synchronisation vers Nautobot ([`nautobotClient.ts`](../../src/lib/server/edp/nautobotClient.ts)), chaque projet peut utiliser un `projectScope` :
- **`scopedNautobotName(name, scope, maxLen)`** préfixe les objets créés par `<scope>--<nom>` tout en respectant les limites Nautobot (64 caractères pour `dcim.device`, 100 caractères pour `dcim.location`, `dcim.rack`, `ipam.vrf`, `circuits.circuit`, `vpn.vpntunnel`).
- **Tag projet automatique** : `archinex-project:<scope>` ([`projectTagName`](../../src/lib/server/edp/nautobotClient.ts)).
- **Traçabilité sans polluer le nommage** : les références d'architecture (`archinex_project`, `archinex_decision_id`, `archinex_clause_refs`) sont stockées dans les **`custom_fields`** Nautobot, jamais dans les noms d'équipements ou d'interfaces (voir [`nautobot-trace-markers.md`](./nautobot-trace-markers.md)).

### 1.3 Conventions de nommage d'équipements & topologies
Les gabarits par défaut générés par [`plannedDcimIpamBuilder.ts`](../../src/lib/server/edp/plannedDcimIpamBuilder.ts) suivent une convention lisible :
- Racks : `rack-<dc>-01`
- Switches Fabric & OOB : `spine-<dc>-01`, `leaf-<dc>-01`, `leaf-<dc>-02`, `oob-sw-<dc>-01`
- Sécurité & transverses : `fw-<dc>-01`, `hsm-<dc>`, `bastion-<dc>`, `storage-<dc>`

Pour adapter ces préfixes à la nomenclature exacte d'un partenaire (`PAR1-LEAF-01`, etc.), il suffit de :
1. Déclarer les noms cibles dans le catalogue projet ou les surcharges d'hydratation (`LldHydrationOverrides`) pour les équipements nommés ;
2. Ou mapper le gabarit de préfixe dans un adaptateur de nommage dédié au projet avant l'envoi vers Nautobot.

---

## 2. Personnaliser le matériel et le catalogue projet

### 2.1 Catalogue de composants par projet (`ComponentCatalogEditor`)
Depuis la **Phase 5 (`Phase5ConsolidationHub`)** ou l'API `/api/projects/[projectId]/catalog`, l'équipe projet peut personnaliser les composants sans toucher au code source :
- **UI** : [`ComponentCatalogEditor.svelte`](../../src/lib/components/edp/ComponentCatalogEditor.svelte) permet d'ajouter, éditer ou surcharger les composants du catalogue projet par environnement (`prod`, `preprod`, `lab`).
- **API** : `GET / POST / PATCH /api/projects/[projectId]/catalog` gère le catalogue spécifique du projet (`includeReferenceCatalog` permet d'hériter ou non du catalogue de référence).

### 2.2 Modèles matériels (`Manufacturer` & `DeviceType`)
- **Serveurs Bare-Metal (`nautobot_planned_devices`)** : [`nautobotSync.ts`](../../src/lib/server/edp/nautobotSync.ts) mappe nativement `PowerEdge R750` (Dell) et `ProLiant DL380` (HPE) via `dev.device_type` et crée idempotemment le fabricant et le modèle dans Nautobot.
- **Équipements réseau & sécurité (`planned_network_devices`)** : [`plannedDcimIpamBuilder.ts`](../../src/lib/server/edp/plannedDcimIpamBuilder.ts) fournit des modèles par défaut génériques (`Arista DCS-7060CX-32S` / `DCS-7050SX3-48YC8` / `DCS-7010T-48`, `Fortinet FortiGate-1800F`, `Thales Luna-Network-HSM-7`, `Dell PowerEdge R650` / `PowerScale-F600`) lorsque le catalogue actif ne précise pas de référence matérielle. Ils peuvent être surchargés au niveau des entrées `planned_network_devices` avant synchronisation.

---

## 3. Adapter les Datacenters, l'IPAM et la granularité de planification

### 3.1 Datacenters & Twin (`prodOverlay.spec.datacenters`)
- La liste des datacenters cibles (`dc1`, `dc2`, `dc3`...) pilote automatiquement :
  - les `dcim.location` (`Site`) et `dcim.rack` (42U, feeds 2N) dans Nautobot ([`nautobotSync.ts`](../../src/lib/server/edp/nautobotSync.ts)) ;
  - la hiérarchie `sites[]` (`site` → `datacenter` → `rack`) dans IP Flow Manager ([`ipfmSync.ts`](../../src/lib/server/edp/ipfmSync.ts)).
- Si l'instance Nautobot du partenaire contient déjà ses propres `Locations`, Archinex peut s'y rattacher sans en créer de nouvelles tant que les noms correspondent.

### 3.2 Modes `capacity_sizing` vs `lld_allocated`
Pour respecter les procédures des équipes Infra qui attribuent les IPs/MACs/VLANs uniquement lors du LLD détaillé :
- **`capacity_sizing` (`Planned-Capacity`)** : Archinex crée les Locations, Racks, Équipements, Câbles et blocs IPAM en `Planned`, mais **diffère toute allocation nominale d'IP/MAC** (`deferredIpAllocationsCount`).
- **`lld_allocated` (`Planned-Allocated`)** : Archinex pousse également les IPs d'interfaces, loopbacks et préfixes détaillés.

---

## 4. Protéger l'existant et respecter les procédures du partenaire

1. **Aucune écriture sur les objets non marqués (`#376`)** : via `isSkippedUnmarked` ([`nautobotClient.ts`](../../src/lib/server/edp/nautobotClient.ts)) et le contrat [`field-ownership.md`](./field-ownership.md), tout objet déjà présent dans Nautobot sans tag Archinex est **strictement préservé** (aucune interface, IP ou modification de champ n'y est appliquée).
2. **Statut `Planned` uniquement** : Archinex ne touche jamais aux équipements `Active` et n'exécute aucune action sur le réseau de production. La promotion `Planned` → `Staged` → `Active` reste **100 % sous le contrôle de la CI/CD et des Change Requests du partenaire**.
3. **Zéro secret stocké** : ni Archinex ni Nautobot ne stockent de mots de passe BMC, clés privées ou PSK ; seules des références (`credentialsName`, profils crypto) sont manipulées.

---

## 5. Checklist d'atelier d'onboarding Infra (1 h)

Avant de lancer la première hydratation Phase 4 avec un partenaire Infra :
- [ ] Valider le `projectScope` et le tag projet dans Nautobot (idéalement sur une instance de préprod pour le premier run).
- [ ] Renseigner les `Locations` (noms exacts des datacenters) et le `LocationType` (`Site`).
- [ ] Vérifier le catalogue matériel cible dans `ComponentCatalogEditor` (serveurs, switches Leaf/Spine, firewalls, HSM/bastion).
- [ ] Choisir le mode de granularité (`capacity_sizing` si le partenaire alloue les IPs lui-même, ou `lld_allocated`).
- [ ] Aligner le plan IPAM / ASNs (`planned_ipam_plan`) avec les plages libres de son IPAM.
- [ ] Confirmer que la CI/CD partenaire consomme Nautobot en statut `Planned`/`Staged` et promeut en `Active` après validation LLDP/Redfish/pyATS.
