// Reprendre le rejeu : les relevés relus et vérifiés par le rejeu des 12 mois deviennent les données de l'app,
// sans relire ni repayer Claude. Avant, la base est sauvegardée en entier ; « Restaurer » la remet telle quelle.
//
// Repris du rejeu : comptes, documents (et leurs fichiers), opérations, soldes, marchands, cas « À vérifier »,
// et le coût des lectures de Claude. Gardés de l'app : membres, biens, catégories, règles, scénarios, réglages,
// évaluations, budgets, frais des biens, étiquettes et journal ; vos choix de catégorie par marchand (et ceux de Claude) et vos abonnements
// suivent leur marchand par sa clé.
import fs from 'node:fs'
import path from 'node:path'
import type Database from 'better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { dossierDonnees, ouvrirBase } from '../db'
import { dossierMigrations } from '../db/migrer'

export const dossierRejeu = () => path.join(dossierDonnees(), 'rejeu', 'donnees')
export const baseRejeu = () => path.join(dossierRejeu(), 'boussole.sqlite')
export const dossierSauvegardes = () => path.join(dossierDonnees(), 'sauvegardes')

/** Remplacées par celles du rejeu, dans l'ordre où on les vide (les dépendantes d'abord). */
const REMPLACEES = ['operation_etiquette', 'a_verifier', 'solde', 'operation', 'document', 'dette', 'compte', 'marchand']
/** Vidées sans rien reprendre : les tâches du rejeu sont faites là-bas ; les recopier relancerait la lecture de chaque document. */
const VIDEES = ['tache']

/** Liens facultatifs des tables reprises vers des tables gardées de l'app : [table, colonne, table pointée]. */
const LIENS_FACULTATIFS = [
  ['compte', 'bien_id', 'bien'],
  ['compte', 'titulaire', 'membre'],
  ['operation', 'bien_id', 'bien'],
  ['operation', 'depose_par', 'membre'],
  ['document', 'depose_par', 'membre'],
] as const

export type EtatRejeu = { quand: string; documents: number; publies: number; echecs: number; comptes: number; operations: number; aVerifier: number }

/** Ce que contient la base du dernier rejeu, ou null s'il n'y en a pas. */
export function etatRejeu(Db: typeof Database): EtatRejeu | null {
  const f = baseRejeu()
  if (!fs.existsSync(f)) return null
  const r = new Db(f, { readonly: true, fileMustExist: true })
  try {
    const n = (sql: string) => (r.prepare(sql).get() as { n: number }).n
    return {
      quand: fs.statSync(f).mtime.toISOString(),
      documents: n('select count(*) n from document'),
      publies: n("select count(*) n from document where statut = 'publie'"),
      echecs: n("select count(*) n from document where statut = 'echec'"),
      comptes: n('select count(*) n from compte'),
      operations: n("select count(*) n from operation where statut = 'actif'"),
      aVerifier: n('select count(*) n from a_verifier where resolu_le is null'),
    }
  } finally {
    r.close()
  }
}

const horodatage = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const colonnes = (sqlite: Database.Database, table: string) => (sqlite.prepare(`pragma main.table_info(${table})`).all() as { name: string }[]).map((c) => `"${c.name}"`).join(', ')
const tables = (sqlite: Database.Database, schema: string) =>
  (sqlite.prepare(`select name from ${schema}.sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'`).all() as { name: string }[]).map((t) => t.name)

const version = (sqlite: Database.Database, schema: string) => (sqlite.prepare(`select count(*) n from ${schema}.__drizzle_migrations`).get() as { n: number }).n

/** Même schéma des deux côtés : sinon on ne mélange rien. */
function memeVersion(sqlite: Database.Database) {
  if (version(sqlite, 'main') !== version(sqlite, 'src')) throw new Error('La base à reprendre n’a pas la même version que l’app : relancez le rejeu avec cette version, puis reprenez-le.')
}

/**
 * Une base faite par une version plus ancienne de l'app (rejeu d'hier, sauvegarde d'avant une mise à jour) est copiée
 * puis mise à jour comme au démarrage ; l'original n'est pas touché. Rend le chemin à attacher et de quoi nettoyer.
 */
function sourceAJour(sqlite: Database.Database, source: string): { chemin: string; nettoyer: () => void } {
  sqlite.prepare('attach database ? as src').run(source)
  let enRetard: boolean
  try {
    enRetard = version(sqlite, 'src') < version(sqlite, 'main')
  } finally {
    sqlite.prepare('detach database src').run()
  }
  if (!enRetard) return { chemin: source, nettoyer: () => {} }
  const copie = path.join(dossierSauvegardes(), `.mise-a-jour-${horodatage()}.sqlite`)
  fs.mkdirSync(dossierSauvegardes(), { recursive: true })
  fs.rmSync(copie, { force: true })
  sqlite.prepare('attach database ? as src').run(source)
  try {
    sqlite.prepare('vacuum src into ?').run(copie)
  } finally {
    sqlite.prepare('detach database src').run()
  }
  const e = ouvrirBase(copie)
  try {
    migrate(e.bd, { migrationsFolder: dossierMigrations() })
  } finally {
    e.sqlite.close()
  }
  const nettoyer = () => {
    for (const f of [copie, `${copie}-wal`, `${copie}-shm`]) fs.rmSync(f, { force: true })
  }
  return { chemin: copie, nettoyer }
}

/** Copie la base entière dans dossierSauvegardes() et rend le chemin du fichier. */
export async function sauvegarder(sqlite: Database.Database, motif: string): Promise<string> {
  fs.mkdirSync(dossierSauvegardes(), { recursive: true })
  const f = path.join(dossierSauvegardes(), `${motif}-${horodatage()}.sqlite`)
  await sqlite.backup(f)
  return f
}

/** Applique `faire` avec la base `source` attachée sous le nom « src », clés étrangères vérifiées avant de valider. */
function avecSource<T>(sqlite: Database.Database, source: string, faire: () => T): T {
  const { chemin, nettoyer } = sourceAJour(sqlite, source)
  sqlite.prepare('attach database ? as src').run(chemin)
  sqlite.pragma('foreign_keys = OFF')
  try {
    memeVersion(sqlite)
    return sqlite.transaction(() => {
      const r = faire()
      const fautes = sqlite.pragma('foreign_key_check') as { table: string; parent: string }[]
      if (fautes.length) {
        const ou = [...new Set(fautes.map((f) => `${f.table} → ${f.parent}`))].join(', ')
        throw new Error(`Références brisées après la copie (${fautes.length} : ${ou}) : rien n’a été changé.`)
      }
      return r
    })()
  } finally {
    sqlite.pragma('foreign_keys = ON')
    sqlite.prepare('detach database src').run()
    nettoyer()
  }
}

export type Reprise = { sauvegarde: string; comptes: number; documents: number; operations: number }

/** Les données du rejeu remplacent celles de l'app ; la base d'avant est sauvegardée d'abord. */
export async function reprendreRejeu(sqlite: Database.Database, qui: string): Promise<Reprise> {
  const source = baseRejeu()
  if (!fs.existsSync(source)) throw new Error('Aucun rejeu à reprendre : lancez d’abord le rejeu des 12 mois.')
  const sauvegarde = await sauvegarder(sqlite, 'avant-reprise-du-rejeu')
  const res = avecSource(sqlite, source, () => {
    // Vos choix de catégorie par marchand (et ceux de Claude), et vos abonnements, suivent le marchand par sa clé.
    sqlite.prepare('drop table if exists temp.garde_marchand').run()
    sqlite.prepare('drop table if exists temp.garde_abonnement').run()
    sqlite.prepare("create temp table garde_marchand as select cle_normalisee cle, categorie_defaut, classe_par from main.marchand where classe_par in ('vous', 'claude')").run()
    sqlite.prepare('create temp table garde_abonnement as select m.cle_normalisee cle, a.id, a.statut, a.depuis, a.note, a.a_la_main from main.abonnement a join main.marchand m on m.id = a.marchand_id').run()
    sqlite.prepare('delete from main.abonnement').run()
    garderDocuments(sqlite) // lot 4
    for (const t of [...VIDEES, ...REMPLACEES]) sqlite.prepare(`delete from main.${t}`).run()
    // Les catégories et étiquettes du rejeu viennent de la même base de départ ; celles que l'app n'aurait pas sont ajoutées.
    for (const t of ['categorie', 'etiquette']) {
      const c = colonnes(sqlite, t)
      sqlite.prepare(`insert or ignore into main.${t} (${c}) select ${c} from src.${t}`).run()
    }
    for (const t of [...REMPLACEES].reverse()) {
      const c = colonnes(sqlite, t)
      sqlite.prepare(`insert into main.${t} (${c}) select ${c} from src.${t}`).run()
    }
    // Votre choix passe avant tout ; celui de Claude, seulement là où le classeur n'a rien dit.
    sqlite
      .prepare(
        `update main.marchand set (categorie_defaut, classe_par) = (select g.categorie_defaut, g.classe_par from temp.garde_marchand g where g.cle = main.marchand.cle_normalisee)
         where exists (select 1 from temp.garde_marchand g where g.cle = main.marchand.cle_normalisee and (g.classe_par = 'vous' or main.marchand.classe_par is null))`,
      )
      .run()
    sqlite
      .prepare('insert or ignore into main.abonnement (id, marchand_id, statut, depuis, note, a_la_main) select g.id, m.id, g.statut, g.depuis, g.note, g.a_la_main from temp.garde_abonnement g join main.marchand m on m.cle_normalisee = g.cle')
      .run()
    rendreDocuments(sqlite) // lot 4
    // Liens facultatifs vers ce que l'app n'a pas (bien ou membre propres au rejeu) : laissés vides plutôt que brisés.
    for (const [table, col, parent] of LIENS_FACULTATIFS)
      sqlite.prepare(`update main.${table} set ${col} = null where ${col} is not null and ${col} not in (select id from main.${parent})`).run()
    // Le coût d'une lecture d'un document d'essai qui disparaît reste compté ; seul son lien au document part.
    sqlite.prepare('update main.appel_ia set document_id = null where document_id is not null and document_id not in (select id from main.document)').run()
    // Les lectures de Claude du rejeu ont été payées : elles comptent dans le total du mois.
    const ca = colonnes(sqlite, 'appel_ia').replace('"id", ', '')
    sqlite.prepare(`insert into main.appel_ia (${ca}) select ${ca} from src.appel_ia`).run()
    const n = (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n
    const r = { comptes: n('select count(*) n from main.compte'), documents: n('select count(*) n from main.document'), operations: n("select count(*) n from main.operation where statut = 'actif'") }
    sqlite
      .prepare('insert into main.journal (quand, qui, action, entite, entite_id, avant, apres, resume) values (?, ?, ?, ?, ?, null, ?, ?)')
      .run(
        new Date().toISOString(),
        qui,
        'reprendre',
        'base',
        path.basename(sauvegarde),
        JSON.stringify({ sauvegarde: path.basename(sauvegarde) }),
        `Relevés repris du rejeu : ${r.comptes} comptes, ${r.documents} documents, ${r.operations} opérations (sauvegarde d’avant : ${path.basename(sauvegarde)})`,
      )
    return r
  })
  // Les fichiers des documents, à leurs mêmes chemins relatifs.
  const archive = path.join(dossierRejeu(), 'archive')
  if (fs.existsSync(archive)) fs.cpSync(archive, path.join(dossierDonnees(), 'archive'), { recursive: true, force: true })
  return { sauvegarde, ...res }
}

/** Les sauvegardes faites avant une reprise, la plus récente d'abord. */
export function sauvegardes(): { nom: string; quand: string; taille: number }[] {
  const d = dossierSauvegardes()
  if (!fs.existsSync(d)) return []
  return fs
    .readdirSync(d)
    .filter((n) => n.endsWith('.sqlite'))
    .map((nom) => {
      const st = fs.statSync(path.join(d, nom))
      return { nom, quand: st.mtime.toISOString(), taille: st.size }
    })
    .sort((a, b) => b.quand.localeCompare(a.quand))
}

/** Remet toute la base telle qu'elle était dans une sauvegarde (la base actuelle est sauvegardée aussi, avant). */
export async function restaurer(sqlite: Database.Database, nom: string): Promise<string> {
  if (!/^[\w.-]+\.sqlite$/.test(nom)) throw new Error('Nom de sauvegarde invalide.')
  const source = path.join(dossierSauvegardes(), nom)
  if (!fs.existsSync(source)) throw new Error('Sauvegarde introuvable.')
  const avant = await sauvegarder(sqlite, 'avant-restauration')
  avecSource(sqlite, source, () => {
    const ts = tables(sqlite, 'main')
    for (const t of ts) sqlite.prepare(`delete from main.${t}`).run()
    for (const t of ts) {
      const c = colonnes(sqlite, t)
      sqlite.prepare(`insert into main.${t} (${c}) select ${c} from src.${t}`).run()
    }
  })
  return avant
}

// Lot 4 -------------------------------------------------------------------------------------------------------------
// Les pièces déposées dans l'app (factures, polices, comptes de taxes, reçus, commandes Amazon) ne sont pas dans le
// rejeu : leurs documents sont gardés. Les étiquettes fiscales posées sur des opérations suivent l'opération par son
// empreinte (compte du même type et des mêmes 4 derniers chiffres, date, montant, description). Les positions de
// placement suivent leur compte de même. Les liens des pièces vers leurs paiements se refont seuls (appariement).
const TYPES_PIECE_SQL = "('facture', 'travaux', 'police', 'compte_taxes', 'recu', 'achat_detail')"

function garderDocuments(sqlite: Database.Database) {
  for (const t of ['garde_document', 'garde_compte', 'garde_etiquette']) sqlite.prepare(`drop table if exists temp.${t}`).run()
  sqlite.prepare(`create temp table garde_document as select * from main.document where type_document in ${TYPES_PIECE_SQL}`).run()
  sqlite.prepare('create temp table garde_compte as select id, type, derniers_4, institution, nom from main.compte').run()
  sqlite
    .prepare(
      `create temp table garde_etiquette as select o.compte_id, o.date_operation, o.montant_cents, o.description_masquee, oe.etiquette_id
       from main.operation_etiquette oe join main.operation o on o.id = oe.operation_id`,
    )
    .run()
}

/** Le compte de la base reprise qui correspond à un compte d'avant : même type, mêmes 4 derniers, sinon même nom. */
const COMPTE_REPRIS = (col: string) =>
  `(select n.id from main.compte n join temp.garde_compte g on g.id = ${col}
    where n.type = g.type and (coalesce(n.derniers_4, '') = coalesce(g.derniers_4, '') and (g.derniers_4 is not null or n.nom = g.nom))
    order by (n.institution = g.institution) desc limit 1)`

function rendreDocuments(sqlite: Database.Database) {
  const c = colonnes(sqlite, 'document')
  sqlite.prepare(`insert or ignore into main.document (${c}) select ${c} from temp.garde_document`).run()
  sqlite
    .prepare(
      `insert or ignore into main.operation_etiquette (operation_id, etiquette_id)
       select o.id, g.etiquette_id from temp.garde_etiquette g
       join main.operation o on o.compte_id = ${COMPTE_REPRIS('g.compte_id')} and o.date_operation = g.date_operation
         and o.montant_cents = g.montant_cents and o.description_masquee = g.description_masquee and o.statut = 'actif'
       where g.etiquette_id in (select id from main.etiquette)`,
    )
    .run()
  sqlite.prepare(`update main.position set compte_id = coalesce(${COMPTE_REPRIS('main.position.compte_id')}, compte_id) where compte_id not in (select id from main.compte)`).run()
}
