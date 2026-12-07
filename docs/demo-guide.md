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
- **Action dans Archinex — Phase 2 (`Délibération`) → onglet `Délibération & Cadrage`** *(un « énoncé » est une affirmation technique tracée avec son statut de certitude et ses dépendances)* :
  - **Parcours visuel recommandé (1 clic, effet cascade immédiat)** : dans le bloc **« Chaîne d'impact des décisions (3 énoncé(s)) »** affiché en haut du fil du sujet `§14`, cliquer sur **`tun-ipsec-esp-lot3-secgw1`** (`active`), puis dans la fenêtre **Justification & Antécédents** cliquer sur **`Contester et Rétracter l'Énoncé`**.
  - **Alternative dans le fil de discussion** : cliquer sur **`Objecter (@challenger)`** sur la carte *Conformité du profil crypto tun-ipsec-esp-lot3-secgw1* pour ouvrir une objection ciblée.

### Acte 3 — Rétropropagation des Impacts : Rayon d'Explosion Isolé (2–3 min)
*Objectif : prouver qu'Archinex calcule immédiatement les dépendances impactées et préserve ce qui reste valide.*

1. **Archinex — Phase 2 (`Délibération`) → bloc « Chaîne d'impact des décisions »** :
   - Observer immédiatement la **rétropropagation en cascade** sur le sujet `§14` : `tun-ipsec-esp-lot3-secgw1` passe en **`retracted`** (barré en rouge) et les énoncés dépendants (`secgw-lot1-01` puis `sla-lot3-hosting-s6a`) basculent en **`contested`** (alerte ambre).
   - Cliquer sur **`Voir le graphe`** dans ce bloc pour afficher le **Graphe des Dépendances entre Décisions** : toute la chaîne issue de la décision réfutée (`tun-ipsec-esp-lot3-secgw1` → `secgw-lot1-01` → `sla-lot3-hosting-s6a`) apparaît **en rouge**, tandis que les sujets sains restent verts.
   - Juste en dessous, le bandeau **`⚡ Propagation détectée`** liste **tous les sujets connexes à retravailler** (notamment *Gouvernance eSIM SM-DP+, HSM FIPS 140-3 L3 & 4-Yeux* et *Démarcation Inter-Lots sur Réseaux MNO Tiers*) avec leurs niveaux rétrogradés et des boutons cliquables pour y accéder directement, tandis que les sujets indépendants (*Datacentres*, *GNSS*) restent intacts.
2. **Archinex — Phase 5 (`Consolidation & Récap` → `Dépendances & Cascade`) & Phase 6 (`Build & Réconciliation` → [`Phase5DriftView`](../src/lib/components/deliberation/Phase5DriftView.svelte))** :
   - Montrer la vue globale **Graphe des Dépendances entre Décisions** (avec la chaîne réfutée en rouge sur l'ensemble du programme) ainsi que l'écart ciblé entre l'intention révisée et l'état précédemment scellé/hydraté.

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

## 4. Pitch Exécutif : Démontrer Tout Archinex (7–10 min)

### 1. L'accroche (45 s) — Pourquoi Archinex ≠ « demander un HLD à une IA »
> *« Demander directement à une IA générative de rédiger un HLD fonctionne pour un brouillon de dix pages, puis devient un piège dès le premier changement : le LLM produit du texte plausible sans mémoire causale. Le jour où une politique crypto change, vous devez lui demander de réécrire le document — avec le risque qu'il hallucine un paramètre, oublie d'impacter le chapitre HSM ou SLA, ou désynchronise le Word de votre réseau réel.*
>
> *Dans Archinex, **l'IA n'écrit jamais la vérité du programme**. Elle assiste l'architecte en Phase 1 et 2 pour structurer les options et challenger les risques, mais la vérité vit dans un **graphe de décisions et de dépendances tracées**. À partir de là, tout ce qui suit — le HLD, les diagrammes, la configuration Nautobot et les règles de flux — est **compilé de manière 100 % déterministe, sans aucune réécriture probabiliste**. »*

### 2. La chirurgie d'architecture sans régression (1 min)
> *« Comment modifier une décision sensible à trois semaines de la mise en production sans craindre d'effet domino caché ? Grâce au **graphe des dépendances entre décisions** : chaque affirmation technique est reliée à ce dont elle dépend et à ce qui dépend d'elle. Quand nous contestons une hypothèse — ici le profil crypto d'un tunnel S6a — Archinex calcule exactement le **rayon d'explosion** : il rétrograde uniquement les sujets dépendants (ici §14, HSM/PKI et Démarcation Lot 3) et laisse intacts tous les autres chapitres sains du cœur 5G. On répare chirurgicalement ce qui est touché, puis on recompile. »*

### 3. Le méta-modèle issu du Refinement : le pont entre le papier et la SSoT (1 min)
> *« La Phase 4 — le **Refinement ontologique** — est ce qui distingue Archinex d'un outil purement documentaire. Plutôt que de s'arrêter à de la prose, Archinex projette chaque décision arbitrée sur l'ontologie du Knowledge Hub pour produire un **méta-modèle exécutable (EDP + Graphe de Réconciliation)** : équipements, zones de sécurité, VRFs OOB, VLANs, tunnels IPsec et flux applicatifs.*
>
> *Ce méta-modèle est **prouvé mathématiquement par l'Oracle OPA/Rego** et **scellé par empreinte SHA-256 (`architecture.lock`)**. C'est ce même modèle unique qui génère les schémas du HLD, pilote **Nautobot 3.x** (le réalisé réseau) et **IP Flow Manager** (les politiques de flux), et permet en Phase 5 de détecter en continu toute dérive entre l'intention et le terrain. »*

### 4. Visite guidée des 5 Phases d'Archinex (3 min)
| Phase | Ce qu'on montre à l'écran | Message clé pour l'auditoire |
| :--- | :--- | :--- |
| **Phase 1 · Appropriation** | Référentiels réglementaires (ANSSI, NIS2, 3GPP) et corpus RFP connectés au **Knowledge Hub (`LLMOps`)**. | Chaque contrainte métier ou réglementaire devient une exigence traçable, jamais un PDF oublié. |
| **Phase 2 · Délibération** | Tableau de maturité, **Délibération & Cadrage** (arguments, objections `@challenger`, **Chaîne d'impact des décisions**), **Matrice & Arbitrage**, **Couverture**. | L'IA propose et challenge, l'humain tranche. Chaque option est scorée et reliée aux énoncés qui la fondent. |
| **Phase 3 · Rendu HLD** | Vue fragment HLD + export **Document Engine (PDF/DOCX)** avec schémas Mermaid natifs et vues éditoriales `diagram-design` (`TraceableBlockTree`, `DecisionRadar`, `RequirementTraceability`). | **Zéro dérive documentaire** : le HLD est compilé de façon déterministe depuis le modèle, jamais retouché à la main dans Word. |
| **Phase 4 · Raffinement & Exécution** | Méta-modèle multi-axes (EDP), validation par **Oracle OPA/Rego**, scellement `architecture.lock` (SHA-256) et synchronisation idempotente vers **Nautobot 3.x** & **IPFM**. | Le méta-modèle transforme la décision d'architecture en contrat technique vérifié avant même le déploiement. |
| **Phase 5 · Consolidation & Dérive** | Réconciliation continue contre Nautobot (`Phase5DriftView`) : détection d'écarts, dérogations bornées dans le temps ou amendement ciblé. | La boucle est fermée : si le terrain dérive ou si la règle évolue, Archinex le détecte et réaligne l'EDP et le HLD. |

### 5. Le « moment waouh » en direct (3 min — Actes 2 à 4)
1. **Choc ciblé** : sur `§14`, ouvrir **`tun-ipsec-esp-lot3-secgw1`** dans *Chaîne d'impact des décisions* → cliquer sur **`Contester et Rétracter l'Énoncé`**.
2. **Chirurgie d'impact** : montrer le bandeau **`⚡ Propagation détectée`** qui isole uniquement `§14` et les 2 sujets connexes à retravailler (*HSM/PKI* et *Démarcation Lot 3*) sans invalider le reste du cœur 5G.
3. **Ré-alignement bout-en-bout** : retenir en 1 clic l'option durcie **`DH-21-ECP521`** dans *Matrice & Arbitrage* → ré-exporter le **HLD PDF** compilé de façon déterministe → relancer le Refinement (méta-modèle + OPA vert) → vérifier la mise à jour idempotente dans **Nautobot** et **IPFM**.

### 6. Phrase de conclusion (30 s)
> *« Une IA seule vous génère un document jetable ; Archinex vous donne un **système de vérité architectural** : gouverné par l'humain, prouvé par le méta-modèle et OPA, compilé sans dérive dans le HLD et réconcilié en continu avec votre infrastructure réelle. »*
