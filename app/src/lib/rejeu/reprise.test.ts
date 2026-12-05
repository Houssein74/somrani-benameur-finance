import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { journalMigrations, rembobiner } from '../db/rembobiner'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { eq } from 'drizzle-orm'
import { ouvrirBase } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { baseRejeu, etatRejeu, reprendreRejeu, restaurer, sauvegardes } from './reprise'
import { viderFile } from '../ingestion/file'
import { semerEtiquettes } from '../documents/etiquettes'

// Tout est fictif. Une base d'app avec un essai de l'étape 2 et un réglage ; une base de rejeu avec ses relevés.
let dossier: string
const avant = process.env.DATA_DIR
const migrations = path.resolve(__dirname, '../../../drizzle')

function base(chemin: string) {
  const e = ouvrirBase(chemin)
  migrate(e.bd, { migrationsFolder: migrations })
  semerBase(e.bd)
  return e
}

beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-reprise-'))
  process.env.DATA_DIR = dossier
  const r = base(baseRejeu())
  r.bd.insert(s.compte).values({ id: 'rejeu-cheques', institution: 'Banque Nationale', nom: 'Chèques exemple', type: 'cheques', derniers4: '4567' }).run()
  r.bd.insert(s.document).values({ id: 'doc1', sha256: 'abc', nomOriginal: 'releve.pdf', taille: 10, genre: 'pdf', cheminArchive: 'archive/2026/releve.pdf', statut: 'publie', recuLe: '2026-12-05' }).run()
  r.bd.insert(s.operation).values({ id: 'op1', compteId: 'rejeu-cheques', documentId: 'doc1', dateOperation: '2026-11-05', montantCents: 250_000, descriptionMasquee: 'DEPOT SALAIRE', categorieId: 'paie', nature: 'revenu' }).run()
  r.bd.insert(s.tache).values({ type: 'lire_document', documentId: 'doc1', creeLe: '2026-12-05T10:00:00Z', etat: 'attente' }).run()
  r.bd.insert(s.appelIa).values({ quand: '2026-12-05T10:00:00Z', documentId: 'doc1', modele: 'claude-sonnet-5-5', entree: 1000, sortie: 100, coutMicro: 4_500, resultat: 'ok' }).run()
  r.sqlite.close()
  fs.mkdirSync(path.join(dossier, 'rejeu', 'donnees', 'archive', '2026'), { recursive: true })
  fs.writeFileSync(path.join(dossier, 'rejeu', 'donnees', 'archive', '2026', 'releve.pdf'), '%PDF fictif')
})
afterEach(() => {
  process.env.DATA_DIR = avant
  fs.rmSync(dossier, { recursive: true, force: true })
})

describe('reprendre le rejeu', () => {
  it('remplace comptes et relevés par ceux du rejeu, garde les réglages, et se restaure', async () => {
    const app = base(path.join(dossier, 'boussole.sqlite'))
    app.bd.insert(s.compte).values({ id: 'essai', institution: 'RBC', nom: 'Compte d’essai', type: 'cheques', derniers4: '9999' }).run()
    app.bd.insert(s.parametre).values({ cle: 'claude.modele', valeur: 'claude-haiku-5-5' }).run()

    expect(etatRejeu(Database)).toMatchObject({ documents: 1, publies: 1, comptes: 1, operations: 1, echecs: 0 })
    const r = await reprendreRejeu(app.sqlite, 'houssein')
    expect(r).toMatchObject({ comptes: 1, documents: 1, operations: 1 })
    expect(app.bd.select().from(s.compte).all().map((c) => c.id)).toEqual(['rejeu-cheques'])
    expect(app.bd.select().from(s.parametre).where(eq(s.parametre.cle, 'claude.modele')).get()?.valeur).toBe('claude-haiku-5-5')
    expect(app.bd.select().from(s.appelIa).all()).toHaveLength(1)
    expect(app.bd.select().from(s.journal).all().pop()).toMatchObject({ action: 'reprendre', qui: 'houssein' })
    expect(fs.readFileSync(path.join(dossier, 'archive', '2026', 'releve.pdf'), 'utf8')).toBe('%PDF fictif')
    expect(app.sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
    // Les tâches du rejeu ne sont pas reprises : aucun document n'est relu (ni Claude repayé).
    expect(app.bd.select().from(s.tache).all()).toEqual([])
    // Et une tâche oubliée pour un document déjà publié est close sans relecture.
    app.bd.insert(s.tache).values({ type: 'lire_document', documentId: 'doc1', creeLe: '2026-12-05T11:00:00Z' }).run()
    await viderFile(app.bd)
    expect(app.bd.select().from(s.tache).get()).toMatchObject({ etat: 'faite', essais: 0 })
    expect(app.bd.select().from(s.document).get()?.statut).toBe('publie')
    expect(app.bd.select().from(s.appelIa).all()).toHaveLength(1)

    // La sauvegarde d'avant remet la base telle quelle.
    expect(sauvegardes().map((x) => x.nom)).toEqual([path.basename(r.sauvegarde)])
    await restaurer(app.sqlite, path.basename(r.sauvegarde))
    expect(app.bd.select().from(s.compte).all().map((c) => c.id)).toEqual(['essai'])
    expect(app.bd.select().from(s.appelIa).all()).toHaveLength(0)
    expect(sauvegardes()).toHaveLength(2)
    app.sqlite.close()
  })

  it('garde vos choix par marchand et vos abonnements, retrouvés par la clé du marchand', async () => {
    const r = new Database(baseRejeu())
    r.prepare("insert into marchand (id, nom, cle_normalisee, categorie_defaut, classe_par) values ('r-epi', 'Epicerie Exemple', 'EPICERIE EXEMPLE', 'restos', 'classeur'), ('r-log', 'Logiciel Exemple', 'LOGICIEL EXEMPLE', 'loisirs', 'classeur'), ('r-gym', 'Gym Exemple', 'GYM EXEMPLE', null, null)").run()
    r.close()
    const app = base(path.join(dossier, 'boussole.sqlite'))
    app.bd.insert(s.marchand).values([
      { id: 'a-epi', nom: 'Epicerie Exemple', cleNormalisee: 'EPICERIE EXEMPLE', categorieDefaut: 'epicerie', classePar: 'vous' },
      { id: 'a-log', nom: 'Logiciel Exemple', cleNormalisee: 'LOGICIEL EXEMPLE', categorieDefaut: 'maison', classePar: 'claude' },
      { id: 'a-gym', nom: 'Gym Exemple', cleNormalisee: 'GYM EXEMPLE', categorieDefaut: 'loisirs', classePar: 'claude' },
    ]).run()
    app.bd.insert(s.abonnement).values({ id: 'ab1', marchandId: 'a-gym', statut: 'a_annuler', depuis: '2026-11-29' }).run()
    await reprendreRejeu(app.sqlite, 'houssein')
    const m = (cle: string) => app.bd.select().from(s.marchand).where(eq(s.marchand.cleNormalisee, cle)).get()!
    expect(m('EPICERIE EXEMPLE')).toMatchObject({ id: 'r-epi', categorieDefaut: 'epicerie', classePar: 'vous' })
    expect(m('LOGICIEL EXEMPLE')).toMatchObject({ categorieDefaut: 'loisirs', classePar: 'classeur' })
    expect(m('GYM EXEMPLE')).toMatchObject({ categorieDefaut: 'loisirs', classePar: 'claude' })
    expect(app.bd.select().from(s.abonnement).all()).toMatchObject([{ id: 'ab1', marchandId: 'r-gym', statut: 'a_annuler' }])
    app.sqlite.close()
  })

  it('reprend un rejeu fait par la version d’avant, en mettant sa copie à jour', async () => {
    // Le rejeu a été fait avant la dernière migration : sa base a une migration de moins.
    const r = new Database(baseRejeu())
    // Défait la dernière migration sur la base du rejeu.
    const derniere = journalMigrations(migrations).at(-1)!
    rembobiner(r, migrations, derniere.when)
    r.close()
    const app = base(path.join(dossier, 'boussole.sqlite'))
    expect(await reprendreRejeu(app.sqlite, 'houssein')).toMatchObject({ comptes: 1, operations: 1 })
    // L'original du rejeu n'est pas touché, et la copie de travail est effacée.
    const apres = new Database(baseRejeu(), { readonly: true })
    expect((apres.prepare('select count(*) n from __drizzle_migrations where created_at >= ?').get(derniere.when) as { n: number }).n).toBe(0)
    apres.close()
    expect(fs.readdirSync(path.join(dossier, 'sauvegardes')).filter((n) => n.startsWith('.'))).toEqual([])
    app.sqlite.close()
  })

  it('garde le coût des lectures d’un document d’essai qui disparaît, et les liens vers biens et membres absents', async () => {
    const app = base(path.join(dossier, 'boussole.sqlite'))
    app.bd.insert(s.compte).values({ id: 'essai', institution: 'RBC', nom: 'Compte d’essai', type: 'cheques', derniers4: '9999' }).run()
    app.bd.insert(s.document).values({ id: 'essai-doc', sha256: 'def', nomOriginal: 'essai.pdf', taille: 10, genre: 'pdf', cheminArchive: 'archive/2026/essai.pdf', statut: 'publie', recuLe: '2026-12-01' }).run()
    app.bd.insert(s.appelIa).values({ quand: '2026-12-01T10:00:00Z', documentId: 'essai-doc', modele: 'claude-sonnet-5-5', entree: 1000, sortie: 100, coutMicro: 4_500, resultat: 'ok' }).run()
    // Le rejeu pointe un bien que l'app n'a pas.
    const r = new Database(baseRejeu())
    r.pragma('foreign_keys = OFF')
    r.prepare("update operation set bien_id = 'bien-inconnu'").run()
    r.close()
    await reprendreRejeu(app.sqlite, 'houssein')
    expect(app.bd.select().from(s.appelIa).all().map((a) => a.documentId).sort()).toEqual(['doc1', null])
    expect(app.bd.select().from(s.operation).get()?.bienId).toBeNull()
    app.sqlite.close()
  })

  it('garde les pièces déposées dans l’app et les étiquettes fiscales, retrouvées par l’empreinte de l’opération', async () => {
    const app = base(path.join(dossier, 'boussole.sqlite'))
    semerEtiquettes(app.bd)
    app.bd.insert(s.compte).values({ id: 'app-cheques', institution: 'Banque Nationale', nom: 'Chèques exemple', type: 'cheques', derniers4: '4567' }).run()
    app.bd.insert(s.operation).values({ id: 'app-op', compteId: 'app-cheques', dateOperation: '2026-11-05', montantCents: 250_000, descriptionMasquee: 'DEPOT SALAIRE', nature: 'revenu' }).run()
    app.bd.insert(s.operationEtiquette).values({ operationId: 'app-op', etiquetteId: 'fisc-don' }).run()
    app.bd.insert(s.document).values({ id: 'fac', sha256: 'f', nomOriginal: 'facture.pdf', taille: 1, genre: 'pdf', cheminArchive: 'archive/2026/facture.pdf', statut: 'reference', typeDocument: 'facture', recuLe: '2026-12-01' }).run()
    app.bd.insert(s.fournisseur).values({ id: 'four', nom: 'Électricité Exemple', type: 'electricite' }).run()
    app.bd.insert(s.facture).values({ id: 'f1', documentId: 'fac', fournisseurId: 'four', date: '2026-11-03', montantCents: 10_000 }).run()

    await reprendreRejeu(app.sqlite, 'houssein')
    expect(app.bd.select().from(s.document).all().map((d) => d.id).sort()).toEqual(['doc1', 'fac'])
    expect(app.bd.select().from(s.facture).get()).toMatchObject({ id: 'f1', documentId: 'fac' })
    expect(app.bd.select().from(s.operationEtiquette).all()).toEqual([{ operationId: 'op1', etiquetteId: 'fisc-don' }])
    app.sqlite.close()
  })

  it('ne fait rien sans rejeu', async () => {
    fs.rmSync(path.join(dossier, 'rejeu'), { recursive: true })
    const app = base(path.join(dossier, 'boussole.sqlite'))
    expect(etatRejeu(Database)).toBeNull()
    await expect(reprendreRejeu(app.sqlite, 'houssein')).rejects.toThrow('Aucun rejeu')
    expect(sauvegardes()).toEqual([])
    app.sqlite.close()
  })
})
