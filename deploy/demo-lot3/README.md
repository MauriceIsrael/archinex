# Stack Docker Compose — Démo « Demolulu · Lot 3 »

Cet environnement démarre en une commande l'ensemble de la chaîne de démonstration pré-initialisée par le **Mode Turbo** :

- **Archinex** (`http://localhost:15173`) : base SQLite pré-chargée (`seed-demo-rich.ts` avec 8 sujets Lulu + `turbo-agent.ts` sur `lulu-avec-options-et-criteres-proposes`).
- **Nautobot 3.x** (`http://localhost:18080`, `admin` / `adminpassword`) : pré-peuplé par `seed-nautobot.py` puis hydraté par `turbo-agent.ts` (`org-lot3-mno`, `link-ip-lot3-secgw1`, `tun-ipsec-esp-lot3-secgw1`, devices & tags `zone-*`).
- **IP Flow Manager** (`http://localhost:15174` · API `http://localhost:8001`) : lancé avec `IPFLOW_DEMO_MODE=1` et `IPFLOW_SKIP_DEMO_SEED=1`, alimenté par l'enveloppe ARM 1.6 puis enrichi par `seed-ipfm-ppdr.py` (réseaux, interfaces, liens, démarcation, profil crypto et 8 flux PPDR).
- **Document Engine** (`http://localhost:13001`) : prêt pour la compilation HLD.

> Un script [`open-demo-tabs.ps1`](./open-demo-tabs.ps1) ouvre directement Google Chrome sur les 3 onglets de la démo.

## Démarrage rapide

```bash
cd deploy/demo-lot3
cp .env.example .env
# Ajuster DOCUMENT_ENGINE_DIR et IPFM_DIR dans .env si nécessaire
docker compose up -d --build
```

Suivre l'avancement de l'initialisation Turbo :

```bash
docker compose logs -f archinex-turbo-init
```

## Réinitialisation à l'état initial (avant une nouvelle démo)

```bash
docker compose down -v
docker compose up -d
```
