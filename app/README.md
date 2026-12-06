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
npm test          # règles comptables, journal, identité, lecteurs de relevés, chaîne de dépôt
npm run dev       # http://localhost:3000, base dans app/data/
BOUSSOLE_DEMO=1 npm run dev   # base démo séparée
```

## Les écrans

Cinq onglets (en bas sur téléphone, à gauche sur ordinateur) ; chaque écran est à deux touchers au plus de son onglet.
Les listes des sommaires et du menu vivent en un seul endroit : `src/components/sommaires.ts`.

| Onglet | Écrans |
|---|---|
| Aujourd'hui | Vue d'ensemble, Tout ce que l'app a remarqué (`/insights`) ; Réglages par l'engrenage |
| Déposer | À vérifier, Classer les dépenses |
| Transactions | Abonnements, Factures et contrats, Amazon |
| Analyses | Entrées et sorties, Vérification des chiffres, Budget, Notre plan, Revenus, Les trois prochains mois, Nos immeubles (`/analyses/immeubles?bien=chalet` ou `duplex`), Fiscalité |
| Patrimoine | Où on en est : Valeur nette, Dettes, Placements. Et si… : le simulateur, ouvert sur une question (`/patrimoine/simulateur?question=retraite`, `rentes`, `chalet`, `renouvellement`, `etudes`), CELI, Ce que la projection suppose |
| Réglages | Comptes et biens, Mise en route, Projection, Aujourd'hui, Claude, Accès, Système |

Les anciennes adresses redirigent : `/analyses/chalet` et `/analyses/duplex` vers Nos immeubles,
`/patrimoine/retraite`, `chalet`, `renouvellement` et `etudes` vers le simulateur.

## Banc d'essai des écrans

`npm run test:ecrans` lance la démo, ouvre chaque écran sur téléphone (390 px) et sur ordinateur, et vérifie : réponse,
console sans erreur, React hydraté, aucun débordement, plus les vérifications de chaque chantier (`scripts/ecrans/*.mjs`,
mode d'emploi dans `scripts/ecrans/README.md`). Sur le portable, installer d'abord le navigateur une fois :

```sh
cd app
npx playwright install chromium
npm run test:ecrans
ECRANS_ROUTES=/,/analyses/flux npm run test:ecrans   # quelques écrans seulement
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
| Règles de calcul (revenu, dépense, transfert, entré moins sorti, sans compter le capital remboursé) | `src/lib/ledger/definitions.ts`, Réglages › Règles de calcul |
| Mode démo (`BOUSSOLE_DEMO=1`) : base séparée, famille fictive | `src/lib/db/demo.ts` |

## Ce que contient l'étape 2 (dépôt et lecture des relevés)

Vous déposez (glisser-déposer, ou « Partager » depuis Android une fois l'app installée) ; l'app ne pose aucune question.
Reçu → reconnu → lu → masqué → contrôlé → recoupé → classé → publié. Ce qu'elle ne peut pas trancher va dans « À vérifier ».

| Quoi | Où |
|---|---|
| Écrans Déposer, détail d'un dépôt, À vérifier | `src/app/deposer/` |
| Réception (empreinte SHA-256 : un même fichier n'entre qu'une fois), archive dans `/data/archive/AAAA/…` | `src/lib/ingestion/pipeline.ts`, `reception.ts` |
| File de traitement en arrière-plan (table `tache`, 3 essais) | `src/lib/ingestion/file.ts` |
| Lecteurs sans IA : BN comptes et Tout-En-Un, BN Mastercard, RBC chèques, RBC Visa, exports CSV/Excel | `src/lib/ingestion/lecteurs/` |
| Contrôle : solde d'ouverture + opérations = solde de clôture, au cent | `src/lib/ingestion/controle.ts` |
| Masquage des numéros (4 derniers chiffres) avant tout enregistrement | `src/lib/ingestion/masquage.ts` |
| Doublons (relevé > export > capture ; vos corrections suivent) et virements entre vos comptes | `pipeline.ts` (`apparier`, `recouperVirements`) |
| Retirer, relire, annuler une publication depuis le journal | `pipeline.ts`, `src/lib/journal.ts` |
| Partage Android (PWA, `share_target`) | `src/app/manifest.ts`, `src/app/partage/` |

### Étape 2b : lecture par Claude

Ce qu'aucun lecteur local ne reconnaît (placements, prêts, régimes de retraite, captures d'écran, factures…) est lu par Claude,
si une clé est enregistrée dans **Réglages › Claude** (`src/app/reglages/claude/`). Sans clé, ces fichiers sont gardés sans être lus.

| Quoi | Où |
|---|---|
| Clé de l'API : essayée (sans rien envoyer) avant d'être gardée dans `/data/secrets/claude.json` (0600), jamais réaffichée | `src/lib/ia/cle.ts` |
| Modèle (Sonnet 5.5 par défaut, Haiku 5.5 moins cher), plafond mensuel en $ US, coût de chaque lecture (table `appel_ia`) | `src/lib/ia/reglages.ts` |
| Lecture : PDF ou image envoyé tel quel, sortie structurée validée (zod), consignes de signe et de masquage | `src/lib/ingestion/lecteurs/claude.ts` |
| Ce que Claude lit passe par le même masquage, le même contrôle des soldes et les mêmes doublons ; un document sans compte (retraite, avis…) est « Lu et gardé » avec son résumé et ses faits | `pipeline.ts` |
| Refus, réponse incomplète : « À vérifier ». Clé refusée, plafond atteint : gardé, avec la raison. Panne réseau : la file réessaie | `pipeline.ts` (`lireParClaude`) |

Vérifier les lecteurs sur vos vrais relevés, sans rien enregistrer (n'affiche que les 4 derniers chiffres et les totaux) :

```sh
npx tsx scripts/lire-releves.ts "C:/…/Personal Finance/Statements"            # tous
npx tsx scripts/lire-releves.ts "…/Statements" --detail "…/un-releve.pdf"     # les opérations d'un relevé
```

Le relevé fictif de démonstration (`public/exemples/releve-exemple.pdf`) se régénère avec `npx tsx scripts/releve-exemple.ts public/exemples/releve-exemple.pdf`.

## Ce que contient l'étape 3 (rejeu des 12 mois)

Relit tous les relevés d'un dossier dans une **base neuve**, contrôle tout, compare avec les classeurs faits à la main et écrit un rapport.
La vraie base n'est jamais touchée : le rejeu travaille dans `/data/rejeu/donnees`, effacé à chaque fois.

```sh
docker compose --profile rejeu run --build --rm rejeu      # portable : lit ../Statements et ../Analyse 360, écrit ../Rejeu/rapport.html
npm run rejeu -- --releves <dossier> [--classeurs <dossier>] [--rapport <dossier>] [--du AAAA-MM-JJ] [--au AAAA-MM-JJ]
```

Les dossiers se changent avec `RELEVES`, `CLASSEURS` et `RAPPORT` (fichier `.env` à côté de `docker-compose.yml`). Période par défaut : les 12 derniers mois complets.

| Quoi | Où |
|---|---|
| Relecture de chaque fichier, comptes créés d'après les relevés eux-mêmes, publication du plus ancien au plus récent | `src/lib/rejeu/rejeu.ts` |
| Contrôles : chaque relevé balance au cent, chaîne des soldes compte par compte (trou, chevauchement, solde qui ne suit pas), virements appariés, opérations sans catégorie, numéros visibles | `rejeu.ts` |
| Comparaison avec les classeurs (.xlsx ou .csv, une feuille avec Date, Description, Montant) : lignes appariées au montant exact à ±3 jours, différences listées, pas tranchées | `src/lib/rejeu/classeur.ts` |
| Lectures de Claude gardées en cache (`/data/rejeu/cache-claude`) : rejouer ne les repaie pas et donne le même résultat (empreinte) | `src/lib/rejeu/cache.ts` |
| Rapport HTML autonome, critère bloquant en tête | `src/lib/rejeu/rapport.ts` |

## Étape 4 (en cours)

| Quoi | Où |
|---|---|
| Capital et intérêts d'un paiement de prêt, exacts quand le relevé du prêt donne la ligne de capital du même jour | `src/lib/ingestion/ventilation.ts` |
| Catégories du classeur reprises dans le rejeu là où Boussole n'a rien décidé ; habitudes de marchand apprises | `src/lib/rejeu/rejeu.ts`, `classeur.ts` |
| Reprendre le rejeu : Réglages › Système › « Reprendre ces relevés ». Comptes, documents, opérations et soldes du rejeu remplacent ceux de l'app, sans repayer Claude ; la base d'avant est sauvegardée dans `/data/sauvegardes` et se restaure au même endroit. Les tâches du rejeu ne sont pas reprises (rien n'est relu) ; un rejeu fait par une version d'avant est repris d'une copie mise à jour | `src/lib/rejeu/reprise.ts` |
| Capital et intérêts estimés pour un prêt sans relevé qui les donne : Réglages › Comptes, taux du prêt et texte de ses paiements ; la dette part du solde connu le plus proche, au taux donné (deux fois l'an pour une hypothèque, chaque mois pour un prêt) | `src/lib/ingestion/estimation.ts` |
| Vue d'ensemble (Aujourd'hui › Vue d'ensemble) : les 12 derniers mois complets, revenus et dépenses de chaque mois, où va l'argent, d'où il vient, dettes, avoirs, valeur nette | `src/lib/ensemble.ts`, `src/app/ensemble/page.tsx` |
| Classer (Vue d'ensemble › À classer) : Claude classe chaque marchand inconnu une seule fois, par lots ; sa réponse devient la catégorie du marchand, appliquée à ses opérations et aux relevés suivants sans rappeler Claude. Vos choix et le classeur passent avant ; chaque marchand se corrige. Les nouveaux marchands sont demandés après chaque relevé publié (file de tâches) | `src/lib/ia/categoriser.ts`, `src/app/classer/` |
| Valeur d'un bien à une date (évaluation, estimation, rôle municipal) : Réglages › Comptes › Biens | `src/app/reglages/actions.ts` |
| La file de lecture ne relit jamais un document déjà lu, publié ou disparu | `src/lib/ingestion/file.ts` |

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
