# Guide de Démonstration : Demolulu · Lot 3 (Raccordement Opérateur Tiers)

Ce guide présente la démarche et le scénario complet pour animer une démonstration d'**Archinex** couplé à **LLMOps (Le Hub)**, **Nautobot 3.x**, **Document Engine** et **IP Flow Manager (IPFM)** auprès d'un collège d'architectes d'entreprise et d'architectes de solutions critiques.

Il s'appuie sur le cas **Demolulu · Lot 3 ↔ Lot 1** (raccordement d'un opérateur tiers MNO au cœur de réseau 5G PPDR, sujet `§14`), pré-chargé et pré-hydraté automatiquement via une stack Docker dédiée, sans nécessiter de clé API externe pour la session.

---

## 1. Préparation & Pré-chargement de l'Environnement (Stack Docker)

L'environnement complet de démonstration est défini dans [`deploy/demo-lot3/compose.yml`](../deploy/demo-lot3/compose.yml) (voir aussi [`deploy/demo-lot3/README.md`](../deploy/demo-lot3/README.md)). Il démarre et pré-hydrate l'ensemble de la chaîne en une commande :

```bash
cd deploy/demo-lot3
cp .env.example .env
# Ajuster DOCUMENT_ENGINE_DIR et IPFM_DIR dans .env si nécessaire
docker compose up -d --build
```

Suivre l'avancement de l'initialisation Turbo avant de débuter la démo :

```bash
docker compose logs -f archinex-turbo-init
```

Pour réinitialiser l'environnement à l'état initial avant une nouvelle session :

```bash
docker compose down -v && docker compose up -d --build --remove-orphans
```

### Services démarrés par la stack `archinex-demo-lot3` :
| Service | URL locale | Rôle dans la démonstration |
| :--- | :--- | :--- |
| **Archinex** | `http://localhost:15173` | Cockpit de délibération, graphe d'impact, HLD et réconciliation |
| **IP Flow Manager (UI)** | `http://localhost:15174` | Visualisation des zones de sécurité, politiques et matrice de flux |
| **IP Flow Manager (API)** | `http://localhost:8001` | Backend FastAPI (`IPFLOW_DEMO_MODE=1`), import ARM 1.6 & synchro Nautobot |
| **Nautobot 3.x** | `http://localhost:18080` | SSoT réseau (`admin` / `adminpassword`), pré-peuplé par `seed-nautobot.py` |
| **LLMOps (Le Hub)** | `http://localhost:18000` | Base de connaissances réglementaire & catalogue d'ontologie |
| **Document Engine** | `http://localhost:13001` | Compilation des dossiers HLD (DOCX / PDF / Markdown) |

### Ce qui est pré-chargé automatiquement par `archinex-turbo-init` :
Le conteneur d'initialisation exécute `prisma db push`, [`scripts/seed-demo.ts`](../scripts/seed-demo.ts) puis `npx tsx scripts/turbo-agent.ts --project-id lulu-avec-options-et-criteres-proposes` :
1. **Projet `lulu-avec-options-et-criteres-proposes` (*Lulu §14 Démo*)** :
   - Sujet `§14` (*Hébergement Lots 2/3, RAN tiers et cellules mobiles : sécurité contre souplesse*) mûri à l'état `L3_decided` / `arbitrated`.
   - Option retenue : *« Obligation de chiffrement IPsec ESP et médiation DEA pour les flux S6a Lot 3 ↔ Lot 1 »*.
2. **Nautobot hydraté** :
   - Tenant pivot `org-lot3-mno` (Opérateur Tiers Lot 3, démarcation `MMR-Meet-Me-Room-Lot1`).
   - Équipements : `ext-mme-lot3-01` (`ZONE-PARTNER-LOT3-UNTRUSTED`) → `secgw-lot1-01` (`ZONE-DMZ-INTERCO-LOT1`) → `dea-lot1-01` (`ZONE-MEDIATION-SIGNALING-LOT1`) → `hss-lot1-01` (`ZONE-CORE-HSS-RESTRICTED`).
   - Circuit & IPAM : `link-ip-lot3-secgw1` (VLAN `1403`, préfixe `100.64.14.0/30`).
   - Objets VPN natifs : `ike-prop-tun-ipsec-esp-lot3-secgw1`, `ipsec-prop-tun-ipsec-esp-lot3-secgw1`, `vpn-prof-tun-ipsec-esp-lot3-secgw1` (`AES-256-GCM` / `DH-20-ECP384`).
3. **IP Flow Manager alimenté** :
   - Enveloppe ARM 1.6 importée (`POST /catalog/import-manifest`) et instantané Nautobot synchronisé (`POST /netbox/sync`).
   - Vérifier que la pastille `IPFM` dans la barre supérieure d'Archinex ([`IPFMStatusBadge.svelte`](../src/lib/components/IPFMStatusBadge.svelte)) est au **vert**.

---

## 2. Trame Principale : « Demolulu · Lot 3 » — Modification Chirurgicale, Rétropropagation & Réconciliation SSoT

Ce scénario démontre la capacité à traiter une **modification chirurgicale** sur le raccordement d'un opérateur tiers tout en maîtrisant la **rétropropagation des impacts**, la **décision rapide** et le maintien de la cohérence de bout en bout.

### Acte 1 — État Nominal : Complétude du HLD & Alignement Bout-en-Bout (3 min)
*Objectif : prouver que l'architecture initiale du raccordement Lot 3 est complète, cohérente et alignée entre le document HLD, la SSoT Nautobot et la matrice de flux IPFM.*

1. **Archinex — Phase 3 (`rendu`, vue [`HldFragmentView`](../src/lib/components/deliberation/HldFragmentView.svelte))** :
   - Afficher le **fragment HLD complet** du sujet `§14` : chaîne de médiation `ext-mme-lot3-01` → `secgw-lot1-01` → `dea-lot1-01` → `hss-lot1-01`, paramètres cryptographiques du tunnel `tun-ipsec-esp-lot3-secgw1` (`IPsec-ESP-IKEv2` / `AES-256-GCM` / `DH-20-ECP384`), sonde NOC (`probe-noc-s6a-lot3`, `REQ-Lot1-1274`) et contrat SLA (`sla-lot3-hosting-s6a`, `REQ-Lot1-1343`).
   - Cliquer sur **Exporter HLD (PDF)** pour montrer le livrable compilé par Document Engine avec les diagrammes Mermaid natifs (architecture cible et séquence) et les vues éditoriales `diagram-design` (`TraceableBlockTree`, `DecisionHeatmap`, `DecisionRadar`, `RequirementTraceability`, `CoverageUnitGrid`, `DeploymentSequenceSvg`), sans aucune boîte tronquée.
   - Basculer brièvement sur la vue **Couverture** (`coverage` en Phase 2) pour montrer la traçabilité complète des exigences Lot 1/Lot 3 vers les objets cibles.
2. **Nautobot (`http://localhost:18080`)** :
   - Montrer le tenant `org-lot3-mno`, le circuit `link-ip-lot3-secgw1` (`100.64.14.0/30`, VLAN `1403`), les équipements avec leurs tags `zone-*` et les propositions IKE/IPsec du tunnel `tun-ipsec-esp-lot3-secgw1`.
3. **IP Flow Manager (`http://localhost:15174`) — Vues visuelles & matrice de flux** :
   - Ouvrir les écrans les plus visuels d'IPFM alimentés par l'enveloppe ARM 1.6 ([`ipfmSync.ts`](../src/lib/server/edp/ipfmSync.ts)) :
     - **Cartographie / Graphe de flux & Zones de sécurité** : visualiser les 4 zones (`ZONE-PARTNER-LOT3-UNTRUSTED` → `ZONE-DMZ-INTERCO-LOT1` → `ZONE-MEDIATION-SIGNALING-LOT1` → `ZONE-CORE-HSS-RESTRICTED`) et le chemin obligatoire sans contournement (`direct_bypass_allowed: false`).
     - **Matrice des flux & Politiques de zone (`flows` / `zonePolicies`)** : montrer le flux `flow-s6a-lot3-to-hss1` (`Diameter-S6a-SCTP-3868`) protégé par `tun-ipsec-esp-lot3-secgw1` et l'alignement avec l'instantané Nautobot (`/netbox/sync`).

### Acte 2 — La Modification Chirurgicale : Nouvelle Politique de Sécurité Crypto (2 min)
*Objectif : introduire un changement réaliste, ciblé et non-trivial sur le raccordement Lot 3 sans remettre en cause le reste du cœur 5G.*

- **Prétexte métier** : Une nouvelle directive de sécurité (durcissement ANSSI / PPDR sur les interconnexions opérateurs tiers Lot 3) impose de **renforcer ou faire évoluer la suite cryptographique** du tunnel d'interconnexion `tun-ipsec-esp-lot3-secgw1` (par exemple : durcissement du groupe PFS **`DH-20-ECP384` → `DH-21-ECP521`** et/ou bascule de profil de chiffrement).
  > **Note technique pour le démonstrateur** :
  > - [`nautobotClient.ts`](../src/lib/server/edp/nautobotClient.ts) normalise nativement les chiffrements `AES-128-CBC`, `AES-128-GCM`, `AES-192-CBC`, `AES-192-GCM`, `AES-256-CBC`, `AES-256-GCM`, `DES`, `3DES` et les groupes DH `1..34` (`20` = ECP384, `21` = ECP521).
  > - [`multi_axis_refinement.rego`](../edp/policies/multi_axis_refinement.rego) vérifie que `tun.cipher_suite` correspond à l'ontologie (`AES-256-GCM`). Changer uniquement le groupe PFS (`DH-20` → `DH-21`) garde OPA vert après ré-arbitrage tout en produisant un diff explicite dans Nautobot ; changer `cipher_suite` sans mettre à jour l'ontologie permet en plus de montrer le blocage déterministe OPA avant réconciliation.
- **Action dans Archinex — Phase 2 (`Délibération`) → onglet `Délibération & Cadrage`** *(un « énoncé épistémique » est une affirmation technique tracée avec son statut de certitude et ses dépendances causales)* :
  - **Parcours visuel recommandé (1 clic, effet cascade immédiat)** : dans le bloc **« Chaîne causale épistémique (3 énoncé(s)) »** affiché en haut du fil du sujet `§14`, cliquer sur **`tun-ipsec-esp-lot3-secgw1`** (`active`), puis dans la fenêtre **Justification & Antécédents** cliquer sur **`Contester et Rétracter l'Énoncé`**.
  - **Alternative dans le fil de discussion** : cliquer sur **`Objecter (@challenger)`** sur la carte *Conformité du profil crypto tun-ipsec-esp-lot3-secgw1* pour ouvrir une objection ciblée.

### Acte 3 — Rétropropagation des Impacts : Rayon d'Explosion Isolé (2–3 min)
*Objectif : prouver qu'Archinex calcule immédiatement les dépendances impactées et préserve ce qui reste valide.*

1. **Archinex — Phase 2 (`Délibération`) → bloc « Chaîne causale épistémique »** :
   - Observer immédiatement la **rétropropagation en cascade** sur le sujet `§14` : `tun-ipsec-esp-lot3-secgw1` passe en **`retracted`** (barré en rouge) et les énoncés dépendants (`secgw-lot1-01` puis `sla-lot3-hosting-s6a`) basculent en **`contested`** (alerte ambre).
   - Juste en dessous, le bandeau **`⚡ Propagation détectée`** liste **tous les sujets connexes à retravailler** (notamment *Gouvernance eSIM SM-DP+, HSM FIPS 140-3 L3 & 4-Yeux* et *Démarcation Inter-Lots sur Réseaux MNO Tiers*) avec leurs niveaux rétrogradés et des boutons cliquables pour y accéder directement, tandis que les sujets indépendants (*Datacentres*, *GNSS*) restent intacts.
2. **Archinex — Phase 2 (`Couverture`) / Phase 5 ([`Phase5DriftView`](../src/lib/components/deliberation/Phase5DriftView.svelte) & `Graphe d'Impact & Décisions`)** :
   - Montrer l'écart ciblé entre l'intention révisée et l'état précédemment scellé/hydraté.

### Acte 4 — Décision Rapide & Ré-alignement Bout-en-Bout (3 min)
*Objectif : trancher rapidement sur le seul périmètre impacté et propager la décision de façon déterministe vers le HLD, Nautobot et IPFM.*

1. **Décision rapide (Archinex — Phase 2 `Matrice & Arbitrage` ou `Délibération & Cadrage`)** :
   - Ouvrir l'onglet **`Matrice & Arbitrage`** sur `§14` et retenir en **1 clic** l'option pré-évaluée **`Durcissement PFS DH-21-ECP521 + AES-256-GCM & médiation DEA-Lot1 (ANSSI PPDR)`** (ou déclencher `POST .../cascade/propose` si souhaité).
2. **HLD mis à jour instantanément (Archinex — Phase 3 `rendu`)** :
   - Revenir sur `HldFragmentView` : la section *Interfaces, Protocoles & Matrice de Flux* et les diagrammes générés reflètent immédiatement la nouvelle suite cryptographique, sans aucune édition manuelle du document.
3. **Ré-hydratation SSoT & Vérification Terrain (Archinex Phase 4 → Nautobot → IPFM)** :
   - Lancer l'hydratation SSoT depuis la **Phase 4 (`refinement`)** ([`hydrationAndSynthesis.ts`](../src/lib/server/edp/actions/hydrationAndSynthesis.ts)).
   - **Nautobot (`http://localhost:18080`)** : vérifier la mise à jour idempotente des objets VPN (`ike-prop-tun-ipsec-esp-lot3-secgw1`, `ipsec-prop-tun-ipsec-esp-lot3-secgw1`) et de la description du circuit `link-ip-lot3-secgw1`.
   - **IP Flow Manager (`http://localhost:15174`)** : montrer la notification d'import ARM 1.6 (`created` / `updated` / `totalChanges`), la mise à jour de la cartographie et de la matrice de flux `flow-s6a-lot3-to-hss1` / `zonePolicies`, et le retour à la cohérence complète avec Nautobot (`/netbox/sync`).

---

## 3. Piliers d'Ingénierie Démontrés

1. **Zéro dérive documentaire** : le HLD et les diagrammes ([`artifactProjections.ts`](../src/lib/domain/artifactProjections.ts)) sont projetés de manière déterministe depuis les décisions scellées, puis compilés par **Document Engine**.
2. **Rétropropagation causale & chirurgie d'architecture** : la réfutation d'un énoncé cible uniquement ses dépendants sans invalider les décisions saines du programme.
3. **Point unique de réconciliation SSoT** : **Nautobot 3.x** porte le réalisé réseau et **IP Flow Manager** vérifie la matrice de flux et les politiques de zones à partir de l'enveloppe ARM 1.6.

---

## 4. Pitch Exécutif : Démontrer Tout Archinex (5–10 min)

### 1. L'accroche (30 s) — Le problème et la promesse
> *« Dans tout grand programme critique, l'architecture meurt par désynchronisation : les décisions vivent dans des comptes-rendus, l'architecture dans des fichiers Word/Visio figés, et le terrain dans des outils réseau (Nautobot, pare-feu, IPFM). Dès qu'une exigence de sécurité change, personne ne sait exactement ce qui est cassé ni quel document mettre à jour. Archinex remplace ce cycle manuel par un **atelier d'ingénierie de décision exécutable** : de la clause du RFP jusqu'à la SSoT réseau, tout est relié par un graphe causal et compilé sans dérive. »*

### 2. Parcours guidé des 5 Phases d'Archinex (3–4 min)
| Phase | Ce qu'on montre à l'écran | Message clé pour l'auditoire |
| :--- | :--- | :--- |
| **Phase 1 · Appropriation** | Référentiels réglementaires (ANSSI, NIS2, 3GPP) et corpus RFP connectés au **Knowledge Hub (`LLMOps`)**. | Chaque contrainte métier ou réglementaire devient une exigence traçable, jamais un PDF oublié. |
| **Phase 2 · Délibération** | Tableau de maturité, **Délibération & Cadrage** (arguments, objections `@challenger`, **Chaîne causale épistémique**), **Matrice & Arbitrage**, **Couverture**. | On ne vote pas une solution au hasard : chaque option est scorée, challengée et reliée aux énoncés qui la fondent. |
| **Phase 3 · Rendu HLD** | Vue fragment HLD + export **Document Engine (PDF/DOCX)** avec schémas Mermaid natifs et vues éditoriales `diagram-design` (`TraceableBlockTree`, `DecisionRadar`, `RequirementTraceability`). | **Zéro dérive documentaire** : le HLD n'est plus rédigé à la main, il est compilé à la demande depuis les décisions arbitrées. |
| **Phase 4 · Raffinement & Exécution** | Raffinement ontologique multi-axes, validation déterministe par **Oracle OPA/Rego**, scellement `architecture.lock` (SHA-256) et synchronisation vers **Nautobot 3.x** & **IPFM**. | Un contrat d'architecture opposable et vérifiable automatiquement avant même de toucher à la production. |
| **Phase 5 · Consolidation & Dérive** | Réconciliation continue contre Nautobot (`Phase5DriftView`) : détection d'écarts, dérogations bornées dans le temps ou amendement ciblé. | La boucle est fermée : si le terrain dérive ou si la règle évolue, Archinex le détecte et réaligne l'EDP et le HLD. |

### 3. Le « moment waouh » en direct (3 min — Actes 2 à 4)
1. **Choc ciblé** : sur `§14`, ouvrir **`tun-ipsec-esp-lot3-secgw1`** dans *Chaîne causale épistémique* → cliquer sur **`Contester et Rétracter l'Énoncé`**.
2. **Chirurgie d'impact** : montrer le bandeau **`⚡ Propagation détectée`** qui isole uniquement `§14` et les 2 sujets connexes à retravailler (*HSM/PKI* et *Démarcation Lot 3*) sans invalider le reste du cœur 5G.
3. **Ré-alignement bout-en-bout** : retenir en 1 clic l'option durcie **`DH-21-ECP521`** dans *Matrice & Arbitrage* → ré-exporter le **HLD PDF** mis à jour → ré-hydrater **Nautobot** et **IPFM** sans aucune édition manuelle.

### 4. Phrase de conclusion (30 s)
> *« Avec Archinex, un changement de politique crypto qui prenait trois semaines d'ateliers et de reprises Word se traite en trois minutes, avec preuve réglementaire OPA, traçabilité complète et synchronisation SSoT garantie. »*
