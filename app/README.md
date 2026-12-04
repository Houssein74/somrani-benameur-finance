# Boussole, l'app (piste B)

Next.js 16 (App Router, TypeScript), SQLite en mode WAL par better-sqlite3, Drizzle pour le schéma et les migrations.
Aucune donnée de la famille dans ce dépôt : les vraies données vivent dans `/data` (volume Docker), jamais dans Git.

## Essayer sur le portable (Docker Desktop)

Depuis la racine du dépôt :

```sh
docker compose up --build            # vos données : http://localhost:3000
docker compose --profile demo up     # famille fictive : http://localhost:3001
```

- Pas de Tailscale ni de Home Assistant : l'identité est en **mode développement** (`BOUSSOLE_IDENTITE=dev`), chaque requête est faite au nom de `BOUSSOLE_DEV_USER` (défaut `houssein`).
- L'app n'est ouverte que sur `127.0.0.1` du portable.
- Les données restent dans le volume `boussole-donnees` (démo : `boussole-demo`). Tout effacer : `docker compose down -v`.
- Arrêter : `Ctrl+C`, ou `docker compose down` (garde les données).

## Sans Docker (développement)

```sh
cd app
npm ci
npm test          # règles comptables, journal et annulation, identité, formats
npm run dev       # http://localhost:3000, base dans app/data/
BOUSSOLE_DEMO=1 npm run dev   # base démo séparée
```

## Ce que contient l'étape 1 (fondations)

| Quoi | Où |
|---|---|
| Schéma SQLite (montants en cents, dates ISO) | `src/lib/db/schema.ts`, migrations dans `drizzle/` |
| Migrations au démarrage, après une copie de sécurité (5 gardées dans `/data/avant-migration/`) | `src/lib/db/migrer.ts`, `src/instrumentation.ts` |
| Journal : toute modification est inscrite avec l'avant et l'après, et s'annule | `src/lib/journal.ts`, Réglages › Système |
| Identité : seul module qui lit l'en-tête Tailscale ; mode développement | `src/lib/identite.ts`, `src/proxy.ts` |
| Deux membres dès maintenant ; Ferdaous activée à la fin | `src/lib/db/base.ts`, Réglages › Comptes et biens |
| Comptes, dettes, biens, catégories | Réglages › Comptes et biens |
| Règles comptables (revenu, dépense, transfert, flux, résultat) | `src/lib/ledger/definitions.ts`, Réglages › Règles comptables |
| Mode démo (`BOUSSOLE_DEMO=1`) : base séparée, famille fictive | `src/lib/db/demo.ts` |

## Variables

| Variable | Défaut | Rôle |
|---|---|---|
| `DATA_DIR` | `/data` (image), `app/data` (dev) | Base, copies, archive des documents |
| `HOSTNAME` / `PORT` | `127.0.0.1` / `3000` | Adresse d'écoute (Next.js lit `HOSTNAME`) |
| `BOUSSOLE_IDENTITE` | `tailscale` en production, `dev` sinon | Mode d'identité |
| `BOUSSOLE_DEV_USER` | `houssein` | Membre simulé en mode `dev` |
| `MEMBRES` | vide | `login@tailscale=houssein,login2=ferdaous` ; hors liste : 403 |
| `BOUSSOLE_DEMO` | vide | `1` = base démo séparée, données fictives |

## Nouvelle migration

Modifier `src/lib/db/schema.ts`, puis `npm run db:generate -- --name <nom>` ; la migration est appliquée au prochain démarrage.
