// Le rejeu des 12 mois, en une commande. Relit tous les relevés d'un dossier dans une base neuve
// (DATA_DIR/rejeu/donnees, effacée à chaque fois), compare avec les classeurs et écrit rapport.html.
// La vraie base n'est jamais touchée. Les lectures de Claude sont gardées en cache : rejouer ne les repaie pas.
//
//   Dans Docker (portable) : docker compose --profile rejeu run --build --rm rejeu
//   En développement :      npm run rejeu -- --releves <dossier> [--classeurs <dossier>] [--rapport <dossier>] [--du AAAA-MM-JJ] [--au AAAA-MM-JJ]
import fs from 'node:fs'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { dossierDonnees, ouvrirBase } from '../src/lib/db'
import { semerBase } from '../src/lib/db/base'
import { dossierMigrations } from '../src/lib/db/migrer'
import { lireCle } from '../src/lib/ia/cle'
import { appelerAvecCle } from '../src/lib/ingestion/lecteurs/claude'
import { avecCache } from '../src/lib/rejeu/cache'
import { lireClasseurs } from '../src/lib/rejeu/classeur'
import { rapportHtml, resumeTexte } from '../src/lib/rejeu/rapport'
import { rejouer } from '../src/lib/rejeu/rejeu'

function option(nom: string, env: string): string | undefined {
  const i = process.argv.indexOf(`--${nom}`)
  return i >= 0 ? process.argv[i + 1] : process.env[env] || undefined
}

/** Par défaut : les 12 derniers mois complets (aujourd'hui le 5 déc. 2026 → du 1er déc. 2025 au 30 nov. 2026). */
export function periodeParDefaut(aujourdhui = new Date()): { du: string; au: string } {
  const a = aujourdhui.getUTCFullYear()
  const m = aujourdhui.getUTCMonth() // 0-11 : le mois en cours, exclu
  const au = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)
  const du = new Date(Date.UTC(a, m - 12, 1)).toISOString().slice(0, 10)
  return { du, au }
}

// pdf.js prévient qu'il ne peut pas dessiner les pages (pas de canvas) : inutile ici, on ne lit que le texte.
for (const k of ['log', 'warn'] as const) {
  const f = console[k].bind(console)
  console[k] = (...a: unknown[]) => {
    if (typeof a[0] === 'string' && /^Warning: |^Require stack:|^- \/.*pdfjs/.test(a[0])) return
    f(...a)
  }
}

async function main() {
  const releves = option('releves', 'REJEU_RELEVES')
  if (!releves || !fs.existsSync(releves)) throw new Error(`Dossier des relevés introuvable : ${releves ?? '(aucun)'}. Donnez --releves <dossier>.`)
  const classeurs = option('classeurs', 'REJEU_CLASSEURS') ?? null
  const sortie = option('rapport', 'REJEU_RAPPORT') ?? path.join(dossierDonnees(), 'rejeu')
  const defaut = periodeParDefaut()
  const du = option('du', 'REJEU_DU') ?? defaut.du
  const au = option('au', 'REJEU_AU') ?? defaut.au

  // La clé est lue dans la vraie base de données (Réglages › Claude) avant de passer au dossier du rejeu.
  const racine = path.join(dossierDonnees(), 'rejeu')
  const cle = lireCle()
  const donnees = path.join(racine, 'donnees')
  fs.rmSync(donnees, { recursive: true, force: true })
  fs.mkdirSync(donnees, { recursive: true })
  process.env.DATA_DIR = donnees
  const { bd, sqlite } = ouvrirBase(path.join(donnees, 'boussole.sqlite'))
  migrate(bd, { migrationsFolder: dossierMigrations() })
  semerBase(bd)

  const claude = cle ? avecCache(appelerAvecCle(cle), path.join(racine, 'cache-claude')) : null
  console.log(`Rejeu du ${du} au ${au}`)
  console.log(`Relevés : ${releves}${classeurs ? ` · classeurs : ${classeurs}` : ''}`)
  console.log(cle ? 'Clé Claude trouvée : les documents qu’aucun lecteur ne reconnaît seront lus par Claude (cache gardé).' : 'Pas de clé Claude : les documents qu’aucun lecteur ne reconnaît resteront non lus.')
  const classeur = classeurs ? await lireClasseurs(classeurs) : []
  if (classeurs) console.log(`Classeurs : ${classeur.length} transactions trouvées.`)

  const r = await rejouer(bd, { releves, classeur, appeler: claude?.appeler, du, au, journal: (m) => console.log(m) })

  const fichierEmpreinte = path.join(racine, 'empreinte.txt')
  const precedente = fs.existsSync(fichierEmpreinte) ? fs.readFileSync(fichierEmpreinte, 'utf8').trim() : null
  fs.writeFileSync(fichierEmpreinte, r.empreinte)
  fs.mkdirSync(sortie, { recursive: true })
  const html = rapportHtml(r, {
    genereLe: new Date().toLocaleString('fr-CA', { timeZone: process.env.TZ || 'America/Toronto' }),
    claude: claude?.compteurs ?? null,
    empreintePrecedente: precedente,
    classeurs,
  })
  const fichier = path.join(sortie, 'rapport.html')
  fs.writeFileSync(fichier, html)
  sqlite.close()
  console.log('\n' + resumeTexte(r))
  if (claude) console.log(`Claude : ${claude.compteurs.appels} lecture(s) payée(s) (${(claude.compteurs.coutMicro / 1e6).toFixed(2)} $ US), ${claude.compteurs.depuisCache} reprise(s) du cache.`)
  console.log(`Empreinte ${r.empreinte}${precedente ? (precedente === r.empreinte ? ' : identique au rejeu précédent.' : ' : différente du rejeu précédent.') : '.'}`)
  console.log(`\nRapport écrit : ${process.env.REJEU_RAPPORT_AFFICHE ?? fichier}`)
}

if (process.argv[1] && /rejeu\.(ts|mjs)$/.test(process.argv[1]))
  main().catch((e) => {
    console.error(`\nLe rejeu s’est arrêté : ${(e as Error).message}`)
    process.exit(1)
  })
